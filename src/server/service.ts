import { discussInRoom,post } from '../research/chat.ts'
import { roles,trim,unique } from '../research/evidence.ts'
import {completeJSON} from './model.ts'
import {webSearch} from './search.ts'
import type {ChatRecord,ChatSummary} from '../contracts.ts'
import { measure } from './usage.ts'
import { SearchDesk } from '../search/index.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { AppState, Report, ReportMeta, SourceMode } from '../contracts.ts'
import { DataService } from '../data/index.ts'
import { askAnalyst, runResearch } from '../research/index.ts'
import { checkReport } from '../research/check.ts'
import { modelEnabled } from './model.ts'
import { searchEnabled } from './search.ts'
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
  CREATE TABLE IF NOT EXISTS app_chats (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, mode TEXT NOT NULL, updated TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS app_chat_history ON app_chats(owner,mode,updated);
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
  private activeChats=new Map<string,Promise<void>>()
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
      modelEnabled:modelEnabled(),webEnabled:this.mode==="live"&&searchEnabled(), reports, mode:this.mode,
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

  chats():ChatSummary[]{
    return this.db.prepare(`SELECT id,updated,json_extract(body,'$.title') title,json_extract(body,'$.status') status,
      json_extract(body,'$.round') round FROM app_chats WHERE owner=? AND mode=? ORDER BY updated DESC`)
      .all(this.owner,this.mode) as unknown as ChatSummary[]
  }

  chat(id:string):ChatRecord{
    const row=this.db.prepare('SELECT body FROM app_chats WHERE owner=? AND mode=? AND id=?')
      .get(this.owner,this.mode,id)
    if(!row)throw new AppError(404,'群聊不存在')
    return JSON.parse(String(row.body))
  }

  private saveChat(room:ChatRecord){
    room.updated=this.clock().toISOString()
    this.db.prepare(`INSERT INTO app_chats VALUES(?,?,?,?,?) ON CONFLICT(id)
      DO UPDATE SET body=excluded.body,updated=excluded.updated WHERE app_chats.owner=excluded.owner AND app_chats.mode=excluded.mode`)
      .run(room.id,this.owner,this.mode,room.updated,JSON.stringify(room))
  }

  stopChat(id:string){
    const room=this.chat(id)
    if(room.status==='active'){
      room.status='stopped'
      delete room.progress
      post(room,'system','本轮已停止，已发出的请求仍可能产生用量。')
      this.saveChat(room)
    }
    return room
  }

  sendChat(id:string|undefined,body:Record<string,unknown>){
    const {question,participants,scope,web,reportId,index}=body
    if(typeof question!=='string'||!question.trim()||question.length>600)
      throw new AppError(400,'请输入 1 至 600 字的讨论问题')
    if(!Array.isArray(participants)||participants.length<2||participants.length>4||
      unique(participants).length!==participants.length||participants.some(r=>!roles.includes(r)))
      throw new AppError(400,'请选择至少两位不同的分析师')
    if(scope!=='all'&&scope!=='filings'&&scope!=='official')throw new AppError(400,'请选择资料范围')
    if(web===true&&(scope!=='all'||this.mode!=='live'||!searchEnabled()))
      throw new AppError(400,'当前来源范围不允许联网补查')
    const clean=question.trim()
    const restricted=/只(?:能|允许)?(?:看|用|接受|依据|参考)|仅(?:限|看|用|接受|依据|参考)/.test(clean)
    const effective=restricted&&/公司公告|企业公告|公司披露/.test(clean)?'filings':
      restricted&&/官方|正式原文/.test(clean)&&scope==='all'?'official':scope
    let room:ChatRecord
    if(id){
      room=this.chat(id)
      if(body.round!==room.round)throw new AppError(409,'群聊已经更新，请刷新后再发言')
      if(room.status==='active')post(room,'system','收到新条件，上一轮尚未返回的答复不再采纳。')
      if(room.scope!==effective)post(room,'system','资料范围已改变。旧版发言保留，超出范围的依据不再进入本轮。')
    }else{
      const report=typeof reportId==='string'?this.report(reportId):undefined
      if(report&&report.createdAt!==body.createdAt)throw new AppError(409,'日报已更新，请重新选择讨论内容')
      const point=typeof index==='number'?report?.insights?.[index]:undefined
      if(index!=null&&!point)throw new AppError(400,'解读段落不存在')
      room={id:randomUUID(),title:trim(point?.title??clean,36),mode:this.mode,
        status:'active',round:0,updated:'',posts:[],participants:[],scope:'all',web:false,
        source:report?{date:report.date,headline:report.headline,point:point?.title,ids:point?.evidenceIds??[]}:undefined,
        holdings:report?.holdings??this.data.holdings(this.owner),
        evidence:report?.evidence??this.data.evidence(this.owner)}
    }
    room.round++
    delete room.usage
    room.scope=effective
    room.web=web===true&&effective==='all'
    room.participants=participants
    room.status='active'
    room.progress=this.activeChats.has(room.id)?'等待上一轮请求结束，随后按新条件复核':'正在准备本轮资料'
    post(room,'user',clean,[],effective==='filings'?'仅公司公告':effective==='official'?'公告与政策原文':'全部资料')
    this.saveChat(room)
    const active=()=>{
      const current=this.chat(room.id)
      return current.round===room.round && current.status==='active'
    }
    const publish=()=>{if(active())this.saveChat(room)}
    const run=async()=>{
      if(!active())return
      try{
        await measure(async usage=>{
          room.usage=usage
          await discussInRoom(room,{complete:modelEnabled()?completeJSON:null,search:room.web?webSearch:undefined,active,publish})
        })
        room.status='done'
      }catch{
        room.status='error'
        post(room,'system','本轮未完成。已保留收到的发言，可补充问题重试。')
      }
      delete room.progress
      publish()
    }
    // Never race two model requests from the same room. Superseded rounds cannot commit.
    const job=(this.activeChats.get(room.id)??Promise.resolve()).then(run)
    this.activeChats.set(room.id,job)
    const release=()=>{if(this.activeChats.get(room.id)===job)this.activeChats.delete(room.id)}
    void job.then(release,release)
    return {id:room.id,round:room.round}
  }

  async ask(id:string,body:Record<string,unknown>){
    const report=this.report(id)
    if(!modelEnabled())throw new AppError(409,'当前没有启用分析模型')
    if(this.busy)throw new AppError(409,'请等待本轮研究结束')
    const {question,index,role}=body
    if(report.createdAt!==body.createdAt)throw new AppError(409,'本期内容已更新，请刷新后重试')
    const selected=report.sections.find(s=>s.role===role)
    if(typeof question!=='string'||!question.trim()||question.length>300||!selected||
       typeof index!=='number'||!Number.isInteger(index)||!report.insights?.[index])
      throw new AppError(400,'请确认分析师、问题与引用的段落')
    try{
      return await measure(async usage=>({answer:await askAnalyst(report,index,selected.role,question.trim()),usage}))
    }catch{
      throw new AppError(502,'模型未返回可核对的答案，请检查原文或缩小问题范围。')
    }
  }

  async generate() {
    if (this.busy) throw new AppError(409,'这期日报还在生成，请稍后查看')
    const holdings = this.data.holdings(this.owner)
    if (!holdings.length) throw new AppError(400,'请先添加一只持仓')
    this.busy = true
    const { date } = cnTime(this.clock())
    try {
      const {runs,evidence}=await this.desk.run('生成日报')
      const sources = this.data.sources(this.owner)
      if (!evidence.length) throw new AppError(503,'当前没有可用材料，请查看数据源状态后重试')
      const {result,usage}=await measure(async usage=>{
        await planIntervals(this.db,sources,(id,min,reason) => this.data.applyCadence(id,min,reason))
        const prev=this.db.prepare('SELECT id FROM app_reports WHERE owner=? AND mode=? AND date<? ORDER BY date DESC LIMIT 1')
          .get(this.owner,this.mode,date)
        const last=prev?this.report(String(prev.id)):null
        const previous=last && last.holdings.length===holdings.length &&
          holdings.every(h=>last.holdings.some(other=>other.symbol===h.symbol)) ?
          {date:last.date, headline:last.headline, watch:last.watch}:undefined
        const result=await this.research({date,holdings,evidence,mode:this.mode,previous})
        return {result,usage}
      })
      if (this.mode==='live') checkReport(result,date,holdings)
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
    } finally {
      this.busy = false
    }
  }

  async initialize() {
    for(const room of this.chats())if(room.status==='active'&&!this.activeChats.has(room.id))this.stopChat(room.id)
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
