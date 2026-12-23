import type { Evidence, Message, ReportSection, ResearchInput, Role } from '../contracts.ts'
import { dateCN } from '../data/model.ts'
import { first, ids, trim, unique } from './evidence.ts'

// 离线模式只摘录可定位的材料。经营数据按原口径展示，A/H 同一简报只读一遍。
const guidance: Record<Role, string> = {
  macro: '核对正式文件的适用对象、执行日期和过渡安排，再判断对订单的影响。',
  fundamental: '核对统计期、地区和销量口径。行业零售与企业批发、交付不能直接相减。',
  market: '对照相同市场、相同交易时段的基准。价格变化本身无法说明是哪条消息起了作用。',
  sentiment: '区分当事人陈述和转述。讨论热度只能提供线索，具体说法还需向公司或原始文件核实。',
}
const empty: Record<Role, string> = {
  macro: '缺少可核对的政策原文', fundamental: '缺少企业与行业材料',
  market: '缺少可用的行情快照', sentiment: '缺少可用的讨论和报道',
}

const isDraft = (s: string) => /征求意见|草案/.test(s)
const sentence = (s: string) => /[。！？…]$/.test(s) ? s : s + '。'
const textOf = (items: Evidence[]) => items.map(e => e.text).join('\n')
const date = (e: Evidence) => dateCN(Date.parse(e.publishedAt))
const day = (e: Evidence) => date(e).slice(5).replace('-', '月') + '日'

// 不拼接跨日快照，不截断单条报价。行情源的标题已标明相对前收盘的涨跌幅。
function quotes(rows: Evidence[]) {
  const lead = rows[0]!
  const changes = rows.filter(e => date(e) === date(lead) && / · [+-][\d.]+%$/.test(e.title))
    .map(e => e.title.replace(' · ', ' '))
  const summary = day(lead) + '快照（较前收盘）' + changes.slice(0, 3).join('、')
  if (changes.length && summary.length <= 63) return summary
  return day(lead) + '，' + first(lead)
}

function relativePrice(e: Evidence) {
  // 只在同一条结构化收盘材料明确写出两组涨跌时计算。
  const pair = e.text.match(/^([^，。]{1,20})收(涨|跌)\s*([\d.]+)%[，,](.+?)同期(上涨|下跌)\s*([\d.]+)%/)
  if (!pair) return ''
  const gap = Number(pair[3]) * (pair[2] === '涨' ? 1 : -1) -
    Number(pair[6]) * (pair[5] === '上涨' ? 1 : -1)
  if (!Number.isFinite(gap)) return ''
  const benchmark = pair[4].trim().replace('恒生指数','恒指')
  return gap === 0 ? `${pair[1]}与${benchmark}涨跌幅持平` :
    `${pair[1]}${gap > 0 ? '领先' : '落后'}${benchmark} ${Math.abs(gap).toFixed(1)} 个百分点`
}

export function independent(role: Role, rows: Evidence[]): ReportSection {
  const evidenceIds = ids(rows)
  const lead = rows[0]
  if (!lead) {
    return { role, title: empty[role], summary: empty[role] + '，本期暂不判断。',
      full: `截至本次采集，${empty[role]}。\n\n后续核查建议：${guidance[role]}`, evidenceIds }
  }
  const facts = unique(rows.map(e => first(e)))
  const live = lead.mode === 'live'
  const detail = unique(rows.map(e => (live ? date(e) + '　' : '') + trim(e.text.trim() || e.title, 180))).join('\n\n')
  let title = ''
  let summary = first(lead)
  let caveat = guidance[role]
  if (role === 'macro') {
    title = isDraft(lead.title + lead.text) ? '政策草案仍待定稿' : '核对政策范围与生效时间'
    if (isDraft(lead.title + lead.text)) caveat = '正式文件出台前，不把拟议条款计入当期销量预期。'
    const clause = rows.find(e=>e.body?.kind==='policy' && /自\d{4}年.+日起执行/.test(e.text))
    const comparison=rows.find(e=>e.text.startsWith('跨年对照'))
    if (comparison) {
      title='报废更新补贴的计算口径'
      summary=first(comparison)
    } else if (clause) {
      const sentence = clause.text.split('\n').find(s=>/自\d{4}年.+日起执行/.test(s))
      title = clause.title.match(/《(.+?)》/)?.[1] ?? '政策正文摘录'
      summary = sentence ?? summary
    }
  } else if (role === 'fundamental') {
    const corporate = rows.filter((e, i) => e.kind === 'filing' &&
      rows.findIndex(r => r.kind === e.kind && r.text === e.text) === i)
    const mixed = /批发/.test(textOf(corporate)) && /交付量/.test(textOf(corporate))
    const titles = unique(corporate.map(e => e.title.replace(' · 上月', '')))
    title = !corporate.length ? '只有行业材料，缺少公司披露'
      : mixed ? '分开看批发与交付' : /交付量/.test(detail) ? '交付量与新增订单的差别' : '经营数据的口径与边界'
    if (titles.length > 1 && corporate.every(r => / · 上月/.test(r.title))) {
      summary = '上月' + titles.slice(0, 3).join('，')
    } else if (corporate.some(r=>r.body?.kind==='pdf')) {
      const count = corporate.filter(r=>r.body?.kind==='pdf').length
      title='公司披露与财务数据'
      const checked=corporate.find(e=>e.text.includes('复算单月同比'))
      summary=checked ? first(checked).replace(/第\d+页，销量合计 /,'销量 ').replace(/，上年同期 [\d,]+ 辆/,'').replace('复算单月','单月') : '提取了 '+count+' 份公告正文，优先核对各公司披露的口径和期间'
    } else if (corporate.some(r => /仅获取公告索引/.test(r.text))) {
      title = '公告索引待核对原文'
      summary = date(lead) + '，' + first(lead)
      caveat = '当前只收录公告索引。确认经营影响前，请核对附件原文中的金额、期间和生效条件。'
    }
  } else if (role === 'market') {
    const markets = unique(rows.flatMap(e => e.symbols.map(s => s.endsWith('.HK') ? '港' : '内地')))
    const rel = rows.map(relativePrice).filter(Boolean)
    title = !rel.length ? '行情快照与前收盘对比' :
      markets.length > 1 ? 'A 股和港股各看本地基准' : '个股与大盘同场比较'
    if (rel.length) summary = rel.slice(0, 2).join('，')
    else if (live) summary = quotes(rows)
    else if (facts.length > 1) summary = facts.slice(0, 2).join('。')
  } else {
    if (!rows.some(e => e.kind === 'community')) {
      title = '仅媒体报道，暂无社区样本'
      summary = '仅媒体报道，' + lead.title
      caveat = '本期未获取社区讨论，不能据此推断持有者观点。'
    } else if (rows.some(e=>e.body?.kind==='post')) {
      title='股吧讨论样本'
      summary='抽取 '+rows.filter(e=>e.body?.kind==='post').length+' 条公开主题帖，只代表个人观点'
    } else if (/人气榜排序/.test(lead.text)) {
      title = '关注度不代表看涨或看跌'
      summary += '，仅反映关注度，无法判断观点方向'
    } else title = /全国降价/.test(detail) ? '门店优惠能否推及全国？' : '哪些说法还缺旁证？'
  }
  if (live && summary.length > 63) {
    summary = role === 'sentiment' ? title : date(lead) + '，' + title + '，详见原始材料'
  }
  return { role, title, summary: sentence(trim(summary, 64)), full: detail + '\n\n' + caveat, evidenceIds }
}

export type Speech = Omit<Message, 'stage' | 'id' | 'role'>
export function discuss(role: Role, history: Message[], rows: Evidence[], trigger?: Message): Speech {
  const own = history.find(m => m.role === role)!
  const referenced = rows.filter(r => own.evidenceIds.includes(r.id))
  const reply = (action: Message['action'], target: Message['target'], summary: string,
                 full: string, evidenceIds = own.evidenceIds): Speech => ({ action, target, summary, full, evidenceIds })
  if (trigger?.role === 'search') {
    const found = rows.filter(r => trigger.evidenceIds.includes(r.id))
    if (role === 'macro' && found.some(r => r.kind === 'policy' && isDraft(r.text)
        && /补贴资格核验提前/.test(r.text) && /下单/.test(r.text) && /实施日期.{0,3}未/.test(r.text))) {
      return reply('REVISE', 'search', '补贴资格拟提前至下单时核验。已下订车辆能否适用，仍要等正式文件。',
        '补查后把观察点收窄到两个日期：正式执行日和订单认定日。两者都会影响已经下订、尚未交付的车辆。' +
        '在过渡条款明确之前，暂不估算这批订单的补贴金额。', ids(found.filter(r => r.kind === 'policy')))
    }
    const survey = found.find(e => e.kind === 'news' && /门店/.test(e.text) &&
      /库存/.test(e.text) && /(没有|未)发现全国.+指导价/.test(e.text))
    if (role === 'sentiment' && survey) {
      return reply('REVISE', 'search', '走访只确认部分库存车型有限时优惠，尚未核实“全国降价”。',
        '样本范围限制了判断。即使看到多张截图，也要排除同一活动的重复转发。' +
        '只有取得品牌统一价格通知、适用车型和起止日期，才适合扩大判断范围。', ids([survey]))
    }
    if (found.length) return reply('SUPPORT', 'search', '补查材料已列入核对范围，保留原判断。',
      trigger.full, trigger.evidenceIds)
  }
  if (trigger?.action === 'ASK' || trigger?.action === 'INVITE' || trigger?.action === 'CHALLENGE') {
    const common = unique([...own.evidenceIds, ...trigger.evidenceIds])
    if (role === 'market' && trigger.action === 'CHALLENGE' && own.evidenceIds.length) {
      return reply('AGREE', trigger.role, '先不判断涨跌原因，只比较已知的价格表现。',
        own.full + '\n\n要验证消息与价格的关系，还需要发布时间及前后相同窗口内的同行表现。', common)
    }
    if (trigger.action === 'ASK' && role === 'fundamental' && trigger.role === 'sentiment' && own.evidenceIds.length) {
      const hasOrders = /订单|提车|换款/.test(trigger.full + own.full)
      const summary = hasOrders ? '仅凭经营简报，无法判断提车变化是否由新增订单驱动。' : '单店促销与企业整体售价还缺可比数据。'
      return reply('SUPPORT', trigger.role, summary, summary + '\n\n' + own.full, common)
    }
    if (own.evidenceIds.length) return reply('SUPPORT', trigger.role, own.summary, own.full, common)
  }
  if (!trigger && role === 'macro' && isDraft(textOf(referenced))) {
    const topic = referenced.find(r => isDraft(r.text))!
    const q = /置换/.test(topic.text) ? '置换补贴资格核验的正式实施日期和过渡安排确定了吗？' :
      trim(topic.title, 34) + ' 是否已有正式文件和实施日期？'
    return reply('SEARCH', 'search', q, q + ' 请区分征求意见的截止日期、公布日期和正式实施日期。')
  }
  if (!trigger && role === 'fundamental' && referenced.some(e => e.kind === 'filing')) {
    const quotes = history.find(m => m.role === 'market')!
    if (quotes.evidenceIds.length && referenced.some(e => /仅获取公告索引/.test(e.text))) {
      return reply('CHALLENGE', 'market', '公告和报价是否在同一时间段？暂不能把行情归因于公告。',
        '公告索引只列出了标题与披露日期，还要核实正文和具体发布时间，再对照同一市场的成交记录。',
        unique([...own.evidenceIds, ...quotes.evidenceIds]))
    }
    if (quotes.evidenceIds.length) return reply('CHALLENGE', 'market',
      '这组涨跌能归因于经营变化吗？需要先对齐披露和成交时间。',
      '经营数据覆盖一个统计期，行情来自一个交易窗口。两者不能直接配对。' +
      '请核实消息是否先于价格变动，是否有同一市场的参考基准。', unique([...own.evidenceIds, ...quotes.evidenceIds]))
    return reply('INVITE', 'market', '有同一时段的交易数据吗？', '请核对基准和交易时间，缺数据就暂缓比较。')
  }
  if (!trigger && role === 'sentiment' && referenced.some(e => e.kind === 'community' && /全国降价/.test(e.text))) {
    return reply('SEARCH', 'search', '门店优惠是否只限库存车型？有全国统一调整指导价的通知吗？',
      '请找能确认优惠覆盖城市、车型和有效期的独立材料，排除同一张截图的多次转发。')
  }
  if (!trigger && role === 'sentiment' && referenced.some(e => e.kind === 'community' && !/仅反映关注度/.test(e.text))) {
    return reply('ASK', 'fundamental', '现有经营披露能验证讨论里的说法吗？',
      '需要把社区说法与同一主体、同一时间段的企业披露对照。\n\n' + own.summary)
  }
  return reply('PASS', undefined, '没有新增证据，保留现有结论。', own.summary)
}

// 可能同时收到当日行情与近一个月的披露。按材料自身的日期选题，跨日时标出各自日期。
function liveEditorial(recent: Evidence[], input: ResearchInput) {
  const filing = recent.find(e=>e.kind==='filing' && e.text.includes('复算单月同比')) ?? recent.find(e => e.kind === 'filing')
  const snapshots = recent.filter(e => e.kind === 'quote')
  const quote = snapshots[0]
  const preferFiling = filing && (!quote || date(filing) >= date(quote))
  const lead = preferFiling ? filing : quote ?? recent[0]!
  const name = input.holdings.find(h => lead.symbols.includes(h.symbol))?.name ?? ''
  const prefix = (date(lead).startsWith(input.date.slice(0, 4)) ? day(lead) : date(lead)) + '｜'
  let headline = prefix + lead.title
  if (preferFiling) {
    const label = prefix + name + '披露'
    headline = label + '《' + lead.title + '》'
    if (headline.length > 36) headline = label + '公司公告，条款待核对'
  } else if (quote) {
    headline = prefix + name + (snapshots.length > 1 ? '等持仓' : '') + '行情快照'
  } else if (headline.length > 36) headline = prefix + name + '持仓相关资料摘录'

  const filingBrief = filing && (filing.body ? first(filing).replace(/PDF 摘录$/, '') : date(filing) + '，' + first(filing))
  const marketBrief = quote && quotes(snapshots)
  const parts = preferFiling ? [filingBrief, marketBrief] : [marketBrief, filingBrief]
  if (!filing && !quote) {
    if (lead.kind === 'news' && !recent.some(e => e.kind === 'community')) parts.push('仅媒体报道，暂无社区样本')
    else if (lead.kind === 'community' && /人气榜排序/.test(lead.text)) parts.push('人气榜仅反映关注度，无法判断观点方向')
    else parts.push(first(lead))
  }
  let brief = ''
  for (const part of parts) {
    if (part && brief.length + sentence(part).length <= 125) brief += sentence(part)
  }
  if (filing && /仅获取公告索引/.test(filing.text) && brief.length <= 103) brief += '公告仅收录索引，具体条款待核对原文。'
  const watch = []
  if (filing) watch.push('核对公告附件中的适用范围、关键日期和经营影响。')
  if (quote) watch.push('按各市场的报价时间核对基准走势，快照可能有延迟。')
  if (!watch.length) watch.push('继续核实原始发布材料及适用范围。')
  return { headline, brief: brief || '材料详见下方原文，现有信息不足以判断经营影响。', watch }
}

export function editorial(sections: ReportSection[], rows: Evidence[], input: ResearchInput) {
  const recent = [...rows].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  if (input.mode === 'live' && recent.length) return liveEditorial(recent, input)
  const policy = recent.find(e => e.kind === 'policy')
  const filing = recent.find(e => e.kind === 'filing')
  const industry = recent.find(e => e.kind === 'industry')
  const quote = recent.find(e => e.kind === 'quote')
  const news = recent.find(e => e.kind === 'news' || e.kind === 'community')
  const draft = !!policy && isDraft(policy.text + policy.title)
  const promotions = rows.some(e => e.kind === 'community' && /全国降价/.test(e.text))
  const title = filing?.title ?? quote?.title ?? policy?.title ?? news?.title ?? industry?.title
  const survey = rows.find(e => e.kind === 'news' && /门店/.test(e.text) && /指导价/.test(e.text))
  const headline = draft && promotions && survey ? '置换补贴待定，门店优惠能说明什么？' :
    title ? trim(title, 28) : '本期暂无可核实的新材料'
  const parts = []
  if (filing) parts.push(trim(first(filing), 52))
  if (promotions && survey) {
    parts.push(trim(first(survey), 55))
  } else if (industry && filing && /零售/.test(industry.title) && /批发|交付/.test(filing.text)) {
    parts.push(industry.title + '，不能直接拿两组增速衡量市占率')
  } else if (quote) parts.push(sections.find(s => s.role === 'market')!.summary)
  if (draft) parts.push('政策仍在征求意见，尚待正式文件确认')
  else if (policy && !parts.length) parts.push(trim(first(policy), 74))
  if (!parts.length) parts.push(title ? trim(first((policy ?? news ?? industry)!), 72) :
    '没有足够的原始材料形成判断。请查看数据源是否更新，保留空白项。')
  const watch: string[] = []
  if (draft) watch.push('跟踪正式文件的执行日，以及已下订车辆的过渡安排。')
  if (promotions) watch.push('核实优惠适用的城市、车型和期限，查找品牌统一通知。')
  if (filing) watch.push(/批发/.test(filing.text) ? '核对同月国内零售与渠道库存，判断批发增长能否转成实际交付。' :
    /交付量/.test(filing.text) ? '对照新增订单、取消率和交付周期，核对交付变化的原因。' : '回查公司披露原件，核实统计期和业务范围。')
  if (!watch.length) watch.push('等待同一时期的公司披露，核实当前观察。')
  return { headline, brief: trim(parts.map(sentence).join(''), 125), watch }
}
