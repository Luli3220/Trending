import {checkedLead,ruleInsights,yearGap,salesStory} from './briefing.ts'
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
  const conflict=/执行日(?:期)?(?:尚)?未到|(?:明年|尚未|当前未|仍未|未到|才将|将于.{0,12})(?:生效|实施|执行)|(?:\d+月\d+日)才生效/
  if (macro && unique.size===1 && start && start.iso<=date &&
    [macro.full,macro.summary,r.headline,r.brief,...(r.insights??[]).filter(p=>p.evidenceIds.includes(start.row.id)).map(p=>p.title+p.fact+p.reading+p.caveat)].some(t=>conflict.test(t))) {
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
    for(const p of r.insights??[]){
      if(p.evidenceIds.includes(start.row.id)&&conflict.test(p.title+p.fact+p.reading+p.caveat)){
        Object.assign(p,{title:'核对政策的执行时间与适用范围',fact:point,
          reading:'政策已到执行起点。是否适用于所跟踪的企业或产品，还需要逐项对照资格条件。',
          caveat:'仅凭执行日期无法确认当前有效性或实际受益程度。',evidenceIds:[start.row.id]})
      }
    }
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
  applySales(r,date,holdings)
  r.warnings=[...new Set(r.warnings)]
}

export function applySales(r:ResearchResult,date:string,holdings:Security[]){
  const b=r.bridges?.[0]
  const e=b&&r.evidence.find(x=>x.id===b.id)
  if(b&&e){
    const lead=checkedLead(b,e,holdings)
    const section=r.sections.find(s=>s.role==='fundamental')
    const [point]=ruleInsights({date,holdings,evidence:r.evidence,mode:'live'},r.sections,[b])
    const gap=yearGap(b)
    const primary=r.insights?.[0]
    const single=new Set(holdings.map(h=>h.issuerId)).size===1
    const name=holdings.find(h=>e.symbols.includes(h.symbol))?.name??''
    const story=single?salesStory(b,name):undefined
    const prose=r.insights?.filter(p=>!p.reading&&!p.caveat)??[]
    if(story){
      const end=b.context!.december!, x=b.context!.exports!
      const salesRefs=prose.flatMap(p=>p.evidenceIds)
      const body=prose.map(p=>p.fact).join('').replaceAll(',','')
      const verified=prose.length>=2&&[b.id,x.id,end.id].every(id=>salesRefs.includes(id))&&
        body.includes(String(end.required))&&body.includes(String(x.current))&&
        !/不能据此|尚待核实|纯电出口拉动|不构成投资|^\d+[、.]/m.test(body)
      if(!verified) {
        Object.assign(r,story)
        r.warnings.push('正文采用三份公告的交叉计算结果。')
        if(r.engine==='llm')r.engine='mixed'
      }
      return
    }
    if(prose.length>=2 && r.headline!=='持仓资料与待核实事项')return
    const isLead=!primary||r.headline==='持仓资料与待核实事项'||
      (single && /销量|纯电|插混|产销|增\d+辆/.test(r.headline))||
      (primary.evidenceIds.includes(b.id)&&/销量|纯电|插混/.test(primary.title+primary.fact))
    if(section?.evidenceIds.includes(e.id) && (section.title==='数字待复核'||
        /出口.{0,18}(?:增量|增长来源|驱动|贡献|承压)/.test(section.title+section.full))){
      Object.assign(section,{title:point.title,summary:point.fact,full:point.reading+'\n'+point.caveat,evidenceIds:[e.id]})
    }
    if(isLead) {
      Object.assign(r,lead)
      if(gap){
        r.watch=[...new Set(['对照 '+gap.window+'产销快报。按同一口径，若同比净增少于 '+gap.units+' 辆，全年销量仍将低于上年。',
          '核对同月国内零售和渠道库存。若批发增长而零售持平、库存上升，应重估需求改善的解释。',
          ...r.watch.filter(w=>!/销量|产销|出口|同比|累计/.test(w))])].slice(0,3)
      }
    }
    const others=(r.insights??[]).filter(p=>!(p.evidenceIds.includes(b.id)&&/销量|纯电|插混/.test(p.title+p.fact) &&
      !p.evidenceIds.some(id=>id!==b.id)))
    if(section && section.evidenceIds.includes(b.id)&&section.evidenceIds.some(id=>id.startsWith('web-'))
      && /终端榜|上险/.test(section.summary)&&/未核/.test(section.summary)
      && !others.some(p=>p.evidenceIds.some(id=>id.startsWith('web-')))){
      others.unshift({title:'终端销量榜能和公司总销量直接比较吗？',fact:section.summary,
        reading:'公司总销量与单一品牌的终端统计覆盖范围可能不同。直接相减会混入出口、品牌范围和统计时点差异。',
        caveat:'补查只取得网页摘要。核对原表的地区、品牌和上险口径前，不能把差额解释为渠道库存。',
        evidenceIds:section.evidenceIds})
    }
    r.insights=(isLead?[point,...others]:[...others,point]).slice(0,3)
  }
}

// 只拦截明确携带单位的金额、数量和比率。数字能对上仍不足以证明因果关系。
function numbers(text:string) {
  const s=text.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'').replace(/−/g,'-')
  const values:string[]=[]
  for(const m of s.matchAll(/(下降|减少|下滑|下跌|降低|跌|降|减)?\s*([+-]?\d+(?:\.\d+)?)\s*([万萬亿億]?)\s*(%|个百分点|港元|美元|元|股|辆|輛|台)/g)){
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
  // A percentage tied only to wholesale volume cannot substantiate retail growth.
  const covered=(text:string,ids:string[])=>{
    if(!numbers(text).every(n=>ids.some(id=>sources.get(id)?.has(n))))return false
    for(const m of text.matchAll(/(零售|批发|交付|订单)[量额]?(?:同比|环比|增速|上升|增长|下降|下滑|减少|提高|为|约|达|了|变动|\s)*([-+]?\d+(?:\.\d+)?)%/g)){
      const available=result.evidence.filter(e=>ids.includes(e.id))
      const rate=m[2].replace(/^[-+]/,'')+'%'
      const contexts=available.flatMap(e=>(e.text+'\n'+(e.body?.text||'')).split(/[，。；\n]/))
        .filter(c=>c.includes(rate)&&/零售|批发|交付|订单/.test(c))
      if(contexts.length && !contexts.some(c=>c.includes(m[1])))return false
    }
    return true
  }
  const prior=result.warnings.length
  for (const s of result.sections) {
    if(covered([s.title,s.summary,s.full].join('\n'),s.evidenceIds))continue
    const e=result.evidence.find(v=>s.evidenceIds.includes(v.id))
    s.title='数字待复核'
    s.summary='部分数字无法在引用中核对，请查看原始材料。'
    s.full=e?e.text:'本期没有可用的对应原文。'
    result.warnings.push('部分金额、数量或比率未在引用中找到，已回退到材料摘录。讨论保留原始发言。')
  }
  if(result.insights)result.insights=result.insights.filter(p=>{
    const ok=p.evidenceIds.length>0 && p.evidenceIds.every(id=>sources.has(id)) &&
      covered([p.title,p.fact,p.reading,p.caveat].join('\n'),p.evidenceIds)
    if(!ok)result.warnings.push('已移除一段无法按引用复核数字或口径的分析。')
    return ok
  })
  const refs=result.sections.flatMap(s=>s.evidenceIds).concat(result.bridges?.map(b=>b.id)??[])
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
