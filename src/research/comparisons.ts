import { createHash } from 'node:crypto'
import {disclosures} from '../data/live.ts'
import {extractFiling} from '../data/pdf.ts'
import type {Evidence,SalesContext} from '../contracts.ts'
import {sales} from '../search/audit.ts'
import {salesBridge} from './briefing.ts'

async function readMonth(symbol:string,year:number,month:number):Promise<Evidence|undefined>{
  // Query the month of publication, including January of the following year.
  const rows=await disclosures(symbol,Date.UTC(year,month,15),AbortSignal.timeout(9000))
  const title=year+'年'+month+'月产销快报'
  const hits=rows.filter(e=>e.title.replace(/\s/g,'').includes(title))
  if(hits.length!==1 || hits[0].title.replace(/\s/g,'')!==title)return
  const item=await extractFiling(hits[0],AbortSignal.timeout(12000))
  if(!item.url||!item.body)return
  const id='base-'+createHash('sha256').update(item.url).digest('hex').slice(0,20)
  return {...item,mode:'live',id,symbols:[symbol],source:'巨潮资讯 · 历史对照',
    kind:'filing',fetchedAt:new Date().toISOString(),baseline:true}
}

function exportsOf(doc:Evidence,period:string){
  const line=doc.body?.text.replace(/\s/g,'').match(/本公司(\d{4}年\d{1,2}月)出口新能源汽车合计([\d,]+)辆/)
  if(!line||line[1]!==period)return
  const n=Number(line[2].replaceAll(',',''))
  if(Number.isSafeInteger(n)&&n>=0)return n
}

// The original documents remain separately addressable. Do not include a historic
// total in the current-period bridge or join by a company nickname alone.
export async function addComparisons(evidence:Evidence[],load=readMonth){
  const historic:Evidence[]=[]
  for(const item of evidence){
    if(item.mode!=='live'||item.baseline)continue
    const period=item.title.match(/(\d{4})年(\d{1,2})月产销快报/)
    const symbol=item.symbols.find(s=>/\.(SZ|SH)$/.test(s))
    if(!period||!symbol||!item.body?.text.includes(symbol.split('.')[0]))continue
    const b=salesBridge(item)
    if(!b||evidence.some(r=>r.symbols.includes(symbol)&&r.title.includes(period[0])&&/更正|补充|修订/.test(r.title)))continue
    const y=Number(period[1])-1,m=Number(period[2])
    const fetchMonth=async(month:number)=>{
      const d=await load(symbol,y,month).catch(()=>undefined)
      const label=y+'年'+month+'月产销快报'
      if(!d?.body||!d.symbols.includes(symbol)||!d.body.text.includes(symbol.split('.')[0])||
        !d.body.text.replace(/\s/g,'').includes(label)||d.title!==label||d.publishedAt>=item.publishedAt)return
      const figures=sales(d.body.text)
      if(figures)return {d,figures}
    }
    const context:SalesContext={}
    const notes:string[]=[]
    const current=exportsOf(item,b.period)
    if(current!==undefined&&current<=b.rows[3].current){
      const last=await fetchMonth(m)
      if(last&&last.figures.current===b.rows[3].prior&&last.figures.total===b.priorCumulativeUnits){
        const prior=exportsOf(last.d,y+'年'+m+'月')
        if(prior!==undefined&&prior<=last.figures.current){
          const delta=current-prior,residualDelta=b.rows[3].delta-delta
          context.exports={id:last.d.id,prior,current,delta,residualDelta}
          notes.push('按两期快报注释对照，出口从上年同月'+prior+'辆到本月'+current+'辆，出口同比变动'+delta+'辆。总销量扣除出口后的算术余项同比变动'+residualDelta+'辆。余项不是终端零售，车型和出口是交叉口径。')
          historic.push(last.d)
        }
      }
    }
    if(m===11){
      const end=await fetchMonth(12)
      if(end&&end.figures.total-end.figures.current===b.priorCumulativeUnits && end.figures.total>b.cumulativeUnits){
        const required=end.figures.total-b.cumulativeUnits
        context.december={id:end.d.id,annual:end.figures.total,prior:end.figures.current,required}
        notes.push('去年全年'+end.figures.total+'辆，去年12月'+end.figures.current+'辆。今年前11个月'+b.cumulativeUnits+'辆，按相同口径12月追平上年全年需要'+required+'辆。')
        historic.push(end.d)
      }
    }
    if(notes.length){
      item.salesContext=context
      item.text=notes.join('\n')+'\n'+item.text
    }
  }
  evidence.push(...historic)
}
