import type { Material } from './model.ts'

const maxBytes = 1_500_000
const maxChars = 80_000

async function readPolicy(url: string, signal: AbortSignal) {
  // 只接受国务院政策库标准详情页。索引和正文里的外链均不跟随。
  if (!/^https:\/\/www\.gov\.cn\/zhengce\/zhengceku\/(?:\d{6}|\d{4}-\d{2}\/\d{2})\/content_\d+\.html?$/.test(url)) return
  const res = await fetch(url, {
    signal, redirect: 'error',
    headers: { 'User-Agent': 'Wangchao/1.0 (personal academic data monitor)' },
  })
  if (!res.ok || !res.body || res.redirected || Number(res.headers.get('content-length')) > maxBytes ||
      !/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) {
    await res.body?.cancel()
    return
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8', {fatal:true})
  let bytes = 0, html = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return html + decoder.decode()
      bytes += value.byteLength
      if (bytes > maxBytes) return
      html += decoder.decode(value,{stream:true})
    }
  } finally { await reader.cancel() }
}

const entities: Record<string,string> = {
  nbsp:' ',ensp:' ',emsp:' ',thinsp:' ',amp:'&',quot:'"',apos:"'",lt:'＜',gt:'＞',
}
const plain = (html: string) => html.replace(/<[^<>]*>/g,'')
  .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/ig, (_, name:string) => {
    if (name[0] !== '#') return entities[name.toLowerCase()] ?? ' '
    const cp = name[1]!.toLowerCase() === 'x' ? parseInt(name.slice(2),16) : Number(name.slice(1))
    return cp >= 32 && cp <= 0x10ffff && cp !== 60 && cp !== 62 ? String.fromCodePoint(cp) : ' '
  })
  .replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
  .replace(/\s+/g,' ').trim()

function content(html: string) {
  // 页面同时含桌面版、手机版、政策解读与页脚，仅取带 UCAP-CONTENT 的一份。
  const start = /<div\b[^>]*\bid\s*=\s*["']UCAP-CONTENT["'][^>]*>/i.exec(html)
  if (!start) return
  const rest = html.slice(start.index+start[0].length)
  let depth = 1
  for (const tag of rest.matchAll(/<\/?div\b[^>]*>/gi)) {
    depth += tag[0][1] === '/' ? -1 : 1
    if (depth === 0) return rest.slice(0,tag.index)
  }
}

const compact = (s:string) => s.replace(/\s/g,'')
const heading = /^(第[一二三四五六七八九十百〇零\d]+条|（[一二三四五六七八九十百\d]+）)\s*/
const dateClause = /自(?:\d{4}年\d{1,2}月\d{1,2}日|发布之日|公布之日)起(?:正式)?(?:施行|实施|执行|生效)/
const amount = /\d+(?:\.\d+)?\s*(?:%|％|万元|元)/
const topic = /汽车|乘用车|燃油车|新能源车|购车|动力电池|储能|光伏|轨道交通|自动驾驶|充电设施/

// 保留完整原句，先给执行日期与两类补贴标准，再带上资格条件。不得从成文日推断执行日。
function excerpt(lines: string[], header:string) {
  const entries = lines.map((line,index) => {
    const label = line.match(heading)?.[1] ?? '第' + (index+1) + '段'
    const parts = line.replace(heading,'').match(/[^。！？]+[。！？]?/g) ?? []
    return {line, label, parts}
  })
  const labels = new Set<string>()
  const selected = new Set<string>()
  let text = header
  function add(label:string, sentence:string) {
    const next = '【' + label + '】' + sentence
    if (selected.has(next) || next.length+text.length+1 > 1000) return
    text += '\n' + next
    labels.add(label)
    selected.add(next)
  }
  for (const e of entries) for (const s of e.parts) if (dateClause.test(s)) add(e.label,s)
  for (const e of entries) for (const s of e.parts) {
    if (/申报主体|本通知适用于|本办法适用于|适用对象/.test(s)) add(e.label,s)
  }
  const relevant = entries.filter(e => topic.test(e.line) && e.parts.some(s=>s.includes('。')))
  for (const e of relevant) for (const s of e.parts) if (amount.test(s) && topic.test(s)) add(e.label,s)
  for (const e of relevant) for (const s of e.parts) {
    if (/只能选择|不得自行变更|全国统一|全国范围执行/.test(s)) add(e.label,s)
  }
  for (const e of relevant) for (const s of e.parts) {
    if (/登记在申请人名下|登记在本人名下|购置税|新车发票|注册登记的/.test(s)) add(e.label,s)
  }
  // 限制一般背景，避免整篇重复发送给每位专家。
  for (const e of relevant) for (const s of e.parts) {
    if (topic.test(s) && text.length < 300) add(e.label,s)
  }
  if (!labels.size) return
  return {text,locator:[...labels].join('、')}
}

export async function extractPolicy(item: Material, signal: AbortSignal): Promise<Material> {
  if (!item.url || signal.aborted) return item
  try {
    const timeout = AbortSignal.any([signal,AbortSignal.timeout(5500)])
    const doc = await readPolicy(item.url,timeout)
    if (!doc || timeout.aborted) return item
    const html = doc.replace(/<!--[\s\S]*?-->/g,'')
      .replace(/<(script|style|noscript|template|iframe|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
      .replace(/<(\w+)\b[^>]*(?:\shidden\b|display:\s*none|visibility:\s*hidden)[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
    const body = content(html)
    if (!body) return item
    const lines = body.split(/<br\b[^>]*>|<\/(?:p|h[1-6]|div|tr|li)>/i).map(plain).filter(Boolean)
    const raw = lines.join('\n')
    const title = item.title.replace(/^背景文件\s*·\s*/, '')
    // 用页面内标题确认搜索命中，避免将错误页、跳转页或另一份文件当正文。
    if (!title || !compact(raw.slice(0,360)).startsWith(compact(title)) || raw.length < 120) return item
    const fields = new Map([...html.matchAll(/<li>\s*<span>(发文字号|成文日期|发文机关)：<\/span>\s*<span>([^<]{1,300})<\/span>/g)]
      .map(m=>[m[1]!,plain(m[2]!)]))
    const no = fields.get('发文字号') || lines[1]?.match(/^[^。]{2,35}号$/)?.[0]
    const date = fields.get('成文日期')
    const status = /征求意见|草案/.test(title) ? '征求意见或草案' : '政府网公开文本'
    const header = [status + (raw.includes('本文有删减') ? '（原网站有删减）' : ''),no,date && '成文于'+date]
      .filter(Boolean).join('，')+'。'
    const clipped = raw.slice(0,maxChars)
    const found = excerpt(clipped.split('\n'),header)
    if (!found) return item
    return {
      ...item, title, text:found.text,
      body:{kind:'policy',text:clipped,originalLength:raw.length,
        locator:[no,found.locator].filter(Boolean).join(' · '),publisher:fields.get('发文机关') || '中国政府网'},
    }
  } catch {
    // 正文不可用时继续保留带原文链接和时间的政策索引。
    return item
  }
}
