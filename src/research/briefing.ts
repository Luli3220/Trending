import type {Evidence, ResearchInput, SalesBridge} from '../contracts.ts'
import {sales} from '../search/audit.ts'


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
    const figures=b.rows.map(x=>x.label+'本月'+x.current+'辆，上年同期'+x.prior+'辆'+
      (x.prior?'，同比'+((x.current/x.prior-1)*100).toFixed(2)+'%':''))
    figures.push('本年累计'+b.cumulativeUnits+'辆，上年累计'+b.priorCumulativeUnits+'辆，累计差额'+(b.cumulativeUnits-b.priorCumulativeUnits)+'辆')
    const x=b.context?.exports
    if(x){
      const current=b.rows[3].current-x.current, prior=b.rows[3].prior-x.prior
      figures.push('同期出口增速'+(x.prior?((x.current/x.prior-1)*100).toFixed(2)+'%':'缺基数')+
        '，总销量减出口的算术余项本月'+current+'辆，去年同期'+prior+'辆'+(prior?'，同比'+((current/prior-1)*100).toFixed(2)+'%':''))
    }
    const end=b.context?.december
    if(end)figures.push('追平所需销量较上年12月同比'+((end.required/end.prior-1)*100).toFixed(2)+'%，与本年11月相差'+Math.abs(b.rows[3].current-end.required)+'辆')
    return {...e,text:'按销量列复算，'+b.period+'较上年同月'+changes+'。\n'+figures.join('。')+'。\n'+e.text}
  })
  return {bridges,evidence}
}
