import { searchReceipt } from './usage.ts'
import { createHash } from 'node:crypto'
import type { Evidence } from '../contracts.ts'

export function searchEnabled(): boolean {
  return process.env.WC_DATA === 'live' && process.env.WC_SEARCH === '1' &&
    Boolean(process.env.DEEPSEEK_API_KEY?.trim())
}

export async function webSearch(query: string): Promise<Evidence[]> {
  if (!searchEnabled() || !query.trim()) return []
  const body = await (async()=>{
    const res = await fetch('https://api.deepseek.com/v1/tools/search', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: { Authorization: 'Bearer ' + process.env.DEEPSEEK_API_KEY!.trim(), 'Content-Type':'application/json' },
      body: JSON.stringify({ query: query.trim(), count: 5, need_content:true }),
    })
    if (!res.ok) throw Error('外部检索暂不可用')
    const body = await res.json() as { results?: unknown[] }
    searchReceipt(Array.isArray(body?.results)?body.results.length:undefined)
    return body
  })().catch(error=>{ searchReceipt(); throw error })
  const rows = new Map<string,Evidence>()
  const now = new Date()
  for (const r of Array.isArray(body.results) ? body.results : []) {
    if (!r || typeof r !== 'object') continue
    const item = r as Record<string,unknown>
    if (typeof item.url !== 'string' || typeof item.title !== 'string' || typeof item.date !== 'string') continue
    const t = Date.parse(item.date)
    if (!Number.isFinite(t) || t > now.getTime()) continue
    let parsed: URL
    try { parsed = new URL(item.url) } catch { continue }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) continue
    const snippet = typeof item.snippet === 'string' ? item.snippet : ''
    const content=typeof item.content==='string'?item.content.trim():''
    if (!snippet.trim()&&!content) continue
    parsed.hash = ''
    const id = 'web-' + createHash('sha256').update(parsed.href).digest('hex').slice(0,18)
    rows.set(id, {
      id, kind:'news', symbols:[], title:item.title,text:content?content:'搜索摘要，原文待核实。'+snippet,
      source: parsed.hostname + (content?' · 搜索正文':' · 搜索摘要'), url: parsed.href,
      publishedAt: new Date(t).toISOString(), fetchedAt: now.toISOString(), mode: 'live',
    })
  }
  return [...rows.values()]
}
