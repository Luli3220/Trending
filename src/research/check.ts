import type {Evidence,ResearchResult,Security} from '../contracts.ts'

// Validation is read-only. Feedback goes back to the author, never into the article.
const normalize=(s:string)=>s.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'').replace(/−/g,'-')
function numbers(raw:string){
  const text=normalize(raw)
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
  const src=rows.map(e=>[e.title,e.text,e.body?.text].join('\n')).join('\n')
  const known=numbers(src)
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
      return tables.some(t=>t.doc.includes(unit)&&t.values.some(equal))
    }
    return false
  }
  for(const n of numbers(text)){
    if(!supported(n.unit,n.value,n.margin))
      errors.push('引用中未核到“'+n.raw+'”的数值、单位或方向，请回查原件或删掉该表述')
  }
  for(const m of normalize(text).matchAll(/(零售|批发|交付|订单)[量额]?(?:同比|环比|增速|上升|增长|下降|下滑|减少|提高|为|约|达|了|变动|\s)*([-+]?\d+(?:\.\d+)?)%/g)){
    const rate=m[2].replace(/^[-+]/,'')+'%'
    const clauses=normalize(src).split(/[，。；\n]/).filter(c=>c.includes(rate)&&/零售|批发|交付|订单/.test(c))
    if(clauses.length&&!clauses.some(c=>c.includes(m[1])))errors.push('引用中 '+rate+' 的口径不是'+m[1])
  }
  for(const h of holdings){
    const wrong=holdings.filter(other=>other.issuerId!==h.issuerId)
    for(const m of text.matchAll(new RegExp(h.name+'[（(]([0-9.A-Z/、 ]+)[）)]','g')))
      if(wrong.some(s=>m[1].includes(s.symbol)))errors.push('证券代码与'+h.name+'不一致')
  }
  const dates=rows.flatMap(e=>e.body?.kind==='policy'&&!/草案|征求意见/.test(e.title)?
    [...e.body.text.matchAll(/自(\d{4})年(\d{1,2})月(\d{1,2})日起(?:执行|实施|施行|生效)/g)]
      .map(m=>[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')):[])
  if(new Set(dates).size===1 && dates[0]<=date && /执行日(?:期)?(?:尚)?未到|(?:明年|尚未|当前未|仍未|未到|才将|将于.{0,12})(?:生效|实施|执行)|(?:\d+月\d+日)才生效/.test(text))
    errors.push('核对执行日期 '+dates[0]+' 与研究日 '+date)
  const quotes=rows.filter(r=>r.kind==='quote')
  if(quotes.length===rows.length && quotes.length && quotes.every(q=>new Date(Date.parse(q.publishedAt)+8*3600_000).getUTCHours()>=16)&&/早盘|盘中快照/.test(text))
    errors.push('引用的行情时间均在北京时间16时或之后')
  return [...new Set(errors)]
}

export function checkReport(r:ResearchResult,date:string,holdings:Security[]){
  const refs=(ids:string[])=>r.evidence.filter(e=>ids.includes(e.id))
  const problems:string[]=[]
  for(const s of r.sections)problems.push(...review([s.title,s.summary,s.full].join('\n'),refs(s.evidenceIds),date,holdings))
  for(const p of r.insights??[])problems.push(...review(p.fact,refs(p.evidenceIds),date,holdings))
  const all=r.leadEvidenceIds??r.sections.flatMap(s=>s.evidenceIds)
  problems.push(...review(r.headline+'\n'+r.brief,refs(all),date,holdings))
  problems.push(...review(r.watch.join('\n'),r.evidence,date,holdings))
  return [...new Set(problems)]
}
