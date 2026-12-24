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
    if(e.baseline||!b || input.evidence.some(other=>other.kind==='filing' && other.title.includes(b.period+'产销快报') &&
        /补充|修订|更正/.test(other.title) && other.symbols.some(s=>e.symbols.includes(s))))return e
    if(e.salesContext)b.context=e.salesContext
    bridges.push(b)
    const changes=b.rows.map(row=>row.label+(row.delta<0?'减少':'增加')+Math.abs(row.delta)+'辆').join('，')
    return {...e,text:'按销量列复算，'+b.period+'较上年同月'+changes+'。\n'+e.text}
  })
  return {bridges,evidence}
}

export const editorSkill = [
  '你是给长期股东写财经短评的编辑。只选一条能改变读者判断的主线，写成一篇连贯的短文。直接告诉他看完原件后发现了什么、为什么重要。用具体主体和动词，保留自然的承接，避免官话。',
  '标题直接点出反差。导语一两句交代最值得知道的变化。正文接着解释它，勿重复导语或把表格逐行念一遍。段落之间按同一个问题推进，收尾给出一个可以用下一份材料检验的判断。不要标题列表、序号、标签、免责声明或重复提醒风险。不要用“可能……不能据此……”收尾。不可靠线索直接舍弃，关键缺口只在影响判断时用一句话说明。',
  '只用可引用材料，不编造原因、预期、日期或预测。尊重报告期，旧披露标明日期，历史对照只作基数。若有出口对照，比较出口增量和总增量，扣除出口后的余项不是终端零售；按车型与按地区是同一批车的两种切法，不可相加或推断纯电出口。有12月追平值时，把它作为可核对的收尾。数字保留整数辆及原始精度，不用约数。不要在正文写证据编号。',
  '返回 JSON 对象，headline（28字内）、brief（100字内）、paragraphs（2到4段，每段只写正文及证据，格式为 {"text":"完整自然段","evidenceIds":["E1"]}）、watch（留给下次研究的一项问题，80字内的字符串数组）。'
].join('\\n')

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
    fact:first(wholesale)+'。这批车里，有多少已经交到国内消费者手中？'+first(retail)+'。行业统计只算国内零售，而车企的批发量还包括海外出货和经销商进货。', reading:'',caveat:'',evidenceIds:[wholesale.id,retail.id]})
  if(input.mode==='demo' && survey&&rumor&&survey.text.includes('库存车型'))out.push({title:'门店促销的证据只覆盖局部样本',
    fact:'再看门店。'+survey.text.split('\n').at(-1)!.split('。')[0]+'。',reading:'这波优惠集中在库存车上。下一次走访，可以比较同一城市、同一配置的新到店车辆和库存车各卖多少钱。',caveat:'',evidenceIds:[survey.id,rumor.id]})
  if(!out.length){
    const s=sections.find(v=>v.role==='fundamental' && v.evidenceIds.length)
    if(s)out.push({title:s.title,fact:trim(s.summary,160),reading:'本期资料只支持摘录所列的统计期间和口径。',caveat:'缺少可比数据，暂不判断趋势。',evidenceIds:s.evidenceIds})
  }
  return out
}

// If the editor cannot cite its figures, use reproducible comparisons from the
// same filings instead of attaching a warning to every paragraph.
export function salesStory(b:SalesBridge,name:string){
  const x=b.context?.exports, end=b.context?.december
  if(!x||!end)return
  const [ev,plug,commercial,total]=b.rows
  if(!(ev.delta+plug.delta>0 && plug.delta<0 && total.delta>0 && x.delta>total.delta && commercial.delta>0 && b.cumulative<0))return
  const n=(v:number)=>v.toLocaleString('zh-CN')
  const headroom=total.current-end.required
  const month=b.period.split('年')[1]
  const share=Math.round(-plug.delta/ev.delta*100)
  const paragraph=(fact:string,refs:string[]):Insight=>({title:trim(fact,42),fact,reading:'',caveat:'',evidenceIds:refs})
  return {
    headline:name+month+'出口增量超过了总销量增量',
    brief:b.period+'，'+name+'新能源汽车销量同比增长 '+b.yoy+'%，多卖了 '+n(total.delta)+' 辆。同期出口多了 '+n(x.delta)+' 辆，'+(x.delta>2*total.delta?'是总销量增量的两倍多。':'超过了总销量的增量。'),
    insights:[
      paragraph('去年'+month+'，'+name+'出口新能源汽车 '+n(x.prior)+' 辆，今年同期升至 '+n(x.current)+' 辆。两年的总销量分别扣掉出口，剩下的部分同比少了 '+n(-x.residualDelta)+' 辆。如果同期上险量持平、经销商库存下降，这个差额就更像是渠道在消化库存。',[b.id,x.id]),
      paragraph('车型结构也在变。纯电动乘用车同比多卖了 '+n(ev.delta)+' 辆，插混销量的下滑抵消了其中约 '+share+'%。两者相抵，乘用车净增 '+n(ev.delta+plug.delta)+' 辆。至于纯电增长有多少来自海外，快报只给出了所有车型的出口总数。',[b.id]),
      paragraph('前 11 个月，'+name+'累计销量仍比去年同期低 '+Math.abs(b.cumulative)+'%。去年全年卖了 '+n(end.annual)+' 辆，今年截至 11 月已卖出 '+n(b.cumulativeUnits)+' 辆。按同一口径，12 月卖到 '+n(end.required)+' 辆就能追平去年。'+(headroom>=0?'换句话说，即使比 11 月少卖 '+n(headroom)+' 辆，全年销量也能持平。':'这比 11 月还要多卖 '+n(-headroom)+' 辆。'),[b.id,end.id])
    ],
    watch:['下期用 12 月销量对照 '+n(end.required)+' 辆的全年追平线。']
  }
}
