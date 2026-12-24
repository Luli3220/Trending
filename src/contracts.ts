import type { Dossier } from './search/profile.ts'
import type { Usage } from './server/usage.ts'
import type { SearchMeta } from './search/index.ts'
// 所有对外时间为 ISO 8601 字符串，交易日、报告日期均为北京时间 YYYY-MM-DD。
export type Role = 'macro' | 'fundamental' | 'market' | 'sentiment'
export type Action = 'SUPPORT' | 'CHALLENGE' | 'ASK' | 'INVITE' | 'SEARCH' | 'REVISE' | 'AGREE' | 'PASS'
export type SourceMode = 'demo' | 'live'
export interface Security {
  symbol: string // 002594.SZ 600104.SH 01211.HK 09866.HK 02015.HK
  name: string
  issuerId: string
}
export interface Evidence {
  id: string
  kind: 'policy' | 'filing' | 'quote' | 'industry' | 'community' | 'news'
  baseline?:boolean
  salesContext?: SalesContext
  relatedId?: string // 同口径跨年对照的上一期原件
  topic?: string
  symbols: string[] // 关联的证券，空数组表示公共行业信息
  title: string
  text: string
  body?: {
    kind: 'pdf' | 'policy' | 'post'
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
export interface SourceStatus {
  id: string
  name: string
  scope: string // 例如 比亚迪股份 / 新能源汽车
  intervalMinutes: number
  lastSuccessAt: string | null
  nextRunAt: string | null
  state: 'pending' | 'ok' | 'stale' | 'failed' | 'unsupported'
  reason: string // 周期依据/失败时说明
}
export interface Message {
  id: string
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
  role: Role
  title: string
  summary: string
  full: string
  evidenceIds: string[]
}
export type SalesContext={
  exports?:{id:string;prior:number;current:number;delta:number;residualDelta:number}
  december?:{id:string;prior:number;required:number;annual:number}
}
export interface SalesBridge {
  context?:SalesContext
  id:string
  period:string
  rows:{label:string;current:number;prior:number;delta:number}[]
  yoy:number
  cumulative:number
  cumulativeUnits:number
  priorCumulativeUnits:number
}
export interface Insight {
  title:string
  fact:string
  reading:string
  caveat:string
  evidenceIds:string[]
}
export interface SearchLog { role:Role; query:string; purpose:string; ids:string[]; status:string }
export interface ResearchInput {
  dossiers?: Dossier[]
  changes?: {issuer:string; freshTitles:string[]; count:number}[]
  previous?: Pick<Report, 'date'|'headline'|'watch'|'brief'>
  date: string
  holdings: Security[]
  evidence: Evidence[]
  mode: SourceMode
}
export interface ResearchResult {
  dossiers?:Dossier[]
  researchLog?:SearchLog[]
  leadEvidenceIds?:string[]
  author?:'model'|'demo'
  insights?: Insight[]
  bridges?: SalesBridge[]
  previousDate?:string
  headline: string
  brief: string
  sections: ReportSection[] // 四视角
  watch: string[] // 仍待核实、后续关注的问题
  messages: Message[]
  evidence: Evidence[] // 本次研究用到的证据，含补查
  engine: 'rules' | 'llm' | 'mixed'
  warnings: string[]
}
export interface Report extends ResearchResult {
  originalHeadline?: string // Preserve the model title if the archived edition is retitled.
  usage?: Usage
  searches?: SearchMeta[]
  id: string
  date: string
  createdAt: string
  mode: SourceMode
  holdings: Security[]
}
export type ReportMeta = Pick<Report, 'id' | 'date' | 'createdAt' | 'headline' | 'mode'>
export interface AppState {
  searches?: SearchMeta[]
  catalog: Security[]
  holdings: Security[]
  sources: SourceStatus[]
  reports: ReportMeta[] // 新到旧
  latest: Report | null
  mode: SourceMode
  modelEnabled: boolean
  searchEnabled?:boolean
  schedule: { enabled: boolean; time: string } // 北京时间 HH:mm，进程启动期间执行
  busy: boolean
}
