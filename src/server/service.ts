import {addComparisons} from '../research/comparisons.ts'
import { measure } from './usage.ts'
import { SearchDesk } from '../search/index.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { AppState, Report, ReportMeta, SourceMode } from '../contracts.ts'
import { DataService } from '../data/index.ts'
import { askAnalyst, runResearch } from '../research/index.ts'
import { marketContext } from '../data/live.ts'
import { modelEnabled, ContextLimitError } from './model.ts'
import { searchEnabled,webSearch } from './search.ts'
import { planIntervals } from './plan.ts'

export class AppError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export function cnTime(now: Date) {
  const iso = new Date(now.getTime()+8*3600_000).toISOString()
  return { date:iso.slice(0,10), time:iso.slice(11,16) }
}
type Schedule = AppState['schedule']
const schema = `
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS app_users (id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS app_cadence(id TEXT PRIMARY KEY,estimated INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS app_schedule (
    owner TEXT, mode TEXT, enabled INTEGER NOT NULL, time TEXT NOT NULL, PRIMARY KEY(owner,mode)
  );
  CREATE TABLE IF NOT EXISTS app_reports (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, mode TEXT NOT NULL, date TEXT NOT NULL,
    createdAt TEXT NOT NULL, headline TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(owner,mode,date)
  );
  CREATE TABLE IF NOT EXISTS app_schedule_runs (
    owner TEXT, mode TEXT, date TEXT, status TEXT, PRIMARY KEY(owner,mode,date)
  );
`

/** 本地单用户服务，owner 由服务端指定。访问条件保留 owner 和数据模式。 */
export class Workspace {
  private db: DatabaseSync
  private owner: string
  private mode: SourceMode
  private scheduleKey: string
  private data: DataService
  private desk: SearchDesk
  private busy = false
  progress = ''
  private clock: () => Date
  private research: typeof runResearch

  constructor(db: DatabaseSync, mode: SourceMode, options: {
    owner?: string; clock?: () => Date; research?: typeof runResearch; seed?: boolean
  } = {}) {
    this.db = db
    this.mode = mode
    // 启用可能扣费的能力后，要求显式设置对应的自动日报，不继承离线定时。
    const useModel = modelEnabled()
    const useSearch = mode === 'live' && searchEnabled()
    this.scheduleKey = mode + (useModel ? ':model' : '') + (useSearch ? ':web' : '')
    this.owner = options.owner ?? 'local'
    this.clock = options.clock ?? (() => new Date())
    this.research = options.research ?? runResearch
    db.exec(schema)
    this.data = new DataService(db, mode, { now: () => this.clock().getTime() })
    this.desk=new SearchDesk(db,mode,this.owner,this.data,this.clock)
    const created = db.prepare('INSERT OR IGNORE INTO app_users VALUES (?)').run(this.owner)
    if (created.changes && (options.seed ?? mode === 'demo')) {
      for (const symbol of ['002594.SZ','02015.HK','09866.HK']) this.data.add(this.owner, symbol)
    }
    db.prepare("INSERT OR IGNORE INTO app_schedule VALUES (?,?,?,'19:00')")
      .run(this.owner, this.scheduleKey, Number(mode === 'demo' && !useModel))
  }

  private schedule(): Schedule {
    const rule = this.db.prepare('SELECT enabled,time FROM app_schedule WHERE owner=? AND mode=?')
      .get(this.owner, this.scheduleKey)!
    return { enabled: Boolean(rule.enabled), time: String(rule.time) }
  }

  setSchedule(enabled: unknown, time: unknown) {
    if (typeof enabled !== 'boolean' || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new AppError(400, '请使用 24 小时制，填写有效的北京时间')
    }
    this.db.prepare('UPDATE app_schedule SET enabled=?,time=? WHERE owner=? AND mode=?')
      .run(Number(enabled),time,this.owner,this.scheduleKey)
  }

  async changeHolding(symbol: unknown, adding: boolean) {
    if (this.busy) throw new AppError(409, '这期日报还在生成，完成后再调整持仓')
    if (typeof symbol !== 'string' || !this.data.catalog().some(s => s.symbol === symbol)) {
      throw new AppError(400, '请选择证券目录中的股票')
    }
    if (adding) {
      this.data.add(this.owner, symbol)
      // live 不阻塞界面，采集与研究共用同一轮异步请求。
      const run=this.desk.run('添加持仓',this.data.catalog().find(s=>s.symbol===symbol)!.issuerId)
      if (this.mode === 'demo') await run
      else void run.catch(() => console.warn('部分来源尚未更新'))
    } else this.data.remove(this.owner, symbol)
  }

  searchRun(id:string) {
    const run=this.desk.open(id)
    if(!run) throw new AppError(404,'没有这轮检索记录')
    return run
  }

  async search(symbol:unknown,rebuild:unknown) {
    if(this.busy) throw new AppError(409,'研究中，请稍后重试')
    const stock=this.data.holdings(this.owner).find(h=>h.symbol===symbol)
    if(!stock || typeof rebuild!=='boolean') throw new AppError(400,'请选择已添加的持仓')
    this.busy=true
    try {
      const {runs}=await this.desk.run('手动检索',stock.issuerId,rebuild)
      return this.searchRun(runs[0].id)
    } finally { this.busy=false }
  }

  report(id: string): Report {
    const row = this.db.prepare('SELECT body FROM app_reports WHERE owner=? AND mode=? AND id=?')
      .get(this.owner, this.mode, id)
    if (!row) throw new AppError(404, '未找到这份日报')
    return JSON.parse(String(row.body)) as Report
  }

  state(): AppState {
    const reports = this.db.prepare('SELECT id,date,createdAt,headline,mode FROM app_reports WHERE owner=? AND mode=? ORDER BY date DESC')
      .all(this.owner,this.mode) as unknown as ReportMeta[]
    return {
      searches:this.desk.history(), catalog:this.data.catalog(), holdings:this.data.holdings(this.owner),
      sources:this.data.sources(this.owner), schedule:this.schedule(), busy:this.busy,
      modelEnabled:modelEnabled(),searchEnabled:this.mode==='live'&&searchEnabled(), reports, mode:this.mode,
      latest:reports[0] ? this.report(reports[0].id) : null,
    }
  }

  private collect() {
    return this.desk.collect(this.data.holdings(this.owner))
  }

  private forDay(date: string) {
    return this.db.prepare('SELECT id FROM app_reports WHERE owner=? AND mode=? AND date=?')
      .get(this.owner,this.mode,date)
  }

  async ask(id:string,body:Record<string,unknown>){
    const report=this.report(id)
    if(!modelEnabled())throw new AppError(409,'当前没有启用分析模型')
    if(this.busy)throw new AppError(409,'请等待本轮研究结束')
    const {question,index,role}=body
    if(report.createdAt!==body.createdAt)throw new AppError(409,'本期内容已更新，请刷新后重试')
    if(body.web===true&&!(this.mode==='live'&&searchEnabled()))throw new AppError(409,'未开启联网补查')
    const selected=report.sections.find(s=>s.role===role)
    if(typeof question!=='string'||!question.trim()||!selected||
       typeof index!=='number'||!Number.isInteger(index)||!report.insights?.[index])
      throw new AppError(400,'请确认分析师、问题与引用的段落')
    try{
      return await measure(async usage=>({answer:await askAnalyst(report,index,selected.role,question.trim(),undefined,body.web===true?webSearch:undefined),usage}))
    }catch{
      throw new AppError(502,'模型未返回可核对的答案，请检查原文或缩小问题范围。')
    }
  }

  async generate() {
    if (this.busy) throw new AppError(409,'这期日报还在生成，请稍后查看')
    if(this.mode==='live'&&!modelEnabled()&&this.research===runResearch)throw new AppError(409,'真实日报需要启用模型，现有报告与资料已保留。')
    const holdings = this.data.holdings(this.owner)
    if (!holdings.length) throw new AppError(400,'请先添加一只持仓')
    this.busy = true
    const { date } = cnTime(this.clock())
    this.progress='正在获取持仓对应的公告、政策和市场资料'
    try {
      const {runs,evidence}=await this.desk.run('生成日报')
      if(this.mode==='live'){
        this.progress='正在回查历史公告和同日行情'
        await addComparisons(evidence)
        const comparisons=await marketContext(holdings,this.clock().getTime()).catch(()=>[])
        evidence.push(...comparisons)
      }
      const sources = this.data.sources(this.owner)
      if (!evidence.length) throw new AppError(503,'当前没有可用材料，请查看数据源状态后重试')
      const {result,usage}=await measure(async usage=>{
        await planIntervals(this.db,sources,(id,min,reason) => this.data.applyCadence(id,min,reason))
        const prev=this.db.prepare('SELECT id FROM app_reports WHERE owner=? AND mode=? AND date<? ORDER BY date DESC LIMIT 1')
          .get(this.owner,this.mode,date)
        const last=prev?this.report(String(prev.id)):null
        const snapshots=runs.map(r=>this.searchRun(r.id))
        const previous=last && last.holdings.length===holdings.length &&
          holdings.every(h=>last.holdings.some(other=>other.symbol===h.symbol)) ?
          {date:last.date, headline:last.headline, brief:last.brief,watch:last.watch}:undefined
        const dossiers=snapshots.map(s=>s.dossier)
        const changes=snapshots.map(s=>({issuer:s.name,count:s.count,freshTitles:s.audit.events.filter(e=>e.fresh).map(e=>e.lead.title)}))
        const result=await this.research({date,holdings,evidence,mode:this.mode,previous,dossiers,changes},{progress:message=>{this.progress=message}})
        return {result,usage}
      })

      const indexes = evidence.filter(e=>e.mode==='live' && !e.body && ['filing','policy'].includes(e.kind))
      if (indexes.length) result.warnings.push(indexes.length+' 份公告或政策未取得可用正文，只保留索引和原文链接。')
      const posts = evidence.filter(e=>e.body?.kind==='post')
      if (posts.length) result.warnings.push('本期读取 '+posts.length+' 条公开主题帖，最多回看 7 天。仅代表所选样本，未读取回帖。')
      const missing = sources.filter(s => s.state !== 'ok' && s.state !== 'unsupported').length
      if (missing) result.warnings.push('有 ' + missing + ' 项采集尚未取得最新数据，结论仅覆盖已收到的材料。')
      if (sources.some(s => s.state === 'unsupported')) {
        result.warnings.push('未连接 AKTools，本期缺少人气榜和乘联会零售月表。')
      }
      const id = String(this.forDay(date)?.id ?? randomUUID())
      const report: Report = {
        ...result, usage, searches:runs, id, date, mode:this.mode, createdAt:this.clock().toISOString(), holdings,
      }
      // 生成成功后单次提交，失败不会清空已有的日报。
      this.db.prepare(`INSERT INTO app_reports(id,owner,mode,date,createdAt,headline,body)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,mode,date) DO UPDATE SET
          id=excluded.id, createdAt=excluded.createdAt, headline=excluded.headline, body=excluded.body`)
        .run(id,this.owner,this.mode,date,report.createdAt,report.headline,JSON.stringify(report))
      return report
    } catch(error) {
      if(error instanceof ContextLimitError)throw new AppError(422,error.message+'，本期未覆盖旧日报。')
      if(error instanceof Error && /^(主编未返回通过核验的结果|所有专家均未通过复核|没有可供核验的材料)/.test(error.message))
        throw new AppError(502,error.message+'。旧日报已保留。')
      throw error
    } finally {
      this.progress=''
      this.busy = false
    }
  }

  async initialize() {
    if (this.mode === 'demo' && !modelEnabled() && this.data.holdings(this.owner).length
        && !this.db.prepare('SELECT 1 FROM app_reports WHERE owner=? AND mode=?').get(this.owner,this.mode)) {
      await this.generate()
    }
  }

  // 按北京时间补做今天到期、尚未生成的一期。不为往日编造或回填材料。
  async tick() {
    if (this.busy || !this.data.holdings(this.owner).length) return
    await this.collect()
    const {date,time} = cnTime(this.clock())
    const rule = this.schedule()
    if (this.busy || !rule.enabled || time < rule.time || this.forDay(date)) return
    const claim = this.db.prepare("INSERT OR IGNORE INTO app_schedule_runs VALUES (?,?,?,'started')")
      .run(this.owner, this.mode, date)
    if (!claim.changes) return
    let status = 'failed'
    try {
      await this.generate()
      status = 'done'
    } finally {
      this.db.prepare('UPDATE app_schedule_runs SET status=? WHERE owner=? AND mode=? AND date=?')
        .run(status, this.owner, this.mode, date)
    }
  }
}
