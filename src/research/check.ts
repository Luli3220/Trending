import type {ResearchResult, Security} from '../contracts.ts'

// 离线校验仅用于正式日报。保留讨论原文，便于追溯模型实际说过的话。
export function checkReport(r:ResearchResult, date:string, holdings:Security[]) {
  verifyFigures(r)
  const macro=r.sections.find(s=>s.role==='macro')
  const rules=r.evidence.filter(e=>e.body?.kind==='policy' && macro?.evidenceIds.includes(e.id)
    && !/草案|征求意见/.test(e.title))
  const starts=rules.flatMap(row=>[...row.body!.text.matchAll(/自(\d{4})年(\d{1,2})月(\d{1,2})日起(?:执行|实施|施行|生效)/g)]
    .map(m=>({row, iso:[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')})))
  const unique=new Set(starts.map(s=>s.iso))
  const start=starts[0]
  const conflict=/(?:明年|尚未|当前未|仍未|未到|才将|将于.{0,12})(?:生效|实施|执行)|(?:\d+月\d+日)才生效/
  if (macro && unique.size===1 && start && start.iso<=date &&
    [macro.full,macro.summary,r.headline,r.brief].some(t=>conflict.test(t))) {
    const title=start.row.title.match(/《(.+?)》/)?.[1] ?? start.row.title
    const point='《'+title+'》载明自 '+start.iso+' 起执行，已到文件规定的执行日。'
    // 仅复核文件的执行起点。到达执行日期不能证明政策当前仍有效。
    if(conflict.test(macro.full)||conflict.test(macro.summary)||conflict.test(macro.title)){
      macro.title='核对执行日期与适用条件'
      macro.summary=point
      macro.full=point+'\n\n'+start.row.text
      macro.evidenceIds=[start.row.id]
    }
    const lead=r.sections.find(s=>s.role==='fundamental' && s.evidenceIds.length)
    if(conflict.test(r.headline)) r.headline='持仓披露与政策执行日期核对'
    if(conflict.test(r.brief)) r.brief=point+(lead?.summary??'')
    r.watch=r.watch.filter(t=>!/实际生效后|待生效|明年生效|尚未生效/.test(t))
    r.warnings.push('政策日期与模型表述冲突，已按原文校正。讨论仍显示原始发言。')
  }
  for (const section of r.sections) {
    for (const h of holdings) {
      const wrong = holdings.filter(other=>other.issuerId!==h.issuerId).map(other=>other.symbol)
      // 仅检查紧随公司名称的代码括号，不改变多人比较的自由文本。
      const re = new RegExp(h.name+'[（(]([0-9.A-Z/、 ]+)[）)]','g')
      const fix=(s:string)=>s.replace(re,(full,codes:string)=>{
        if (!wrong.some(code=>codes.includes(code))) return full
        r.warnings.push('公司名称与证券代码不一致，已按持仓目录移除不匹配的代码。')
        return h.name
      })
      section.full=fix(section.full)
      section.summary=fix(section.summary)
    }
  }
  const quotes=r.evidence.filter(e=>e.kind==='quote')
  if (quotes.length && quotes.every(e=>new Date(Date.parse(e.publishedAt)+8*3600000).getUTCHours()>=16)) {
    const market=r.sections.find(s=>s.role==='market')
    const fix=(s:string)=>s.replace(/早盘|盘中(?=三只|个股|报价|行情|快照)/g,'报价时点')
    if (market && fix(market.summary)!==market.summary){
      market.summary=fix(market.summary)
      r.warnings.push('所有报价均为北京时间 16 时以后的快照，已修正盘面摘要的时段描述。')
    }
    r.headline=fix(r.headline)
    r.brief=fix(r.brief)
  }
  r.warnings=[...new Set(r.warnings)]
}

// 只拦截明确携带单位的金额、数量和比率。数字能对上仍不足以证明因果关系。
function numbers(text:string) {
  const s=text.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'').replace(/−/g,'-')
  const values:string[]=[]
  for(const m of s.matchAll(/(下降|减少|下滑|下跌|降低|跌|降)?\s*([+-]?\d+(?:\.\d+)?)\s*([万萬亿億]?)\s*(%|个百分点|港元|美元|元|股|辆|輛|台)/g)){
    const scale=/[亿億]/.test(m[3])?1e8:m[3]?1e4:1
    const value=Number(m[2])*scale
    values.push((m[1]?-Math.abs(value):value).toFixed(5)+m[4].replace('輛','辆'))
  }
  return values
}
export function verifyFigures(result:ResearchResult) {
  if(result.engine==='rules')return
  const sources=new Map(result.evidence.map(e=>{
    const source=e.title+'\n'+e.text+'\n'+(e.body?.text??'')
    return [e.id,new Set(numbers(source))]
  }))
  const covered=(text:string,ids:string[])=>numbers(text).every(n=>ids.some(id=>sources.get(id)?.has(n)))
  const prior=result.warnings.length
  for (const s of result.sections) {
    if(covered([s.title,s.summary,s.full].join('\n'),s.evidenceIds))continue
    const e=result.evidence.find(v=>s.evidenceIds.includes(v.id))
    s.title='数字待复核'
    s.summary='部分数字无法在引用中核对，请查看原始材料。'
    s.full=e?e.text:'本期没有可用的对应原文。'
    result.warnings.push('部分金额、数量或比率未在引用中找到，已回退到材料摘录。讨论保留原始发言。')
  }
  const refs=result.sections.flatMap(s=>s.evidenceIds)
  if(!covered(result.headline+'\n'+result.brief,refs)){
    result.headline='持仓资料与待核实事项'
    result.brief=result.sections.slice(0,2).map(s=>s.summary).join(' ')
    result.warnings.push('导读含无法核对的数字，已按分项摘要重写。')
  }
  const watch=result.watch.filter(w=>covered(w,refs))
  if(watch.length!==result.watch.length){
    result.watch=watch
    result.warnings.push('已移除含无依据数字的跟踪问题。')
  }
  if(result.warnings.length>prior)result.engine='mixed'
}
