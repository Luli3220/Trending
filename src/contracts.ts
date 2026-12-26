import type { Usage } from './server/usage.ts'
// 所有对外时间为 ISO 8601 字符串，交易日、报告日期均为北京时间 YYYY-MM-DD。
export const experts = ['business', 'macro', 'fundamental'] as const
export type Expert = typeof experts[number]
export type Role = Expert | 'market' | 'sentiment' // 后两种仅用于旧归档
export type Group = 'held' | 'watch'
export type Phase = 'independent' | 'discussion' | 'editor' | 'question'
export type Strategy = 'dynamic' | 'round-robin'
export interface Decision {
  role: Expert
  triggerIds: string[]
  outcome: string
  messageId?: string
}
export const chapters = [
  {id:'business',number:'01',title:'企业与产业动态'},
  {id:'macro',number:'02',title:'宏观环境与政策影响'},
  {id:'fundamental',number:'03',title:'基本面与全球竞争格局'},
] as const
export type Chapter = typeof chapters[number]['id']
export type Action = 'SUPPORT' | 'CHALLENGE' | 'ASK' | 'INVITE' | 'SEARCH' | 'REVISE' | 'AGREE' | 'PASS'
export type SourceMode = 'demo' | 'live'
export interface Security {
  symbol: string
  group?: Group
  name: string
  issuerId: string
}
export interface Evidence {
  id: string
  kind: 'policy' | 'filing' | 'quote' | 'industry' | 'community' | 'news'
  supplied?:boolean
  excerptOnly?:boolean
  symbols: string[] // 关联的证券，空数组表示公共行业信息
  title: string
  text: string
  body?: {
    kind: 'pdf' | 'policy' | 'post' | 'web'
    text: string
    locator: string
    originalLength: number
    publisher?: string
    extractedAt?: string
  }
  source: string
  url?: string // 真实链接才提供，演示数据不伪造链接
  publishedAt: string
  fetchedAt: string
  mode: SourceMode
}
export interface Message {
  sequence?:number
  id: string
  request?:string
  triggerIds?: string[]
  title?: string
  query?: string
  usedRules?: boolean
  role: Role | 'search'
  stage: 'independent' | 'discussion'
  action?: Action // 独立研究阶段无需动作
  target?: Role | 'search'
  summary: string
  full: string // 可分享的分析正文，不含隐藏推理
  evidenceIds: string[]
}
export interface ReportSection {
  messageId?: string
  role: Role
  title: string
  summary: string
  full: string
  evidenceIds: string[]
}
export interface Insight {
  chapter?: Chapter
  rates?:{label:string;percent:number;evidenceIds:string[]}[]
  messageIds?: string[]
  title:string
  fact:string
  reading:string
  caveat:string
  evidenceIds:string[]
}
export interface SearchLog { sequence?:number; role:Role|'editor'; stage?:Phase; tool?:string; query:string; purpose:string; ids:string[]; status:string }
export interface ResearchInput {
  asOf?:string
  date: string
  holdings: Security[]
  evidence: Evidence[]
  mode: SourceMode
}
export interface ResearchTrace {
  messages: Message[]
  sections: ReportSection[]
  originals?: ReportSection[]
  researchLog?: SearchLog[]
  meeting?: { strategy:Strategy; decisions:Decision[]; stop:string; pending:string[] }
  warnings: string[]
  evidence: Evidence[]
}
export interface ResearchResult extends ResearchTrace {
  leadEvidenceIds?:string[]
  author?:'model'|'demo'
  insights?: Insight[]
  headline: string
  brief: string
  engine: 'rules' | 'llm' | 'mixed'
}
export interface Report extends ResearchResult {
  originalHeadline?: string // Preserve the model title if the archived edition is retitled.
  usage?: Usage
  id: string
  date: string
  createdAt: string
  mode: SourceMode
  holdings: Security[]
}
export type ReportMeta = Pick<Report, 'id' | 'date' | 'createdAt' | 'headline' | 'mode'>
// 老归档仍按原来的文章顺序阅读，不猜测当年的板块。
export function articleGroups(points:Insight[]) {
  if(!points.length||points.some(p=>!p.chapter))return [{heading:'',items:points}]
  return chapters.map(c=>({heading:c.number+' '+c.title,items:points.filter(p=>p.chapter===c.id)}))
}
export const emptyChapter='本期暂无可核实的重要更新。'
export function citedSources(report:Report) {
  const ids=new Set([...(report.leadEvidenceIds??[]),...(report.insights??[]).flatMap(p=>p.evidenceIds)])
  return report.evidence.filter(e=>ids.has(e.id))
}
export interface AppState {
  apiVersion?:number
  catalog: Security[]
  holdings: Security[]
  reports: ReportMeta[] // 新到旧
  latest: Report | null
  mode: SourceMode
  modelEnabled: boolean
  modelLabel?:string
  searchEnabled?:boolean
  schedule: { enabled: boolean; time: string } // 北京时间 HH:mm，进程启动期间执行
  lastFailure?:string
  busy: boolean
}
