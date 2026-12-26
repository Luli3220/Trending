import type {EditorialCheck} from '../studio.ts'
import {Session,type Obj} from './harness.ts'
import {audit} from './studio-prompts.ts'
import {auditProtocol,formatRule} from './studio-protocol.ts'
import {excerpt} from '../web/excerpt.ts'
import {prose,tasks} from './studio-flow.ts'

export class EditorialError extends Error {}
const mathText=(s:string)=>s.normalize('NFKC').replace(/[−–]/g,'-').replace(/[×∙]/g,'*').replace(/÷/g,'/')
  .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'').replace(/\s/g,'')

// 只解析数值、百分数、四则运算和括号，不求值程序代码。
export function calculate(expression:string){
  const s=mathText(expression)
  if(!s||s.length>180)throw Error('公式过长或为空')
  let i=0
  function factor():number{
    const sign=s[i]==='-'||s[i]==='+'?s[i++]==='-'?-1:1:1
    let n:number
    if(s[i]==='('){
      i++
      n=sum()
      if(s[i++]!==')')throw Error('括号不成对')
    }else{
      const t=/^(?:\d+(?:\.\d+)?|\.\d+)/.exec(s.slice(i))
      if(!t)throw Error('仅支持数字、百分数和四则运算')
      n=Number(t[0])
      i+=t[0].length
    }
    if(s[i]==='%'){n/=100;i++}
    return sign*n
  }
  function product(){
    let n=factor()
    while(s[i]==='*'||s[i]==='/'){
      const op=s[i++],right=factor()
      if(op==='/'&&right===0)throw Error('不能除以零')
      n=op==='*'?n*right:n/right
    }
    return n
  }
  function sum(){
    let n=product()
    while(s[i]==='+'||s[i]==='-')n+=s[i++]==='+'?product():-product()
    return n
  }
  const answer=sum()
  if(!Number.isFinite(answer)||i!==s.length)throw Error('公式无效')
  return answer
}

function matches(expression:string,result:string){
  const value=calculate(expression)
  const raw=mathText(result)
  const m=/^[+-]?\d+(?:\.(\d+))?(%)?$/.exec(raw)
  if(!m)throw Error('结果须为十进制数字，可带百分号')
  const precision=m[1]?.length??0
  const claim=Number(raw.replace('%',''))
  const actual=value*(m[2]?100:1)
  if(!Number.isFinite(actual)||!Number.isFinite(claim))throw Error('超出计算范围')
  return Math.abs(actual-claim)<=.5000001*10**(-precision)
}

export function inspectDraft(body:string){
  const issues=new Set<string>()
  const clean=body.normalize('NFKC').replace(/[−]/g,'-').replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'')
  // 只核对完整的等式，不猜省略单位、变量或引文的含义。
  for(const raw of clean.split('\n')){
    // 金额单位夹在算式中间时不能从某个减号开始截取后半截。只消去全式一致的金额单位。
    const line=raw.replace(/[−–]/g,'-').replace(/\*\*/g,'').replace(/\[(?:E)?\d+\]/g,'')
    const currencies=[...new Set(line.match(/(?:亿|万)?元/g))]
    const formula=currencies.length===1?line.replaceAll(currencies[0],''):line
    const eq=/(?<![0-9.+*/×÷-])([+\-]?(?:\d|\()[\d.%() \t+\-×÷*/]{1,140})[=≈]\s*([+-]?\d+(?:\.\d+)?\s*%?)(?![.\d%]|[ \t]*[+×*/÷-])/g
    for(const m of formula.matchAll(eq)){
      if(currencies.length>1||/[+\-*/×÷(]\s*$/.test(formula.slice(0,m.index)))continue
      const expression=m[1].trim(),result=m[2].trim()
      if(!/[\d%)]\s*[×÷*/+-]/.test(expression)||!/[\d%)]$/.test(expression))continue
      if(/^[+-]/.test(expression)&&m.index&&/[\p{L}\d%)]\s*$/u.test(formula.slice(0,m.index)))continue
      try{
        if(!matches(expression,result))issues.add('算式不符：'+m[0].trim()+'，请检查符号、百分比和数量级。')
      }catch{/* 带单位或截断的表达式由主编另行核对 */}
    }
  }
  return [...issues].slice(0,6)
}

export const editorCheckPrompt=audit+'\n'+formatRule
type Draft={message:string;markdown:string;title:string;revision:string;chart?:{label:string;percent:number}[];evidenceIds?:string[]}
const normalized=(s:string)=>s.normalize('NFKC').replace(/−/g,'-').replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'')
const quoteText=(s:string)=>normalized(s).replace(/\[(?:E)?\d+\]|[*\s]/g,'')
const down=/(?:下滑|减少|下降|下跌|降低|回落|缩减|落后|跌幅|降幅|收缩)(?:了|约|为|至)?\s*$/
function numbers(line:string){
  const src=normalized(line.replace(/\[E?\d+\]/g,''))
  return [...src.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(个百分点|%|亿元|万元|元|倍|台|家|吨)?/g)].map(m=>{
    const prefix=src.slice(0,m.index)
    const n=Number(m[1])
    const negative=down.test(prefix)
    return {n:negative?-Math.abs(n):n,unit:m[2]??'',negative}
  })
}
function bodyContains(draft:Draft,issue:string){
  const field=issue.match(/calculations|expression|evidenceIds|JSON|verdict/i)?.[0]
  return !!field&&[draft.markdown,draft.title,draft.message].some(s=>s.includes(field))
}
export function assess(v:Obj,draft:Draft,corrected:boolean){
  if(!['pass','revise'].includes(String(v.verdict))||!Array.isArray(v.issues)||!Array.isArray(v.calculations))throw Error('请提供终审结论、问题和验算清单')
  const note=prose(v.note)
  const calculations:EditorialCheck['calculations']=[]
  const concerns=v.issues.filter((x):x is string=>typeof x==='string'&&!!x.trim()).map(x=>x.slice(0,300))
  const issues=v.verdict==='revise'?[...concerns]:[]
  if(issues.some(s=>/(?:calculations|expression|evidenceIds|JSON|verdict).{0,80}(?:字段|格式|分隔|算式|合并|填写|逗号|输出)/i.test(s)&&!bodyContains(draft,s)))
    throw Error('核对返回格式由你修正。请仅用 draft 中的实际句子提出实质性审稿问题。')
  if(v.verdict==='revise'&&!issues.length)issues.push('请核实假设和最终结论，无法确认的请明确说明。')
  const body=[draft.message,draft.title,draft.revision,draft.markdown,...(draft.chart??[]).map(c=>c.label+' '+c.percent+'%')].join('\n')
  issues.push(...inspectDraft(body))
  const facts:NonNullable<EditorialCheck['facts']>=[]
  if(!issues.length){
    for(const fact of Array.isArray(v.facts)?v.facts:[]){
      const source=Number(String(fact?.source).replace(/^E/i,''))
      if(!Number.isSafeInteger(source)||!draft.evidenceIds?.[source-1])throw Error('披露事实须对应稿件的真实引用')
      facts.push({claim:prose(fact.claim),source})
    }
    if(draft.evidenceIds?.length&&!facts.length&&/\[\d+\]/.test(body))throw Error('请逐条标明已核对的事实及对应原文，材料不支持则退修')
    if(!v.calculations.length&&/\d\s*(?:×|÷|\*|\+)\s*[\d(]|(?:据此|测算|推算|计算得|算出|折算)[^\n。]{0,18}\d+(?:\.\d+)?\s*(?:%|亿|万|元|台|倍)/.test(body))
      throw Error('请为推算值列出可复算的公式，原文披露值放在 facts 中')
    for(const c of v.calculations){
      const expression=textOf(c?.expression),result=textOf(c?.result),label=prose(c?.label)
      if(!/[+\-*/×÷]/.test(expression.slice(1)))throw Error('需列出完整算式')
      if(!matches(expression,result))issues.push('验算不符，'+label+'：'+expression+' ≠ '+result)
      const claim=typeof c.claim==='string'?c.claim.trim():''
      if(claim&&!quoteText(body).includes(quoteText(claim)))throw Error('请逐字引用含指标和结果的原句或表格行')
      const candidates=numbers(claim||body)
      const expected=Number.parseFloat(mathText(result))
      const unit=mathText(result).endsWith('%')?'%':label.includes('百分点')?'个百分点':c.unit??''
      if(unit==='%'&&label.includes('百分点'))issues.push('请区分百分比与百分点：'+label)
      const same=candidates.filter(x=>Math.abs(x.n)===Math.abs(expected))
      if(!same.length)throw Error('请使用稿件实际写出的结果和精度：'+result)
      if(!same.some(x=>(x.n===expected||x.negative&&expected>0&&/降幅|压缩|减少|下降|落后|跌幅/.test(label))&&
        (!unit||x.unit===unit||!x.unit&&unit!=='%')))issues.push('请核对指标方向、单位或符号：'+label+' '+result)
      calculations.push({label,expression,result,...(claim?{claim}:{})})
    }
  }
  return {issues,jobs:tasks(v.jobs),check:{calculations,note:[note,...(v.verdict==='pass'?concerns:[])].join(' '),corrected,...(facts.length?{facts}:{})}}
}
function textOf(value:unknown){
  if(typeof value!=='string'&&typeof value!=='number')throw Error('需填写数字或算式')
  return String(value).trim()
}

export async function reviewDraft(s:Session,draft:Draft,context:Obj,corrected:boolean){
  const rows=(draft.evidenceIds??[]).map(id=>{
    const row=s.rows.find(e=>e.id===id)
    if(!row||row.excerptOnly||!(row.body?.text||row.text).trim())throw Error('引用正文不可用')
    return row
  })
  const groups=new Map<string,number>()
  const sources=rows.map((r,i)=>{
    const body=r.body?.text||r.text
    const lines=(draft.message+'\n'+draft.markdown).split('\n').filter(line=>line.includes('['+(i+1)+']'))
    const key=body.replace(/\s/g,'').slice(0,2000)
    if(!groups.has(key))groups.set(key,groups.size+1)
    return {source:i+1,readId:'E'+(i+1),group:groups.get(key),supplied:!!r.supplied,publication:r.supplied?null:r.publishedAt,
      title:r.title,publisher:r.source,passages:lines.slice(0,6).map(line=>({line,excerpt:excerpt(body,line,r.title)}))}
  })
  const checker=new Session(s.harness,'editor','question',rows,'read')
  return checker.run({...context,phase:'audit',responseFormat:auditProtocol,draft:{...draft,evidenceIds:rows.map((_,i)=>i+1)},sources},
    v=>assess(v,draft,corrected),editorCheckPrompt)
}
