import type { Evidence, Message, ResearchInput, Role } from '../contracts.ts'

export const roles: Role[] = ['macro', 'fundamental', 'market', 'sentiment']
export const focus = {
  macro: '宏观政策。区分草案、公布日和生效日，逐项核对适用对象、门槛、过渡期与企业已知条件。点明首个受影响的环节和传到公司的必要条件。不能把补贴当成利润，政策延续须标注原始日期。',
  fundamental: '企业基本面。优先使用各公司最新产销、交付、财报指标。列出各公司最重要的观察，分清单位、期间、批发与交付、集团与品牌。围绕最有解释力的一组差异，拆解量价、区域或车型贡献，给出证据支持的解释和替代解释。使用复算结果，不能把海外出货当作国内零售。下一份什么数据能区分两种解释？',
  market: '盘面。仅按同市场、同一时间段比较个股与基准。先核对时区与发布先后。缺基准或成交量时明说缺项。涨跌与消息同时发生不能证明因果，不以收盘后公告解释当日涨跌。',
  sentiment: '舆情。用帖子正文提取一条可核验的主张。注明原始样本、城市和适用范围，区分转发与独立印证。清楚交代可确认的最小范围和能推翻判断的材料，不复述个人信息。只代表本次抽取的少量样本，不能把热度或个人猜测当作事实或总体态度。',
}
const domains: Record<Role, Evidence['kind'][]> = {
  macro: ['policy'], fundamental: ['filing', 'industry'],
  market: ['quote'], sentiment: ['community', 'news'],
}

export const ids = (rows: Evidence[]) => rows.map(v => v.id)
export const trim = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s
export const first = (row: Evidence) => row.text.trim().split(/[。；\n]/)[0]?.trim() || row.title
export const unique = (items: string[]) => [...new Set(items)]
export type Search = (query: string) => Promise<Evidence[]>

// 同一份日报内共享缓存。跨用户的材料、演示数据和真实证据不能混用。
export class EvidenceDesk {
  rows: Evidence[] = []
  private seen = new Set<string>()
  private cache = new Map<string, Message>()
  private budget = 2
  private readonly input: ResearchInput
  private readonly search?: Search

  constructor(input: ResearchInput, search?: Search) {
    this.input = input
    this.search = input.mode === 'live' ? search : undefined
    this.include(input.evidence)
  }

  private include(rows: Evidence[]): Evidence[] {
    const accepted: Evidence[] = []
    for (const e of rows) {
      if (e.mode !== this.input.mode || !e.id || this.seen.has(e.id)) continue
      if (e.symbols.length && !this.input.holdings.some(h => e.symbols.includes(h.symbol))) continue
      const published = Date.parse(e.publishedAt)
      if (!Number.isFinite(published) || published > Date.parse(this.input.date + 'T23:59:59.999+08:00')) continue
      if (e.url && !/^https?:\/\//i.test(e.url)) continue
      this.seen.add(e.id)
      this.rows.push(e)
      accepted.push(e)
    }
    return accepted
  }

  forRole(role: Role) {
    // 每类都保留席位，避免快讯淹没企业公告。
    return domains[role].flatMap(kind => {
      const rows = this.rows.filter(e => e.kind === kind)
        .sort((x, y) => Number(!!y.body) - Number(!!x.body) || Date.parse(y.publishedAt) - Date.parse(x.publishedAt))
      const group = new Map<string, Evidence>()
      for (const row of rows) {
        const key = [...row.symbols].sort().join('|')
        if (!group.has(key)) group.set(key, row)
      }
      const paired=rows.filter(e=>e.relatedId || rows.some(r=>r.relatedId===e.id))
      return [...new Set([...paired,...group.values(), ...rows])].slice(0,
        kind === 'community' ? 20 : kind === 'filing' ? 25 : 6)
    })
  }

  async investigate(question: string, requester: Role, id: string, warnings: Set<string>): Promise<Message> {
    const key = question.replace(/[\p{P}\s]/gu, '').toLowerCase()
    const saved = this.cache.get(key)
    if (saved) return { ...saved, id, target: requester }

    const words = key.match(/[a-z\d]{2,}/g) ?? []
    // 连续双字比单字具有更好的区分度。
    const terms = unique([...key.matchAll(/(?=([\p{Script=Han}]{2}))/gu)].map(m => m[1]!)
      .concat(words))
    const ranked = this.rows.map(e => {
      const score = (v:string) => terms.filter(term => v.toLowerCase().includes(term)).length
      const title = score(e.title)
      let best = e.text
      let matches = score(best)
      // 在本地完整正文里定位问句相关段落，而非反复传输整份附件。
      const body = e.body?.text ?? ''
      for (let i=0; i<body.length; i+=240) {
        const part = body.slice(i,i+360)
        const value = score(part)
        if (value>matches) { best=part; matches=value }
      }
      return { e, score: Math.max(matches,title), best }
    }).sort((a,b) => b.score - a.score)
    // 长问题只重叠“日期”等一个常用词时，不纳入材料列表。
    const min = Math.max(terms.length > 4 ? 2 : 1, (ranked[0]?.score ?? 0) * 0.4)
    const local = ranked.filter(r => r.score >= min).slice(0, 2).map(r => ({...r.e,text:r.best}))

    let scope = '已检查本期材料'
    let web: Evidence[] = []
    if (this.search && this.budget > 0) {
      this.budget--
      try {
        const known = new Set(this.rows.map(e=>e.url).filter(Boolean))
        const fresh = (await this.search(question)).filter(e => {
          if (!e.url) return true
          if (known.has(e.url)) return false
          known.add(e.url)
          return true
        })
        web = this.include(fresh.slice(0, 2))
        scope = web.length ? '补查得到以下线索，网页摘要仍需核对原文' : '补查没有带来新的可用材料'
      } catch {
        warnings.add('一次网络补查未完成，相关结论只引用已有材料。')
        scope = '网络补查暂时不可用，已检查本期材料'
      }
    } else if (this.search) scope = '已达到本期两次联网补查上限，仅检查现有材料'

    const found = [...web, ...local]
    const summary = found.length ? trim((web.length ? '新增线索 · ' : '本期材料 · ') + found[0]!.title, 60) : '本期未找到可核对的材料，保留问题。'
    const full = [`委托问题：${question}`, scope + '。', ...found.map(e =>
      `《${e.title}》\n${trim(e.text, 260)}`)].join('\n\n')
    const response: Message = { id, role: 'search', stage: 'discussion', target: requester,
      summary, full, evidenceIds: ids(found) }
    this.cache.set(key, response)
    return response
  }
}
