import type {Evidence, Insight, ResearchInput, ReportSection, SalesBridge, Security} from '../contracts.ts'
import {sales} from '../search/audit.ts'
import {first, trim} from './evidence.ts'

// Verify both years of sales against the passenger subtotal and the company total.
// Unknown formats, incomplete rows or production-only data must not produce a chart.
export function salesBridge(e: Evidence): SalesBridge | undefined {
  if(e.kind!=='filing'||e.body?.kind!=='pdf'||/补充|修订|更正/.test(e.title))return
  const period=e.title.match(/\d{4}年\d{1,2}月(?=产销快报)/)?.[0]
  const checked=sales(e.body.text)
  if(!period||!checked)return
  const page=e.body.text.split(/(?=【第\d+页】)/).find(p=>p.includes(checked.row))
  if(!page||!/单位[:：]辆/.test(page.replace(/\s/g,'')))return
  const table=new Map<string,number[]>()
  for(const line of page.split('\n')){
    const parts=line.trim().replace(/^[-−]\s*/,'').split(/\s+/)
    const label=parts[0]
    if(!['纯电动','插电式混合动力','商用车','乘用车'].includes(label))continue
    if(table.has(label)||parts.length!==11||!parts[5].endsWith('%')||!parts[10].endsWith('%'))return
    const values=parts.slice(6,10)
    if(!values.every(n=>/^(?:\d+|\d{1,3}(,\d{3})+)$/.test(n)))return
    const numbers=values.map(n=>Number(n.replaceAll(',','')))
    if(!numbers.every(Number.isSafeInteger))return
    table.set(label,numbers)
  }
  const ev=table.get('纯电动'), plug=table.get('插电式混合动力'),commercial=table.get('商用车'),passenger=table.get('乘用车')
  const totals=[checked.current,checked.prior,checked.total,checked.priorTotal]
  if(!ev||!plug||!commercial||!passenger||
    !totals.every((n,i)=>ev[i]+plug[i]===passenger[i] && passenger[i]+commercial[i]===n))return
  const row=(label:string,[current,prior]:number[])=>({label,current,prior,delta:current-prior})
  return {id:e.id,period,rows:[row('纯电动乘用车',ev),row('插混乘用车',plug),row('商用车',commercial),row('合计',totals)],
    yoy:checked.yoy,cumulative:checked.cumulative,cumulativeUnits:checked.total,priorCumulativeUnits:checked.priorTotal}
}

export function prepare(input:ResearchInput) {
  const bridges:SalesBridge[]=[]
  const evidence=input.evidence.map(e=>{
    const b=salesBridge(e)
    if(!b || input.evidence.some(other=>other.kind==='filing' && other.title.includes(b.period+'产销快报') &&
        /补充|修订|更正/.test(other.title) && other.symbols.some(s=>e.symbols.includes(s))))return e
    bridges.push(b)
    const changes=b.rows.map(row=>row.label+(row.delta<0?'减少':'增加')+Math.abs(row.delta)+'辆').join('，')
    return {...e,text:'按销量列复算，'+b.period+'较上年同月'+changes+'。\n'+e.text}
  })
  return {bridges,evidence}
}

export const editorSkill = [
  '你是持仓日报主编。读者只看这一篇也应理解发生了什么、为什么与持仓有关、还不能得出什么结论、下一次如何验证。用清楚的中文短句，不写口号。',
  '先找最影响判断的一处差异，按重要性串成一篇报告。先讲企业经营，再讲会改变判断的政策或传闻，再给验证条件。无关材料略去。优先公司原文及程序复算。只披露本月出口量时不得称为出口增量。执行日期以系统 effectiveDates 为准。不要在正文中写 E1 等编号。旧披露标明期间，不写成今日新闻。比较上期未决问题时只用本期可见证据，首次阅读不声称观点发生变化。',
  '标题要包含主体与核心矛盾，导读给出主结论和边界。正文按问题组织，持仓较多时照顾有实质变化的公司。若给出销量拆分，解释增长由哪一项贡献、哪一项抵消，区分单月与累计，不能从批发或产销推断国内零售、利润和订单。引用增减量一律原样使用复算结果，必须使用“增加/减少”加整数辆，不得改用约数或万辆，下降写“减少”或带负号。不要据很少的帖子概括市场情绪。',
  '每条写一项能核对的事实、它通过什么机制影响哪个判断、一种其他解释或证据缺口。用具体名词，避免“关注后续进展”。没有证据就少写。建议核实项要写清下一份材料或指标，以及哪种结果能改变判断。不编造发布日期或市场预期。避免重复。',
  '返回 JSON 对象，含 headline（26字内）、brief（100字内）、insights（1至3项）、watch（1至3个可核验条件字符串，每个80字内）。',
  'insights 每项格式 {"title":"一句具体判断","fact":"主体、时间、事实和比较口径","reading":"意义和传导路径","caveat":"反证或局限","evidenceIds":["E1"]}。三个段落各80字内。仅引用本条实际依赖的材料编号，首条覆盖导读。不得在正文插入编号。'
].join('\n')

export function checkedLead(b:SalesBridge,e:Evidence,holdings:Security[]){
  const name=holdings.find(h=>e.symbols.includes(h.symbol))?.name??''
  const change=(n:number)=> (n>0?'增加':n<0?'减少':'持平')+(n===0?'':Math.abs(n).toLocaleString('zh-CN')+' 辆')
  const [a,c,,total]=b.rows
  const diverge=a.delta*c.delta<0
  const gap=yearGap(b)
  if(gap && total.delta>0)return {
    headline:name+'单月销量增长，全年追平还差多少？',
    brief:b.period+'销量同比增长 '+b.yoy+'%，但年内累计仍低于上年同期 '+gap.units+' 辆。若统计口径不变，'+gap.window+'销量需比去年同期多出同样数量，全年才能追平。'
  }
  return {headline:name+b.period+'销量'+(diverge?'，纯电与插混走势分化':'结构拆解'),
    brief:'总销量同比'+change(total.delta)+'。纯电动乘用车'+change(a.delta)+'，插混乘用车'+change(c.delta)+'。单月同比 '+b.yoy+'%，年内累计同比 '+b.cumulative+'%。'}
}

export function yearGap(b:SalesBridge){
  const month=Number(b.period.split('年')[1]?.replace('月',''))
  const delta=b.priorCumulativeUnits-b.cumulativeUnits
  if(delta<=0||!(month>=1&&month<12))return
  return {units:delta.toLocaleString('zh-CN'),window:month===11?'12 月':(month+1)+' 至 12 月'}
}

export function ruleInsights(input:ResearchInput,sections:ReportSection[],bridges:SalesBridge[]):Insight[]{
  const out:Insight[]=[]
  for(const b of bridges.slice(0,2)){
    const e=input.evidence.find(v=>v.id===b.id)!
    const name=input.holdings.find(h=>e.symbols.includes(h.symbol))?.name??''
    const [a,c]=b.rows
    const gap=yearGap(b)
    const fmt=(n:number)=>n.toLocaleString('zh-CN')
    const growth=a.delta+c.delta>0 && a.delta>0 && c.delta<0
    out.push({title: growth ? name+' · 纯电增量抵消了插混下滑' : name+' · '+b.period+'销量结构',
      fact:growth?b.period+'，纯电动乘用车同比增加 '+fmt(a.delta)+' 辆，插混乘用车同比减少 '+fmt(-c.delta)+' 辆。两项相抵后，乘用车净增 '+fmt(a.delta+c.delta)+' 辆。':b.rows.slice(0,3).map(x=>x.label+(x.delta>=0?'同比增加':'同比减少')+Math.abs(x.delta).toLocaleString('zh-CN')+' 辆').join('，')+'。',
      reading:gap?'年内累计销量 '+fmt(b.cumulativeUnits)+' 辆，上年同期 '+fmt(b.priorCumulativeUnits)+' 辆，差额为 '+gap.units+' 辆。这个差额衡量追平全年所需的额外销量，不代表公司预测。':a.delta*c.delta<0?'两类乘用车销量变化方向相反，总量增速掩盖了产品结构的变化。':'对照分项增减和年内累计增速，可区分单月表现和全年迄今的走势。',
      caveat:'要判断增长来自出口还是国内需求，还需比较上年同月出口量、国内终端零售和渠道库存。', evidenceIds:[e.id]})
  }
  const find=(kind:Evidence['kind'],re:RegExp)=>input.evidence.find(e=>e.kind===kind&&re.test(e.text))
  const wholesale=find('filing',/整车批发量/), retail=find('industry',/终端零售/), survey=find('news',/走访.{0,15}只覆盖/),rumor=find('community',/全国降价/)
  if(input.mode==='demo' && wholesale && retail)out.push({title:'批发增长能说明终端需求回暖吗？',
    fact:first(wholesale)+'。'+first(retail)+'。', reading:'批发记录车企出货，国内零售记录消费者购车。海外出货和经销商补库都可能改变批发量。',
    caveat:'直接相减无法衡量市场份额。还要对照同月国内零售和渠道库存。',evidenceIds:[wholesale.id,retail.id]})
  if(input.mode==='demo' && survey&&rumor)out.push({title:'门店促销的证据只覆盖局部样本',
    fact:survey.text.split('\n').at(-1)!,reading:'指定车型的限时优惠可能用于清理库存，不能据此推断全系成交价都已下调。',
    caveat:'仍缺品牌统一通知和更多地区的同款车成交价。',evidenceIds:[survey.id,rumor.id]})
  if(!out.length){
    const s=sections.find(v=>v.role==='fundamental' && v.evidenceIds.length)
    if(s)out.push({title:s.title,fact:trim(s.summary,160),reading:'本期资料只支持摘录所列的统计期间和口径。',caveat:'缺少可比数据，暂不判断趋势。',evidenceIds:s.evidenceIds})
  }
  return out
}
