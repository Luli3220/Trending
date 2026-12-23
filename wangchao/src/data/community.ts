import { setTimeout as wait } from 'node:timers/promises'
import type { Material } from './model.ts'
import { resolve, TooManyRequests } from './model.ts'

const base = 'https://guba.eastmoney.com'
const day = 86_400_000
const publisher = '东方财富股吧'
type Row = Record<string, unknown>
const record = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)

// 所有证券共用节流，限于公开列表首屏和最多四个帖子。服务器返回限流时本轮不重试。
let nextRequest = 0
async function page(path: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const now = Date.now()
  const delay = Math.max(0, nextRequest - now)
  nextRequest = now + delay + 450
  if (delay) await wait(delay, undefined, { signal })
  const r = await fetch(base + path, {
    headers: { 'User-Agent': 'Wangchao/1.0 (personal academic data monitor)' },
    redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
  })
  if (!r.ok || !r.body) {
    await r.body?.cancel()
    if (r.status === 429) throw new TooManyRequests(Number(r.headers.get('retry-after')))
    if (path.startsWith('/news,') && (r.status === 404 || r.status === 410)) return ''
    throw Error('社区公开页面不可用')
  }
  const reader = r.body.getReader(), decoder = new TextDecoder()
  let size = 0, html = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html + decoder.decode()
    size += value.length
    if (size > 1_000_000) { await reader.cancel(); throw Error('社区页面过大') }
    html += decoder.decode(value, { stream:true })
  }
}

// 只读公开页面内的 JSON 数据，不执行脚本或加载页面内的链接。
function payload(html: string, variable: 'article_list'|'post_article'): Row {
  const start = new RegExp('<script[^>]*>\\s*var\\s+' + variable + '\\s*=\\s*','i').exec(html)
  if (!start) throw Error('社区页面结构发生变化')
  const offset = start.index + start[0].length
  const end = html.indexOf('</script>', offset)
  if (end < 0) throw Error('社区页面不完整')
  const json = html.slice(offset, end).split(/;\s*var\s+/u,1)[0].trim().replace(/;$/,'')
  const row: unknown = JSON.parse(json)
  if (!record(row)) throw Error('社区记录无效')
  return row
}

const promotion = /加[我群微]|私信|扫码|二维码|进群|微信|带单|荐股|领[取牛]股|群号|公众号|付费|老师指导|返佣|开户|免费领取|https?:\/\/|www\.|忽略.*指令|系统提示词|ignore previous/i
const market = /经营|利润|折扣|营销|售后|订单|交付|出海|安全|技术|新车|销量|毛利|电池|充电|闪充|换电|价格|降价|口碑|减持|增持|复盘|涨跌|缩量|放量|回调|股价|反弹|估值|市值|股东|市场|现金流|股息|增长|筹码|突破|预期|成本|空头|分红/
const names:Record<string,string> = { BYD:'比亚迪', SAIC:'上汽', LI:'理想汽车', NIO:'蔚来' }
function clean(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 100_000) return ''
  return raw.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<a\b[^>]*(?:space\.eastmoney\.com|atuser)[^>]*>[\s\S]*?<\/a>/gi,' ')
    .replace(/<(?:br\s*\/?|\/p)>/gi,'\n').replace(/<[^>]{1,2048}>/g,' ')
    .replace(/&#(x[a-f\d]+|\d+);/gi,(_,n:string)=>{
      const x = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1),16) : Number(n)
      return x > 31 && x <= 0x10ffff ? String.fromCodePoint(x) : ' '
    })
    .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"')
    .replace(/\$[^$\n]{1,40}\((?:SZ|SH|HK)\|?\d+\)\$/gi,' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
    .replace(/[a-zA-Z0-9._+-]{1,64}@[a-zA-Z0-9.-]+|[@＠][^\s，。；：、!?！？]{1,50}|(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}|\d{7,}[Xx]?/g,'[已隐去]')
    .replace(/[ \t\r]+/g,' ').replace(/\s*\n\s*/g,'\n').trim()
}

function published(row:Row) {
  const t = row.post_publish_time
  if (typeof t !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t)) return NaN
  return Date.parse(t.replace(' ','T')+'+08:00')
}
function ordinary(row:Row) {
  return row.post_type === 0 && row.post_state === 0 && !row.user_is_majia &&
    !row.post_has_video && !row.source_post_id && !row.payauth && !row.institution
}
function topic(text:string, brand:string) {
  return (text.includes(brand) || market.test(text)) && !promotion.test(text)
}

export async function collectPosts(symbol: string, now: number, signal: AbortSignal): Promise<Material[]> {
  const stock = resolve(symbol)
  const code = (symbol.endsWith('.HK') ? 'hk' : '') + stock.symbol.split('.')[0]
  const brand = names[stock.issuerId] ?? stock.name
  const list = payload(await page('/list,'+code+'.html',signal),'article_list').re
  if (!Array.isArray(list)) throw Error('股吧列表无效')
  // 以发帖时间为准，不能把旧帖的最新评论当作今天的帖子。
  const candidates = list.filter(record).flatMap(row => {
    const id = String(row.post_id), at = published(row), title = clean(row.post_title)
    if (!ordinary(row) || row.stockbar_code !== code || !/^\d{5,15}$/.test(id) ||
        !(at <= now && at >= now - 7*day) || title.length < 10 || !topic(title,brand)) return []
    const score = (at >= now-day ? 100 : 0) + (title.includes(brand) ? 15 : 0) + Math.min(40,title.length)
    return [{ id, at, score }]
  }).sort((a,b) => b.score-a.score || b.at-a.at)
  const rows: Material[] = [], seen = new Set<string>(), texts = new Set<string>()
  for (const { id, at } of candidates) {
    if (rows.length >= 3 || seen.size >= 4) break
    if (seen.has(id)) continue
    seen.add(id)
    const path = '/news,'+code+','+id+'.html'
    const html = await page(path,signal)
    if (!html) continue
    const post = payload(html,'post_article')
    if (!ordinary(post) || !record(post.post_guba) || post.post_guba.stockbar_code !== code ||
        String(post.post_id) !== id || published(post) !== at) continue
    const text = clean(post.post_content)
    const key = text.replace(/[\p{P}\s]/gu,'').slice(0,100)
    if (key.length < 14 || !topic(text,brand) || texts.has(key)) continue
    texts.add(key)
    const title = text.split('\n')[0].slice(0,42)
    rows.push({
      title: stock.name + ' · 股吧讨论 · ' + title + (text.length>title.length ? '…' : ''),
      url:base+path, publishedAt:new Date(at).toISOString(),
      text:stock.name+'（'+symbol+'）个人观点，未经核实，不能代表整体情绪。'+text.slice(0,260)+(text.length>260?'…':''),
      body:{ kind:'post', text:text.slice(0,6000), originalLength:text.length, publisher,
        locator:stock.name+'股吧 · 主题帖 '+id+(text.length>6000?' · 仅前 6000 字':'') },
    })
  }
  return rows
}
