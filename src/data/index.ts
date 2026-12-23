import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Evidence, Security, SourceMode, SourceStatus } from '../contracts.ts'
import { demo, demoSource } from './demo.ts'
import { industryHeadline, liveProviders, TooManyRequests } from './live.ts'
import { bound, cadence, key, listings, requirements, resolve } from './model.ts'
import { processDocuments } from './documents.ts'
import type { CollectionTask, DataProvider, DataRequirement, Material, Subscription } from './model.ts'

export type { CollectionTask, DataProvider, DataRequirement, Subscription }
const minute = 60_000
const iso = (t: number) => new Date(t).toISOString()
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24)
function parseTask(row: unknown): CollectionTask {
  const t = row as CollectionTask & { need: string }
  return { ...t, need: JSON.parse(t.need) }
}
const toPublic = ({ name, symbol, issuerId }: Security): Security => ({ name, symbol, issuerId })

// The same holdings survive a switch of mode; mode is part of every task and observation key.
const schema = `
  PRAGMA foreign_keys=ON;
  PRAGMA busy_timeout=3000;
  CREATE TABLE IF NOT EXISTS data_holdings (
    owner TEXT NOT NULL, symbol TEXT NOT NULL, PRIMARY KEY(owner,symbol)
  );
  CREATE TABLE IF NOT EXISTS data_tasks (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, need TEXT NOT NULL,
    interval INTEGER NOT NULL, due INTEGER NOT NULL, success INTEGER,
    changed INTEGER, mean REAL, samples INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '',
    rationale TEXT NOT NULL, failures INTEGER NOT NULL DEFAULT 0,
    provider TEXT, fingerprint TEXT, lease TEXT, expires INTEGER
  );
  CREATE INDEX IF NOT EXISTS data_due ON data_tasks(mode,due);
  CREATE TABLE IF NOT EXISTS data_refs (
    owner TEXT NOT NULL, symbol TEXT NOT NULL, task TEXT NOT NULL REFERENCES data_tasks(id),
    PRIMARY KEY(owner,symbol,task),
    FOREIGN KEY(owner,symbol) REFERENCES data_holdings(owner,symbol) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS data_refs_task ON data_refs(task);
  CREATE TABLE IF NOT EXISTS data_items (
    task TEXT NOT NULL REFERENCES data_tasks(id), id TEXT NOT NULL, content TEXT NOT NULL,
    current INTEGER NOT NULL, PRIMARY KEY(task,id)
  );
  CREATE TABLE IF NOT EXISTS data_cooldowns (provider TEXT PRIMARY KEY, untilAt INTEGER NOT NULL);
`

export class DataService {
  private readonly db: DatabaseSync
  private readonly mode: SourceMode
  private readonly now: () => number
  private readonly providers: DataProvider[]
  private running?: Promise<void>
  private repeat = false

  constructor(db: DatabaseSync, mode: SourceMode, options: { now?: () => number; providers?: DataProvider[] } = {}) {
    this.db = db
    this.mode = mode
    this.now = options.now ?? Date.now
    this.providers = options.providers ?? (mode === 'demo' ? [demo] : liveProviders())
    db.exec(schema)
    // 接通可选服务后的第一次启动，应立即尝试此前未配置的采集任务。
    for (const row of db.prepare("SELECT * FROM data_tasks WHERE mode=? AND status='unsupported'").all(mode)) {
      const task = parseTask(row)
      if (this.candidates(task.need).length) {
        db.prepare("UPDATE data_tasks SET status='pending',due=?,failures=0,error='' WHERE id=?").run(this.now(),task.id)
      }
    }
    for (const row of db.prepare('SELECT owner,symbol FROM data_holdings').all()) {
      this.add(String(row.owner), String(row.symbol))
    }
  }

  private atomic(body: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try { body(); this.db.exec('COMMIT') }
    catch (e) { this.db.exec('ROLLBACK'); throw e }
  }

  catalog(): Security[] { return listings.map(toPublic) }

  holdings(userId: string): Security[] {
    return this.db.prepare('SELECT symbol FROM data_holdings WHERE owner=? ORDER BY rowid')
      .all(userId).map(row => toPublic(resolve(String(row.symbol))))
  }

  add(userId: string, symbol: string, topic?: string): void {
    const stock = resolve(symbol)
    const needs = requirements(stock, this.mode, topic)
    const refs=this.db.prepare('SELECT task FROM data_refs JOIN data_tasks ON task=id WHERE owner=? AND symbol=? AND mode=?')
      .all(userId,symbol,this.mode)
    const current=new Set(refs.map(r=>r.task))
    if (current.size===needs.length && needs.every(n=>current.has(key(n)))) return
    this.atomic(() => {
      this.db.prepare('INSERT OR IGNORE INTO data_holdings VALUES (?,?)').run(userId, symbol)
      this.db.prepare(`DELETE FROM data_refs WHERE owner=? AND symbol=? AND task IN
        (SELECT id FROM data_tasks WHERE mode=?)`).run(userId, symbol, this.mode)
      for (const need of needs) {
        const def = cadence[need.dataset]
        const ref: Subscription = { user: userId, symbol, key: key(need) }
        this.db.prepare(`INSERT OR IGNORE INTO data_tasks(id,mode,need,interval,due,rationale)
          VALUES (?,?,?,?,?,?)`).run(ref.key, this.mode, JSON.stringify(need), def.minutes, this.now(), def.reason)
        this.db.prepare('INSERT INTO data_refs VALUES (?,?,?)').run(ref.user, ref.symbol, ref.key)
      }
    })
  }

  remove(userId: string, symbol: string): void {
    this.atomic(() => {
      this.db.prepare('DELETE FROM data_holdings WHERE owner=? AND symbol=?').run(userId, symbol)
      this.db.exec(`UPDATE data_tasks SET lease=NULL,expires=NULL WHERE lease IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM data_refs WHERE task=data_tasks.id)`)
    })
  }

  refresh(user:string,symbol:string) {
    // 手动重查只提前该持仓的正常任务，不绕过限流、失败退避或在途租约。
    this.db.prepare("UPDATE data_tasks SET due=? WHERE mode=? AND lease IS NULL AND status='ok' "+
      "AND id IN (SELECT task FROM data_refs WHERE owner=? AND symbol=?)").run(this.now(),this.mode,user,symbol)
  }

  private candidates(need: DataRequirement) {
    return this.providers.filter(p => p.supports(need))
  }

  sources(userId: string): SourceStatus[] {
    const rows = this.db.prepare(`SELECT t.* FROM data_tasks t WHERE mode=? AND EXISTS
      (SELECT 1 FROM data_refs WHERE owner=? AND task=t.id) ORDER BY t.rowid`).all(this.mode, userId)
    return rows.map(row => {
      const t = parseTask(row)
      const n = t.need
      const label = this.mode === 'demo' ? demoSource(n.dataset)
        : String(row.provider ?? this.candidates(n)[0]?.name ?? (n.dataset === 'industry' ? '乘联会' : '东财人气'))
      const disabled = !this.candidates(n).length
      const scope = n.scope === 'security' ? resolve(n.subject).name + ' · ' + n.subject : n.subject
      const overdue = t.success !== null && this.now() > t.due + 15 * minute
      return {
        id: t.id, name: label, scope,
        intervalMinutes: t.interval, lastSuccessAt: t.success === null ? null : iso(t.success),
        nextRunAt: disabled ? null : iso(t.due),
        state: disabled ? 'unsupported' : overdue ? 'stale' : t.status as SourceStatus['state'],
        reason: disabled ? '未启用 AKTools，设置 AKTOOLS_URL 后可用' :
          [t.error, t.rationale].filter(Boolean).join('。'),
      }
    })
  }

  evidence(userId: string, raw=false): Evidence[] {
    // Preserve relevant headlines from earlier polls even if the newest page has moved on.
    const since = iso(this.now() - 1440 * minute)
    const rows = this.db.prepare(`SELECT i.task,i.content FROM data_items i
      JOIN data_tasks t ON i.task=t.id WHERE t.mode=? AND
        (i.current=1 OR (t.mode='live' AND json_extract(i.content,'$.kind')='news'
          AND json_extract(i.content,'$.publishedAt')>=?))
      AND EXISTS (SELECT 1 FROM data_refs r WHERE r.task=t.id AND r.owner=?)
      ORDER BY t.rowid,i.rowid`).all(this.mode, since, userId)
    const disabled = new Set(this.sources(userId).filter(s => s.state === 'unsupported').map(s => s.id))
    const items=rows.filter(r => !disabled.has(String(r.task))).map(r => JSON.parse(String(r.content)) as Evidence)
      .filter(e => e.body?.kind !== 'post' || Date.parse(e.publishedAt) >= this.now()-7*86400_000)
    if (raw) return items
    return [...new Map(items.map(e=>[e.url??[e.kind,e.symbols,e.title,e.text,e.publishedAt].join('|'),e])).values()]
      .filter(e => e.kind !== 'news' || e.mode !== 'live' ||
        (e.publishedAt >= since && (!['新浪财经快讯','东财快讯'].includes(e.source) || Boolean(industryHeadline(e.title)))))
  }

  applyCadence(id: string, minutes: number, reason: string): void {
    if (!Number.isFinite(minutes) || minutes <= 0 || !reason.trim()) return
    const row = this.db.prepare('SELECT * FROM data_tasks WHERE id=? AND mode=?').get(id, this.mode)
    if (!row) return
    const task = parseTask(row)
    const interval = bound(task.need.dataset, minutes)
    const due = task.status === 'ok' && task.success !== null ? task.success + interval * minute : task.due
    this.db.prepare('UPDATE data_tasks SET interval=?,due=?,rationale=? WHERE id=?')
      .run(interval, due, 'AI 建议 · ' + reason.trim().slice(0, 120), id)
  }

  // All concurrent callers await the same cycle. An add during a long run gets a second scan.
  async collectDue(): Promise<void> {
    if (this.running) { this.repeat = true; return this.running }
    this.running = (async () => {
      do {
        this.repeat = false
        const jobs = this.db.prepare(`SELECT id FROM data_tasks t WHERE mode=? AND due<=?
          AND EXISTS (SELECT 1 FROM data_refs r WHERE r.task=t.id) ORDER BY due,t.rowid`)
          .all(this.mode, this.now())
        const worker = async () => {
          for (let row = jobs.shift(); row; row = jobs.shift()) await this.execute(String(row.id))
        }
        await Promise.all([worker(),worker()])
      } while (this.repeat)
    })()
    try { await this.running } finally { this.running = undefined }
  }

  private async execute(id: string) {
    const now = this.now(), lease = randomUUID()
    const row = this.db.prepare(`UPDATE data_tasks SET lease=?,expires=? WHERE id=? AND due<=?
      AND (expires IS NULL OR expires<=?) AND EXISTS(SELECT 1 FROM data_refs WHERE task=?)
      RETURNING *`).get(lease, now + 60_000, id, now, now, id)
    if (!row) return
    const task = parseTask(row)
    const providers = this.candidates(task.need)
    let reason = providers.length ? '数据源暂不可用，稍后重试' : '该能力暂未配置'
    for (const provider of providers) {
      if (this.db.prepare('SELECT 1 FROM data_cooldowns WHERE provider=? AND untilAt>?').get(provider.name,this.now())) {
        reason = '上游限流，暂缓请求'
        continue
      }
      let rows: Material[]
      try {
        const signal = AbortSignal.timeout(task.need.variant === 'posts' ? 25_000 : 8_000)
        rows = await provider.fetch(task.need, this.now(), signal)
        signal.throwIfAborted()
        if (rows.some(r => !r.title || !Number.isFinite(Date.parse(r.publishedAt)))) throw Error('shape')
      } catch (e) {
        if (e instanceof TooManyRequests) {
          this.db.prepare(`INSERT INTO data_cooldowns VALUES (?,?) ON CONFLICT(provider)
            DO UPDATE SET untilAt=MAX(untilAt,excluded.untilAt)`).run(provider.name,this.now()+e.waitMs)
          reason = '上游限流，暂缓请求'
        } else reason = '上游未返回有效数据，稍后重试'
        continue
      }
      if (this.mode === 'live' && (task.need.dataset === 'filing' || task.need.dataset === 'policy')) {
        rows = await processDocuments(this.db, task, rows, this.now())
      }
      this.save(task, lease, provider, rows)
      return
    }
    const state = !providers.length ? 'unsupported' : task.success === null ? 'failed' : 'stale'
    const wait = providers.length ? Math.min(360, 15 * 2 ** Math.min(task.failures, 5)) : 60
    this.db.prepare(`UPDATE data_tasks SET lease=NULL,expires=NULL,due=?,status=?,error=?,failures=failures+1
      WHERE id=? AND lease=?`).run(this.now() + wait * minute, state, reason, id, lease)
  }

  private save(t: CollectionTask, lease: string, provider: DataProvider, rows: Material[]) {
    const now = this.now(), need = t.need
    const source = this.mode === 'demo' ? demoSource(need.dataset) : provider.name
    // CPCA reports a reference month, not a release timestamp. Preserve the first observed
    // date of each distinct table instead of counting another daily poll as a new release.
    const items: Evidence[] = rows.map(r => ({
      ...r, id: digest([t.id, r.url, r.title, r.text, ...(r.body ? [r.body.text] : []),
        need.dataset === 'industry' && this.mode === 'live' ? null : r.publishedAt]), kind: need.dataset,
      ...(need.scope==='topic'?{topic:need.subject}:{}),
      symbols: need.scope === 'security' ? [need.subject] : [], source, mode: this.mode, fetchedAt: iso(now),
    }))
    // Observe meaningful changes in content, never the changing retrieval timestamp.
    const fingerprint = digest(items.map(item => item.id).sort())
    const diff = this.db.prepare('SELECT fingerprint FROM data_tasks WHERE id=?').get(t.id)?.fingerprint !== fingerprint
    let { changed, mean, samples, interval, rationale } = t
    if (diff) {
      if (changed !== null && now > changed) {
        const delta = (now - changed) / minute
        mean = mean === null ? delta : mean * 0.7 + delta * 0.3
        if (++samples >= 3) {
          interval = bound(need.dataset, mean / 2)
          rationale = `最近 ${samples} 次内容变化加权平均相隔 ${Math.round(mean)} 分钟，按半个周期并结合来源上下限复查`
        }
      }
      changed = now
    }
    this.atomic(() => {
      const ok = this.db.prepare(`UPDATE data_tasks SET success=?,due=?,interval=?,rationale=?,
        status='ok',provider=?,fingerprint=?,changed=?,mean=?,samples=?,failures=0,error='',lease=NULL,expires=NULL
        WHERE id=? AND lease=? AND expires>?`).run(now, now + interval * minute, interval, rationale, source,
          fingerprint, changed, mean, samples, t.id, lease, now)
      if (!ok.changes) return
      this.db.prepare('UPDATE data_items SET current=0 WHERE task=?').run(t.id)
      const put = this.db.prepare(`INSERT INTO data_items(task,id,content,current) VALUES (?,?,?,1)
        ON CONFLICT(task,id) DO UPDATE SET current=1,content=json_set(excluded.content,
          '$.publishedAt',json_extract(data_items.content,'$.publishedAt'))`)
      for (const item of items) put.run(t.id,item.id,JSON.stringify(item))
    })
  }
}
