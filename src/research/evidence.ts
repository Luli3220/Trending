import type { Evidence, Message, ResearchInput, Role } from '../contracts.ts'

export const roles: Role[] = ['macro', 'fundamental', 'market', 'sentiment']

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
  private pending = new Map<string, Promise<Message>>()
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
      return [...new Set([...paired,...group.values(), ...rows])]
    })
  }

  async investigate(question: string, requester: Role, id: string, warnings: Set<string>): Promise<Message> {
    const key = question.replace(/[\p{P}\s]/gu, '').toLowerCase()
    const saved=this.cache.get(key)
    if(saved)return {...saved,id,target:requester}
    let job=this.pending.get(key)
    if(!job){
      job=this.find(question,key,requester,id,warnings)
      this.pending.set(key,job)
    }
    try{return {...await job,id,target:requester}}finally{this.pending.delete(key)}
  }

  private async find(question:string,key:string, requester:Role,id:string,warnings:Set<string>):Promise<Message>{
    const words = key.match(/[a-z\d]{2,}/g) ?? []
    // 连续双字比单字具有更好的区分度。
    const terms = unique([...key.matchAll(/(?=([\p{Script=Han}]{2}))/gu)].map(m => m[1]!)
      .concat(words))
    const ranked = this.rows.filter(e=>!e.id.startsWith('web-')).map(e => {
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
    if (this.search) {
      try {
        const known = new Map(this.rows.filter(e=>e.url).map(e=>[e.url,e]))
        const existing:Evidence[]=[]
        const fresh = (await this.search(question)).filter(e => {
          if (!e.url) return true
          if (known.has(e.url)){existing.push(known.get(e.url)!);return false}
          known.set(e.url,e)
          return true
        })
        web = [...new Set([...existing.filter(e=>this.seen.has(e.id)&&!local.some(r=>r.id===e.id)),...this.include(fresh)])]
        scope = web.length ? '取得以下补充材料，缺正文时仅作线索' : '补查没有带来新的可用材料'
      } catch {
        warnings.add('一次网络补查未完成，相关结论只引用已有材料。')
        scope = '网络补查暂时不可用，已检查本期材料'
      }
    }

    const found = [...web, ...local.filter(r=>!web.some(e=>e.id===r.id))]
    const summary = found.length ? trim((web.length ? '补查 · ' : '本期材料 · ') + found[0]!.title, 60) : '本期未找到可核对的材料，保留问题。'
    const full = [`委托问题：${question}`, scope + '。', ...found.map(e =>
      `《${e.title}》\n${trim(e.text, 260)}`)].join('\n\n')
    const response: Message = { id, role: 'search', stage: 'discussion', target: requester,
      summary, full, evidenceIds: ids(found) }
    this.cache.set(key, response)
    return response
  }
}
