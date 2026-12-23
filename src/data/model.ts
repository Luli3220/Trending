import type { Evidence, Security, SourceMode } from '../contracts.ts'

export type Kind = Evidence['kind']
export type DataRequirement = {
  dataset: Kind
  scope: 'security' | 'industry' | 'topic'
  subject: string
  variant: string
  mode: SourceMode
}
export type Subscription = { user: string; symbol: string; key: string }
export type CollectionTask = {
  id: string; need: DataRequirement; interval: number; due: number
  success: number | null; changed: number | null; mean: number | null; samples: number
  status: string; error: string; rationale: string; failures: number
}
export type Material = Pick<Evidence, 'title' | 'text' | 'url' | 'publishedAt' | 'body'>
export interface DataProvider {
  name: string
  supports(need: DataRequirement): boolean
  fetch(need: DataRequirement, now: number, signal: AbortSignal): Promise<Material[]>
}
interface Listing extends Security { orgId: string; industry: string }
const industry = '国内乘用车'
export const listings: readonly Listing[] = [
  { symbol: '002594.SZ', name: '比亚迪', issuerId: 'BYD', orgId: 'gshk0001211', industry },
  { symbol: '600104.SH', name: '上汽集团', issuerId: 'SAIC', orgId: 'gssh0600104', industry },
  { symbol: '01211.HK', name: '比亚迪股份', issuerId: 'BYD', orgId: 'gshk0001211', industry },
  { symbol: '09866.HK', name: '蔚来', issuerId: 'NIO', orgId: '9900054871', industry },
  { symbol: '02015.HK', name: '理想汽车', issuerId: 'LI', orgId: '9900053063', industry },
]

export function resolve(symbol: string): Listing {
  const match = listings.find(l => l.symbol === symbol)
  if (!match) throw new RangeError('暂不支持该证券')
  return match
}

export function requirements(stock: Listing, mode: SourceMode, topic?:string): DataRequirement[] {
  const own = (dataset: Kind, variant: string): DataRequirement =>
    ({ dataset, variant, mode, scope: 'security', subject: stock.symbol })
  const needs = [own('filing', 'listing'), own('quote', 'local.close'), own('community', 'attention')]
  if (mode === 'live') needs.push(own('community', 'posts'))
  if (stock.industry === industry) {
    needs.push(
      { dataset: 'policy', scope: 'topic', subject: '汽车以旧换新', variant: 'national', mode },
      { dataset: 'industry', scope: 'industry', subject: industry, variant: 'monthly.narrow.retail', mode },
      { dataset: 'news', scope: 'industry', subject: industry, variant: 'brief', mode },
    )
  }
  if (mode==='live') {
    const stream=needs.find(n=>n.dataset==='news')!
    stream.variant='stream'
    needs.push({...stream,variant:'eastmoney'})
    // 同一发行人的其他上市地只订阅披露，不能把另一市场的行情算作持仓。
    const primary=needs.find(n=>n.dataset==='filing')!
    for (const other of listings.filter(l=>l.issuerId===stock.issuerId)) {
      if (other.symbol!==stock.symbol) needs.push({...primary,subject:other.symbol})
      needs.push({...primary,subject:other.symbol,variant:'eastmoney'})
    }
    if (topic && topic!=='汽车以旧换新') needs.push({dataset:'policy',subject:topic,scope:'topic',mode,variant:'national'})
  }
  return needs
}

export function key(need: DataRequirement) {
  return [need.mode, need.dataset, need.scope, need.subject, need.variant].join(':')
}

interface Cadence {
  minutes: number
  min: number
  max: number
  reason: string
}
// 初始值为长期观察的估计，既非交易所频率也不构成实时性承诺。
export const cadence: Record<Kind, Cadence> = {
  quote: { minutes: 360, min: 60, max: 720, reason: '以日内和收盘快照为主，忽略逐笔变化' },
  filing: { minutes: 180, min: 60, max: 720, reason: '企业披露不定期，兼顾盘后集中发布' },
  policy: { minutes: 720, min: 360, max: 1440, reason: '政策更新较慢，每天检查两次' },
  community: { minutes: 240, min: 60, max: 720, reason: '关注热度趋势，过滤短时噪声' },
  industry: { minutes: 1440, min: 720, max: 4320, reason: '厂商零售按月发布，按日检查新一期与修订' },
  news: { minutes: 120, min: 30, max: 360, reason: '快讯连续更新，按小时合并为行业线索' },
}
export const bound = (kind: Kind, mins: number) =>
  Math.max(cadence[kind].min, Math.min(cadence[kind].max, Math.round(mins)))

export function dateCN(now: number) {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10)
}

export class TooManyRequests extends Error {
  readonly waitMs: number
  constructor(seconds: number) {
    super('429')
    this.waitMs = Math.max(300, Math.min(86400, Number.isFinite(seconds) ? seconds : 300)) * 1000
  }
}
