import type {Artifact,Entry,Intent,Study,Topic} from '../studio.ts'
import {stripMentions} from '../studio.ts'
import type {Room} from './studio.ts'
import {Session,Harness,type Options} from './harness.ts'
import {studioProtocol} from './studio-protocol.ts'
import {instruction} from './studio-prompts.ts'

export const isSource=(s:string)=>/出处|引用哪|资料来源|原文在哪|数据哪来的|消息源|来源在哪/.test(s)&&!/补查|核实|质疑|验证|重新/.test(s)
export const returnToBase=(s:string)=>/回到|恢复|沿用/.test(s)&&/基准|原来|原始|原情景/.test(s)
export function intent(s:string,attachment=false):Intent{
  if(/复核|审查|核对|质疑|验证|核实这条/.test(s))return 'review'
  if(/假设|假如|如果|改成|改为|情景|换成|要是|设想|若是/.test(s)&&!returnToBase(s))return 'scenario'
  if(attachment||/https:|据说|听说|补充材料|有消息/.test(s))return 'lead'
  if(isSource(s)||/什么意思|是什么概念|什么是|指什么|如何理解|怎么(?:算|得出)|怎么算|解释(?:一下|下)|指的是|为什么这么说|能说得简单|是怎么来的|进度如何|查到哪/.test(s))return 'question'
  return 'research'
}
export function referred(t:Topic,e:Entry){
  if(e.replyTo!==undefined)return t.entries[e.replyTo]
  if(e.review)return t.entries.findLast(x=>x.artifact===e.review)
  return t.entries.findLast(x=>x.evidenceIds?.length||x.artifact)
}
export function reference(t:Topic,e:Entry){
  const source=referred(t,e)
  const item=t.artifacts.find(a=>a.id===(e.review??source?.artifact))
  const ids=item?.evidenceIds??source?.evidenceIds??t.origin?.evidenceIds??[]
  const selected=e.quote??''
  const narrow=[...selected.matchAll(/\[(\d+)\]/g)].map(m=>ids[Number(m[1])-1]).filter(Boolean)
  return {source,item,ids:narrow.length?narrow:ids}
}
export function sourceReply(room:Room,e:Entry):Entry|undefined{
  if(!isSource(e.text)||e.attachment)return
  const {ids,source}=reference(room,e)
  const terms=(e.text+' '+(e.quote??'')).replace(/\[\d+\]/g,'').match(/\d+(?:\.\d+)?%?/g)??[]
  const rows=ids.map(id=>room.sources.find(r=>r.id===id&&!r.excerptOnly)).filter(r=>!!r)
  const ranked=rows.map(row=>{
    const content=(row.body?.text??row.text).replaceAll(',','')
    return {row,score:terms.filter(s=>content.includes(s)).length}
  }).sort((a,b)=>b.score-a.score)
  const known=(ranked[0]?.score?ranked.filter(x=>x.score):ranked).map(x=>x.row.id)
  if(!known.length)return
  return {author:e.audience==='team'||!e.audience?'editor':e.audience,text:'这段用到的材料在这里。点编号可以对照原文。'+known.map((_,i)=>'['+(i+1)+']').join(''),
    at:e.at,replyTo:room.entries.indexOf(e),evidenceIds:known,quote:e.quote??source?.text}
}

export async function aside(room:Room,e:Entry,options:Options,signal:AbortSignal):Promise<Entry>{
  const {source,item,ids}=reference(room,e)
  const now=new Date()
  const h=new Harness({mode:room.mode,date:new Date(+now+28800000).toISOString().slice(0,10),holdings:room.holdings,
    evidence:room.sources.filter(r=>ids.includes(r.id)).map(r=>({...r,symbols:[]}))},{...options,signal,search:null})
  const author=e.audience==='team'||!e.audience?'editor':e.audience
  const session=new Session(h,author,'question',h.rows,false)
  const replyTo=room.entries.indexOf(e)
  const original=item?.evidenceIds??source?.evidenceIds??ids
  const plain=(s:string)=>s.replace(/\[(\d+)\]/g,(_,n)=>session.rows.some(r=>r.id===original[n-1])?'['+session.code(original[n-1])+']':'')
  if(room.mode==='demo')return {author,text:item?.revision??source?.text??'还没有可供解释的资料。',at:e.at,replyTo,evidenceIds:ids}
  return session.run({phase:'aside',responseFormat:studioProtocol('aside'),assignment:e.text,quote:e.quote,study:room.study,statement:plain(source?.text??''),context:plain(item?.markdown??'')},v=>{
    const ids=session.refs(v.evidenceIds,false)
    const message=session.prose(v.message,ids)
    return {author,text:message+ids.map((_,i)=>'['+(i+1)+']').join(''),evidenceIds:ids,at:e.at,replyTo}
  },instruction(author,'aside',false))
}

// 对比结论及其依据，忽略样式、同一原文的重新编号和标题变化。
export function changed(parent:Artifact|undefined,next:Artifact,before:Study|undefined,unchanged:boolean){
  if(!parent)return true
  const key=(text:string)=>text.normalize('NFC').replace(/\s+|[*#，。！？、]|(?:因此|所以|总体来看|可以看出|我们认为)/g,'')
  const signature=(a:Artifact)=>JSON.stringify([a.evidenceIds.slice().sort(),a.chart??[],a.study?.constraints.map(key).sort()])
  const sameBasis=signature({...parent,study:parent.study??before})===signature(next)
  if(!sameBasis)return true
  const plain=(a:Artifact)=>key(a.markdown.replace(/\[(\d+)\]/g,(_,n)=>a.evidenceIds[n-1]??''))
  if(plain(parent)===plain(next))return false
  const keyNumbers=(a:Artifact)=>plain(a).match(/[+-]?\d+(?:\.\d+)?%?|不|否|未|增长|下滑|上升|下降|增加|减少/g)?.join(' ')
  if(keyNumbers(parent)!==keyNumbers(next))return true
  return !unchanged
}
export function shortTitle(s:string){return stripMentions(s).trim().slice(0,55)}
