import type {Evidence,ResearchResult,Security} from '../contracts.ts'

// Validation is read-only. Feedback goes back to the author, never into the article.
const normalize=(s:string)=>s.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'').replace(/−/g,'-')
// 仅在同一张表内继承明确标注的美元单位。每股数据始终按单价处理。
function tableUnits(raw:string) {
  let scale='',last='',remaining=0
  return raw.split('\n').map(line=>{
    const header=line.match(/(?:\$|USD)\s+in\s+(millions|billions)\b|单位(?:均)?(?:为|:)?\s*(百万|十亿)美元/i)
    if(header){
      scale=/billion|十亿/i.test(header[0])?' billion':' million'
      remaining=28
    }else if(/^\s*(?:#|\*|注[:：])/.test(line)||--remaining<=0)scale=''
    const label=line.split('|',1)[0].trim()
    const perShare=/每股|per share|\bEPS\b|dividend|股息/i.test(label||last)
    if(label)last=label
    if(!line.includes('|'))return line
    const joined=line.replace(/(\d)\s*\|\s*%/g,'$1%')
    if(!scale||perShare||!label)return joined
    return joined.replace(/\$\s*(\d+(?:\.\d+)?)\s*(?=\||$)/g,(_,n)=>'$'+n+scale+' ')
  }).join('\n')
}
function numbers(raw:string){
  const text=tableUnits(normalize(raw))
    .replace(/(?:US\$|(?<![A-Za-z])\$|\bUSD)\s*([\d]+(?:\.\d+)?)\s*(thousand|trillion|billion|million|bn|mn|[bmtk])?\b/gi,
      (_,digits:string,unit?:string)=>{
        const power=unit?.toLowerCase()==='thousand'?3:({t:12,b:9,m:6,k:3} as Record<string,number>)[unit?.[0].toLowerCase()??'']??0
        return Number(digits+'e'+power)+'美元'
      })
    .replace(/\b(down|fell|declined|decreased|dropped)(?: by)?\s+(?=\d)/gi,'下降')
    .replace(/(\d)\s+percent\b/gi,'$1%')
  return [...text.matchAll(/(下降|减少|下滑|下跌|降低|跌|降|(?<!增)减|少卖了?|少了)?\s*([+-]?\d+(?:\.\d+)?)\s*([万萬亿億]?)\s*(%|个百分点|港元|美元|元|股|辆|輛|台|点)/g)].map(m=>{
    const scale=/[亿億]/.test(m[3])?1e8:m[3]?1e4:1
    const value=Number(m[2])*scale
    const decimal=m[2].split('.')[1]?.length??0
    const approx=/约|近|左右|大约|逾|超过/.test(text.slice(Math.max(0,m.index-4),m.index+m[0].length+2))
    return {unit:m[4].replace('輛','辆'),value:m[1]?-Math.abs(value):value,
      margin:approx || scale>1?scale*0.5*10**(-decimal):0,raw:m[0].trim()}
  })
}

export function review(text:string,rows:Evidence[],date:string,holdings:Security[]){
  const errors:string[]=[]
  const known=rows.flatMap(e=>numbers([e.title,e.text,e.body?.text].join('\n')))
  // A numeric cell can share a unit with its table header. Check the unit
  // within the same document, including original yuan vs rounded 万/亿.
  const tables=rows.map(e=>normalize(e.body?.text||e.text)).map(doc=>({
    doc,values:[...doc.matchAll(/(?<![\d.])[+-]?\d+(?:\.\d+)?(?![\d.])/g)].map(m=>Number(m[0]))
  }))
  const rates=known.filter(n=>n.unit==='%').map(n=>n.value)
  function supported(unit:string,value:number,margin:number){
    const equal=(v:number)=>Math.abs(v-value)<=margin+1e-6
    if(known.some(k=>k.unit===unit&&equal(k.value)))return true
    if(unit==='个百分点'&&rates.length>1){
      const values=new Set(rates.map(v=>v.toFixed(5)))
      if(rates.some(a=>values.has((a-value).toFixed(5))))return true
    }
    if(unit==='元'||unit==='辆'||unit==='股'){
      return tables.some(t=>(unit==='元'?/(?<![美港欧日])元/.test(t.doc):t.doc.includes(unit))&&t.values.some(equal))
    }
    return false
  }
  for(const n of numbers(text)){
    if(!supported(n.unit,n.value,n.margin))
      errors.push('引用中未核到“'+n.raw+'”的数值、单位或方向，请核对原文')
  }
  for(const h of holdings){
    const wrong=holdings.filter(other=>other.issuerId!==h.issuerId)
    for(const m of text.matchAll(new RegExp(h.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[（(]([0-9.A-Z/、 ]+)[）)]','g')))
      if(wrong.some(s=>m[1].includes(s.symbol)))errors.push('证券代码与'+h.name+'不一致')
  }
  return [...new Set(errors)]
}

export function checkReport(r:ResearchResult,date:string,holdings:Security[]){
  const refs=(ids:string[])=>r.evidence.filter(e=>ids.includes(e.id))
  const problems:string[]=[]
  for(const [i,p] of (r.insights??[]).entries()){
    const issues=review([p.title,p.fact].join('\n'),refs(p.evidenceIds),date,holdings)
    if(issues.length)problems.push('第'+(i+1)+'段 · 建议核对原文中的 '+issues.map(v=>v.match(/“(.+?)”/)?.[1]??v).join('、'))
  }
  const all=r.leadEvidenceIds??r.sections.flatMap(s=>s.evidenceIds)
  problems.push(...review(r.headline+'\n'+r.brief,refs(all),date,holdings).map(e=>'标题或导语 · '+e))
  return [...new Set(problems)]
}
