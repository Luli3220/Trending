import type {Evidence,Security} from '../contracts.ts'
import {createHash} from 'node:crypto'
import type { DataProvider, Kind, Material } from './model.ts'
import { dateCN, resolve, TooManyRequests } from './model.ts'
import { collectPosts } from './community.ts'

// Real mode only. URLs originate in this adapter or server-side configuration.
// Search snippets, announcement titles, heat ranks and prices have different semantics.
export { TooManyRequests }

type Row = Record<string, unknown>
const obj = (x: unknown): Row => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('invalid object')
  return x as Row
}
const list = (x: unknown) => {
  if (!Array.isArray(x)) throw Error('invalid list')
  return x.map(obj)
}
const clean = (x: unknown, max = 180) => typeof x === 'string'
  ? x.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const stamp = (x: unknown) => {
  const time = Number(x)
  if (!Number.isFinite(time) || time < 1e11) throw Error('missing date')
  return new Date(time).toISOString()
}
const get = async (url: string, signal: AbortSignal, body?: URLSearchParams, encoding = 'utf-8') => {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET', body, signal, redirect: 'error',
    headers: { 'User-Agent': 'Wangchao/1.0 (personal academic data monitor)' },
  })
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 429) throw new TooManyRequests(Number(res.headers.get('retry-after')))
    throw Error('upstream failed')
  }
  if (!res.body) throw Error('empty')
  const reader = res.body.getReader(), decoder = new TextDecoder(encoding)
  let size = 0, result = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) return result + decoder.decode()
    size += chunk.value.byteLength
    if (size > 2_000_000) { await reader.cancel(); throw Error('too large') }
    result += decoder.decode(chunk.value, { stream:true })
  }
}
export const json = async (url: string, signal: AbortSignal, body?: URLSearchParams): Promise<unknown> =>
  JSON.parse(await get(url, signal, body))
const adapter = (name: string, kind: Kind, fetch: DataProvider['fetch']): DataProvider =>
  ({ name, supports: n => n.mode === 'live' && n.dataset === kind &&
      n.variant !== 'eastmoney' && (kind !== 'community' || n.variant === 'attention'), fetch })

// 不让紧随财报的股份变动表挤掉经营数据。最多额外保留一份财报和一份产销或交付公告。
export function selectFilings(rows:Material[]) {
  const chosen=rows.slice(0,3)
  for (const kind of [/季度报告|季度业绩|财务业绩|年度报告|中期报告|半年度报告|业绩公告/,/交付更新|产销快报|销量快报|产销数据/]) {
    const found=rows.find(row=>kind.test(row.title) && !/预告|补充说明|提示性公告/.test(row.title))
    if (found && !chosen.some(row=>row.url===found.url)) chosen.push(found)
  }
  return chosen
}

export async function disclosures(symbol:string, now:number, signal:AbortSignal, annual=false) {
  const stock = resolve(symbol)
  const code = stock.symbol.split('.')[0]!
  const form = new URLSearchParams({
    pageNum: '1', pageSize: '30', tabName: 'fulltext',
    column: stock.symbol.endsWith('.HK') ? 'hke' : 'szse',
    stock: code + ',' + stock.orgId,
    seDate: dateCN(now - (annual ? 420 : 30) * 86400_000) + '~' + dateCN(now), isHLtitle:'true',
  })
  if (annual && !symbol.endsWith('.HK')) form.set('category','category_bndbg_szsh;category_ndbg_szsh')
  const data = obj(await json('https://www.cninfo.com.cn/new/hisAnnouncement/query',signal,form))
  if (data.announcements === null && Number(data.totalAnnouncement) === 0) return []
  const rows = list(data.announcements)
  const out: Material[] = []
  for (const row of rows) {
    if (row.secCode !== code || (row.orgId != null && row.orgId !== stock.orgId)) continue
    const path = clean(row.adjunctUrl)
    if (!/^finalpage\/[\d-]+\/[\w.-]+\.pdf$/i.test(path)) continue
    const title = clean(row.announcementTitle)
    out.push({ title, text: stock.name + '披露《' + title + '》。仅获取公告索引，具体金额与条款需核对附件。',
      publishedAt: stamp(row.announcementTime), url: 'https://static.cninfo.com.cn/' + path })
  }
  if (rows.length && !out.length) throw Error('no matching documents')
  return out
}

const announcements = adapter('巨潮资讯','filing',async (need,now,signal) =>
  selectFilings(await disclosures(need.subject,now,signal)))

async function policyPage(subject:string,now:number,signal:AbortSignal) {
  const qs = new URLSearchParams({ t:'zhengcelibrary', q:subject, sort:'pubtime', p:'0', n:'20' })
  const data = obj(await json('https://sousuo.www.gov.cn/search-gov/data?' + qs,signal))
  const result = obj(obj(obj(data.searchVO).catMap).bumenfile).listVO
  const rows = list(Array.isArray(result) ? result : obj(result).list)
  const out: Material[] = []
  for (const row of rows) {
    const title = clean(row.title)
    if (subject === '汽车以旧换新' ? !/汽车|乘用车|车辆|以旧换新/.test(title) : !title.includes(subject)) continue
    if (Number(row.ptime) < now - 760 * 86400_000) continue
    let url: URL
    try { url = new URL(String(row.url)) } catch { continue }
    if (!url.hostname.endsWith('.gov.cn') || url.username || url.password || url.port || !/^https?:$/.test(url.protocol)) continue
    url.protocol = 'https:'
    const publishedAt = stamp(row.ptime)
    const prefix = now - Date.parse(publishedAt) > 7 * 86400_000 ? '背景文件 · ' : ''
    out.push({ title:prefix+title, text: '政策库于 ' + dateCN(Date.parse(publishedAt))
      + ' 收录《' + title + '》。索引只证明收录，适用对象和生效日期待查原文。', url:url.href, publishedAt })
  }
  return out
}

const policy = adapter('国务院政策文件库','policy',async (need, now, signal) => {
  const out=await policyPage(need.subject,now,signal)
  const recent=out.filter(r=>Date.parse(r.publishedAt)>=now-365*86400_000).slice(0,3)
  const year=recent.map(r=>r.title.match(/(20\d\d)年汽车以旧换新补贴实施细则/)?.[1]).find(Boolean)
  if(year && need.subject==='汽车以旧换新'){
    const query=(Number(year)-1)+'年汽车以旧换新'
    const candidates=await policyPage(query,now,AbortSignal.any([signal,AbortSignal.timeout(3000)])).catch(()=>[])
    const previous=candidates.find(r=>/工作|实施细则/.test(r.title))
    if (previous && !recent.some(r=>r.url===previous.url)) recent.push(previous)
  }
  return recent
})

// An unrelated Q&A can mention automotive work in a business description below the
// actual story. Match the source headline, or just its lead if no headline exists.
export function industryHeadline(text: string): string | undefined {
  const extracted = /^【([^】]{1,200})】/.exec(text)
  const lead = extracted ? extracted[1]! : text.split(/[。！？\n]/)[0]!.slice(0,80)
  const topic = /乘用车|汽车|整车|新能源车|电动[汽轿]车|购车|车企|车市|新车销量|汽车以旧换新|动力电池|充电桩|换电站/
  const noise = /人形机器人|具身智能|智能穿戴|机器人配件|涨停板|概念股|商业航天|空袭|遭袭|炮击|车祸|交通事故/
  if (!topic.test(lead) || noise.test(lead)) return
  return lead.slice(0,80)
}

const news = adapter('新浪财经快讯','news',async (need, now, signal) => {
  const data = obj(await json('https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=50&zhibo_id=152&tag_id=0&dire=f&dpc=1',signal))
  const rows = list(obj(obj(obj(data.result).data).feed).list)
  const out: Material[] = []
  for (const row of rows) {
    const text = clean(row.rich_text,380)
    const title = need.variant === 'stream' ? headline(text) : industryHeadline(text)
    if (!title || !/^\d+$/.test(String(row.id))) continue
    const time = clean(row.create_time)
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time)) continue
    const publishedAt = new Date(time.replace(' ','T')+'+08:00').toISOString()
    const age = now-Date.parse(publishedAt)
    if (age < 0 || age > 86_400_000) continue
    out.push({ title, text, publishedAt,
      url:'https://finance.sina.com.cn/7x24/notification.shtml?docid='+String(row.id) })
    if (need.variant !== 'stream' && out.length === 3) break
  }
  return out
})

function quoteDate(raw: string): string {
  const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw.replace(/[-/: ]/g,''))
  if (!parts) throw Error('invalid exchange time')
  const [, y,m,d,h,i,s] = parts
  return new Date(`${y}-${m}-${d}T${h}:${i}:${s}+08:00`).toISOString()
}

const quote = adapter('腾讯证券快照','quote',async (need, now, signal) => {
  const stock = resolve(need.subject)
  const [code, suffix] = stock.symbol.split('.')
  const ticker = suffix!.toLowerCase() + code
  const raw = await get('https://qt.gtimg.cn/q='+ticker, signal, undefined, 'gb18030')
  const vals = raw.split('"')[1]?.split('~') ?? []
  const price = Number(vals[3]), change = Number(vals[32])
  if (!raw.startsWith('v_'+ticker+'=') || vals[2] !== code || !(price > 0)
      || !vals[32] || !Number.isFinite(price + change)) throw Error('bad quote')
  const publishedAt = quoteDate(vals[30] ?? '')
  if (Date.parse(publishedAt) > now + 60_000 || now - Date.parse(publishedAt) > 7 * 86400_000) throw Error('stale quote')
  const unit = suffix === 'HK' ? '港元' : '元'
  const title = `${stock.name} · ${change >= 0 ? '+' : ''}${change.toFixed(2)}%`
  return [{ title, text: `${stock.name}（${stock.symbol}）快照为 ${price} ${unit}，较前收盘变动 ${change.toFixed(2)}%。报价时间以来源为准，可能有延迟。`,
    publishedAt, url: 'https://gu.qq.com/'+ticker }]
})

function aktools(root: string) {
  const base = new URL(root)
  if (!/^https?:$/.test(base.protocol) || base.username || base.password) throw Error('AKTOOLS_URL')
  const query = async (method: string, params: Record<string,string>, signal: AbortSignal) => {
    const url = new URL('/api/public/'+method,base)
    url.search = new URLSearchParams(params).toString()
    return list(await json(url.href,signal))
  }
  const heat = adapter('AKTools · 东财人气','community',async (n,now,signal) => {
    const { name, symbol } = resolve(n.subject)
    const [code,suffix] = symbol.split('.')
    const hk = suffix === 'HK'
    const values = await query(hk ? 'stock_hk_hot_rank_latest_em' : 'stock_hot_rank_latest_em',
      { symbol: hk ? code! : suffix! + code }, signal)
    const item = Object.fromEntries(values.map(v => [String(v.item),v.value]))
    if (!String(item.srcSecurityCode).endsWith(code!) || !/^\d+$/.test(String(item.rank)) || Number(item.rank)<1) throw Error('rank')
    const time = String(item.calcTime ?? '')
    const publishedAt = /^\d{13}$/.test(time) ? stamp(time) : quoteDate(time)
    if (Date.parse(publishedAt) > now + 60_000 || now - Date.parse(publishedAt) > 7 * 86400_000) throw Error('stale rank')
    return [{ title:name + ' · 东财人气榜第 ' + item.rank + ' 位',
      text: name + '在该市场人气榜排序为第 ' + item.rank + ' 位。排名仅反映关注度，未采集帖子正文，不能推断观点方向。',
      publishedAt, url:'https://guba.eastmoney.com/rank/stock?code='+(hk ? 'HK_' : suffix)+code }]
  })
  const retail = adapter('AKTools · 乘联会','industry',async (_need,now,signal) => {
    const rows = await query('alternative_car_market_man_rank_cpca',{ symbol:'狭义乘用车-单月',indicator:'零售' },signal)
    const month = Object.keys(rows[0] ?? {}).filter(k => /^\d{4}年\d{1,2}月$/.test(k))
      .sort((a,b) => a.localeCompare(b,'zh-CN',{ numeric:true })).at(-1)
    if (!month) throw Error('month')
    const names = rows.flatMap(r => {
      const name = clean(r['厂商'],24)
      return name && Number.isFinite(Number(r[month])) && r[month] !== null ? [name + ' ' + Number(r[month])] : []
    })
    if (!names.length) throw Error('missing volumes')
    return [{ title:month + '狭义乘用车厂商零售表',
      text: month + '国内狭义乘用车零售表列示' + names.join('、') + '。表内单位依照原表，记录时间为首次观察日，不能与全球批发量直接比较。',
      url:'https://data.cpcadata.com/ManRank', publishedAt:new Date(dateCN(now)+'T00:00:00+08:00').toISOString() }]
  })
  return [heat,retail]
}
export function liveProviders(): DataProvider[] {
  const posts: DataProvider = {
    name: '东方财富股吧',
    supports: n => n.mode === 'live' && n.dataset === 'community' && n.variant === 'posts',
    fetch: (n,now,signal) => collectPosts(n.subject,now,signal),
  }
  const fixed = [announcements,policy,quote,news,posts,eastNews,eastNotices]
  if (!process.env.AKTOOLS_URL) return fixed
  try { return [...fixed,...aktools(process.env.AKTOOLS_URL)] }
  catch { return fixed }
}

function headline(text:string) {
  return /^【([^】]+)】/.exec(text)?.[1]?.slice(0,100) || text.split(/[。！？]/)[0].slice(0,80)
}

const eastNews:DataProvider = {
  name:'东财快讯',
  supports:n=>n.mode==='live' && n.dataset==='news' && n.variant==='eastmoney',
  async fetch(_need,now,signal) {
    const data=obj(await json('https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&pageSize=50&sortEnd=&req_trace=',signal))
    return list(obj(data.data).fastNewsList).slice(0,50).flatMap(row=>{
      const at=Date.parse(clean(row.showTime).replace(' ','T')+'+08:00')
      const title=clean(row.title)
      if (!title || !/^\d+$/.test(String(row.code)) || !(at<=now && at>=now-86400_000)) return []
      return [{title,text:clean(row.summary,380)||title,publishedAt:new Date(at).toISOString(),
        url:'https://finance.eastmoney.com/a/'+row.code+'.html'}]
    })
  },
}

const eastNotices:DataProvider = {
  name:'东财公告',
  supports:n=>n.mode==='live' && n.dataset==='filing' && n.variant==='eastmoney',
  async fetch(need,now,signal) {
    const stock=resolve(need.subject)
    const code=stock.symbol.split('.')[0]
    const q=new URLSearchParams({sr:'-1',page_size:'30',page_index:'1',client_source:'web',
      stock_list:code,ann_type:stock.symbol.endsWith('.HK')?'H':'A'})
    const data=obj(await json('https://np-anotice-stock.eastmoney.com/api/security/ann?'+q,signal))
    return list(obj(data.data).list).flatMap(row=>{
      const date=clean(row.notice_date).slice(0,10)
      const title=clean(row.title)
      if (!title || !/^AN\d+$/.test(String(row.art_code)) || !list(row.codes).some(v=>v.stock_code===code)
          || !/^\d{4}-\d\d-\d\d$/.test(date) || date<dateCN(now-30*86400_000) || date>dateCN(now)) return []
      return [{title,text:stock.name+'公告索引《'+title+'》，具体内容待核对原件。',
        publishedAt:new Date(date+'T00:00:00+08:00').toISOString(),
        url:'https://data.eastmoney.com/notices/detail/'+code+'/'+row.art_code+'.html'}]
    })
  },
}

// Reuse the quote provider for consistent timestamps and comparison windows.
export async function marketContext(holdings:Security[],now:number):Promise<Evidence[]>{
  const universe:Record<string,string>={}
  for(const h of holdings){
    if(h.symbol.endsWith('.HK'))universe.hkHSI='恒生指数'
    else Object.assign(universe,{sh000300:'沪深300',sz399976:'新能源车指数',
      sh601633:'长城汽车',sh600104:'上汽集团',sh601127:'赛力斯'})
  }
  for(const h of holdings)delete universe[h.symbol.slice(-2).toLowerCase()+h.symbol.split('.')[0]]
  if(!Object.keys(universe).length)return []
  const data=await get('https://qt.gtimg.cn/q='+Object.keys(universe).join(','),AbortSignal.timeout(10000),undefined,'gb18030')
  const rows:Evidence[]=[]
  for(const line of data.split(';')){
    const ticker=line.match(/v_(\w+)=/)?.[1]
    if(!ticker||!Object.hasOwn(universe,ticker))continue
    const vals=line.split('"')[1]?.split('~')??[]
    if(vals[2]!==ticker.slice(2)||!vals[32]||!Number.isFinite(Number(vals[32]))||!(Number(vals[3])>0))continue
    if(ticker!=='sz399976'&&vals[1]!==universe[ticker])continue
    let publishedAt:string
    try{publishedAt=quoteDate(vals[30])}catch{continue}
    const age=now-Date.parse(publishedAt)
    if(age < -60000 || age>7*86400_000)continue
    const title=universe[ticker]+'（'+ticker+'）',change=Number(vals[32])
    rows.push({id:'benchmark-'+createHash('sha256').update(line).digest('hex').slice(0,20),kind:'quote',
      title,source:'腾讯证券 · 市场参照',mode:'live',symbols:[],publishedAt,fetchedAt:new Date(now).toISOString(),
      url:'https://gu.qq.com/'+ticker,text:title+' 较前收盘变动 '+change+'%，仅作同市场同时段的比较。'})
  }
  return rows
}
