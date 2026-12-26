import { experts, type Expert, type Strategy, type Report, type Security } from './contracts.ts'
import type { Usage } from './server/usage.ts'

export type Author = Expert | 'editor'
export type Audience = Author | 'team'
export const audiences: Audience[] = ['team', ...experts, 'editor']
export const names = { team:'投研团队', business:'商业情报专家', macro:'宏观政策专家', fundamental:'基本面专家', editor:'主编' }
const aliases:Record<string,Audience> = {
  '投研团队':'team','团队':'team','商业情报':'business','情报':'business',
  '宏观政策':'macro','政策':'macro','宏观':'macro','企业基本面':'fundamental','基本面':'fundamental','主编':'editor',
}
const mentionPattern=/[@＠]\s*(投研团队|团队|商业情报|情报|宏观政策|政策|宏观|企业基本面|基本面|主编)(?:专家)?/g
export const stripMentions=(input:string)=>input.replace(mentionPattern,'').trimStart()
export const hasQuestion=(input:string)=>/[\p{L}\p{N}]/u.test(stripMentions(input))
export function mentioned(input:string) {
  return [...new Set(Array.from(input.matchAll(mentionPattern), m=>aliases[m[1]]))]
}

export type Anchor = { reportId:string; createdAt:string; kind:'daily'|'point'|'meeting'|'message'|'section'; index:number }
export function labLink(report:Report,kind:Anchor['kind'],index=0) {
  return '#lab/from/'+[report.id,report.createdAt,kind,index].join('/')
}
export function contextOf(report:Report,a:Anchor) {
  if(a.reportId!==report.id || report.createdAt!==a.createdAt || !Number.isInteger(a.index))return
  const point=report.insights?.[a.index]
  const item=a.kind==='message'?report.messages[a.index]:report.sections[a.index]
  const base={reportId:report.id,createdAt:report.createdAt,index:a.index,kind:a.kind,date:report.date,headline:report.headline}
  if(a.kind==='point'&&point)return {...base,title:point.title||'日报段落',text:[point.fact,point.reading,point.caveat,...(point.rates??[]).map(r=>r.label+' '+r.percent+'%')].filter(Boolean).join('\n'),evidenceIds:[...new Set([...point.evidenceIds,...(point.rates??[]).flatMap(r=>r.evidenceIds)])]}
  if((a.kind==='message'||a.kind==='section')&&item){
    const who=experts.find(role=>role===item.role)
    return {...base,title:[who?names[who]:'晨会发言',item.title].filter(Boolean).join(' · '),
      text:[item.full.startsWith(item.summary)?'':item.summary,item.full,'request' in item?item.request:''].filter(Boolean).join('\n'),evidenceIds:item.evidenceIds}
  }
  if(a.kind==='meeting'){
    const messages=report.messages.filter(m=>m.stage==='discussion')
    if(messages.length)return {...base,title:'晨会讨论',text:messages.map(m=>{
      const who=experts.find(role=>role===m.role)
      return (who?names[who]:'研究员')+'　'+m.summary+(m.request?' '+m.request:'')
    }).join('\n'),evidenceIds:[...new Set(messages.flatMap(m=>m.evidenceIds))]}
  }
  if(a.kind==='meeting'||a.kind==='daily')return {...base,title:a.kind==='meeting'?'晨会讨论':report.headline,text:report.brief,evidenceIds:report.leadEvidenceIds??[]}
}
export type Origin = NonNullable<ReturnType<typeof contextOf>>
export interface Study {
  goal:string
  constraints:string[]
  open:string[]
  changes:string[]
}
export type Intent='question'|'lead'|'scenario'|'research'|'review'
export interface Step {
  role:Author
  task:string
  kind:'plan'|'work'|'question'|'challenge'|'audit'|'revise'|'final'|'solo'|'followup'
  state:'queued'|'active'|'answered'|'open'|'skipped'|'cancelled'|'merged'
  source?:number
  targetEntry?:number
  targetVersion?:string
  response?:number
  evidenceIds?:string[]
  explanation?:string
}
export interface Run {
  start:number
  strategy:Strategy
  startedAt:string
  finishedAt?:string
  steps:Step[]
  reason?:string
  calls:number
  tools:number
  usage:Usage
}
export interface EditorialCheck {
  facts?:{claim:string;source:number}[]
  note:string
  calculations:{label:string;expression:string;result:string;claim?:string}[]
  corrected:boolean
}
export interface Artifact {
  check?:EditorialCheck
  study?:Study
  conclusion?:string
  scenario?:boolean
  id:string
  series:string
  version:number
  parent?:string
  author:Author
  title:string
  markdown:string
  revision:string
  createdAt:string
  evidenceIds:string[]
  chart?:{label:string; percent:number}[]
}
export interface Entry {
  author:Author|'user'|'system'
  text:string
  at:string
  audience?:Audience
  intent?:Intent
  quote?:string
  reuse?:string
  target?:Author
  replyTo?:number
  assignments?:{role:Expert;task:string}[]
  evidenceIds?:string[]
  artifact?:string
  review?:string
  attachment?:string
  tools?:{query:string;purpose:string;status:string;ids:string[]}[]
  study?:Study
}
export interface TopicMeta {
  id:string
  title:string
  updatedAt:string
  status:'working'|'ready'|'paused'|'error'
  authors:Author[]
  revisions:number
}
export interface Topic extends TopicMeta {
  serial:number
  current?:string
  baseStudy?:Study
  runs?:Run[]
  audience:Audience
  holdings:Security[]
  origin?:Origin
  study:Study
  entries:Entry[]
  artifacts:Artifact[]
  materials:Record<string,string>
  progress:string
  pendingTools?:Entry['tools']
  usage?:Usage
}

export function currentResult(t:Topic){
  return t.artifacts.find(a=>a.id===t.current)??t.artifacts.findLast(a=>a.series==='main')
}
