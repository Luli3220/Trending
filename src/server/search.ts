import { extractFiling } from '../data/pdf.ts'
import { searchReceipt } from './usage.ts'
import { createHash } from 'node:crypto'
import type { Evidence } from '../contracts.ts'

export function searchEnabled(): boolean {
  return process.env.WC_DATA === 'live' && process.env.WC_SEARCH === '1' &&
    Boolean(process.env.DEEPSEEK_API_KEY?.trim())
}

const deadline=(signal?:AbortSignal,ms=45000)=>signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms)
export async function webSearch(query: string,signal?:AbortSignal): Promise<Evidence[]> {
  if (!searchEnabled() || !query.trim()) return []
  const body = await (async()=>{
    const res = await fetch('https://api.deepseek.com/v1/tools/search', {
      method: 'POST', redirect: 'error', signal: deadline(signal),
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
    if (!publicPage(parsed)) continue
    for(const key of [...parsed.searchParams.keys()]) if(/^utm_|^(gclid|fbclid)$/i.test(key))parsed.searchParams.delete(key)
    const snippet = typeof item.snippet === 'string' ? item.snippet : typeof item.summary==='string'?item.summary:''
    const content=typeof item.content==='string'?item.content.trim():''
    if (!snippet.trim()&&!content) continue
    parsed.hash = ''
    const id = 'web-' + createHash('sha256').update(parsed.href).digest('hex').slice(0,18)
    if(!content&&rows.get(id)?.excerptOnly===false)continue
    rows.set(id, {
      id, kind:'news', symbols:[], title:item.title.slice(0,300),excerptOnly:!content,text:content?content.slice(0,80_000):'搜索摘要，原文待核实。'+snippet.slice(0,1500),
      source: parsed.hostname + (content?' · 搜索正文':' · 搜索摘要'), url: parsed.href,
      publishedAt: new Date(t).toISOString(), fetchedAt: now.toISOString(), mode: 'live',
    })
  }
  return [...rows.values()]
}

export function publicPage(url:URL) {
  return url.protocol==='https:' && !url.username && !url.password && !url.port &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) && !/\.(?:localhost|local|internal)$/i.test(url.hostname)
}

// 接受搜索结果或研究室用户提供的公开 HTTPS 链接。除已验证的巨潮 PDF 路径外，本机不访问第三方网址。
export async function readWeb(row:Evidence,signal?:AbortSignal):Promise<Evidence> {
  if(!searchEnabled()||row.mode!=='live'||!row.url||!publicPage(new URL(row.url)))throw Error('无法读取')
  const file=await extractFiling(row,deadline(signal,15000))
  if(file.body)return {...row,...file,kind:'filing',excerptOnly:false,source:'巨潮资讯 · PDF'}
  const content=await (async()=>{
    const res=await fetch('https://api.deepseek.com/v1/tools/fetch',{
      method:'POST',redirect:'error',signal:deadline(signal),
      headers:{Authorization:'Bearer '+process.env.DEEPSEEK_API_KEY!.trim(),'Content-Type':'application/json'},
      body:JSON.stringify({url:row.url})
    })
    if(!res.ok)throw Error('网页暂不可用')
    const raw=await res.json() as {content?:string}
    if(typeof raw.content!=='string'||!raw.content.trim())throw Error('无正文')
    searchReceipt(1)
    return raw.content.trim()
  })().catch(error=>{searchReceipt();throw error})
  return {...row,source:new URL(row.url).hostname+' · 网页',excerptOnly:false,text:content.slice(0,600),
    body:{kind:'web',locator:'网页提取正文',text:content.slice(0,80000),originalLength:content.length}}
}
