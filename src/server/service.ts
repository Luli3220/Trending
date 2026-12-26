import {Portfolio,suggestions} from './portfolio.ts'
import type {Harness} from '../research/harness.ts'
import type {Usage} from './usage.ts'
import { measure } from './usage.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { AppState, Report, ReportMeta, SourceMode } from '../contracts.ts'
import { askAnalyst, runResearch } from '../research/index.ts'
import { modelEnabled, modelLabel, ContextLimitError } from './model.ts'
import { searchEnabled,webSearch } from './search.ts'

import {AppError} from './error.ts'
import {Studio} from './studio.ts'
import type {Options} from '../research/harness.ts'
export {AppError}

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
  CREATE TABLE IF NOT EXISTS app_schedule (
    owner TEXT, mode TEXT, enabled INTEGER NOT NULL, time TEXT NOT NULL, PRIMARY KEY(owner,mode)
  );
  CREATE TABLE IF NOT EXISTS app_reports (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, mode TEXT NOT NULL, date TEXT NOT NULL,
    createdAt TEXT NOT NULL, headline TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(owner,mode,date)
  );
  CREATE TABLE IF NOT EXISTS daily_runs(
    id TEXT PRIMARY KEY,owner TEXT,mode TEXT,startedAt TEXT,finishedAt TEXT,status TEXT,detail TEXT
  );
  CREATE TABLE IF NOT EXISTS app_schedule_runs (
    owner TEXT, mode TEXT, date TEXT, status TEXT, PRIMARY KEY(owner,mode,date)
  );
`

/** 本地单用户服务，owner 由服务端指定。访问条件保留 owner 和数据模式。 */
export class Workspace {
  studio:Studio
  private db: DatabaseSync
  private owner: string
  private mode: SourceMode
  private scheduleKey: string
  private portfolio:Portfolio
  private lastFailure?:string
  private busy = false
  progress = ''
  private active?:Harness

  progressState(){
    const h=this.active
    return {busy:this.busy,message:this.progress,trace:h?{
      ...h.findings,researchLog:h.logs,warnings:h.warnings,
      evidence:h.rows.map(({body,...row})=>({...row,text:row.text.slice(0,600)}))
    }:undefined}
  }
  private clock: () => Date
  private research: typeof runResearch

  constructor(db: DatabaseSync, mode: SourceMode, options: {
    owner?: string; clock?: () => Date; research?: typeof runResearch; seed?: boolean; studio?:Options
  } = {}) {
    this.db = db
    this.mode = mode
    // 启用可能扣费的能力后，要求显式设置对应的自动日报，不继承离线定时。
    const useModel = mode === 'live' && modelEnabled()
    const useSearch = mode === 'live' && searchEnabled()
    this.scheduleKey = 'daily-v3:' + mode + (useModel ? ':model' : '') + (useSearch ? ':web' : '')
    this.owner = options.owner ?? 'local'
    this.clock = options.clock ?? (() => new Date())
    this.research = options.research ?? runResearch
    db.exec(schema)
    this.portfolio=new Portfolio(db,this.owner,mode,options.seed??mode==='demo')
    this.studio=new Studio({db,mode,owner:this.owner,now:()=>this.clock().toISOString(),
      holdings:()=>this.portfolio.list(),report:id=>this.report(id),options:options.studio??{}})
    const legacy=db.prepare('SELECT time,enabled FROM app_schedule WHERE owner=? AND mode=?')
      .get(this.owner,this.scheduleKey.slice('daily-v3:'.length))
    db.prepare('INSERT OR IGNORE INTO app_schedule VALUES (?,?,?,?)')
      .run(this.owner,this.scheduleKey,Number(mode==='demo'&&Boolean(legacy?.enabled??true)),String(legacy?.time??'08:00'))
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

  async changeHolding(symbol:unknown,adding:boolean,group:unknown='held',name?:unknown) {
    if(this.busy)throw new AppError(409,'日报生成中，请完成后再调整公司')
    try{
      if(adding)this.portfolio.save(symbol??'',group,name)
      else this.portfolio.remove(symbol)
    }catch(error){
      if(error instanceof Error&&/^[\u4e00-\u9fff]/.test(error.message))throw new AppError(400,error.message)
      throw error
    }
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
      apiVersion:5,modelLabel:this.mode==='live'?modelLabel():undefined,
      catalog:suggestions,holdings:this.portfolio.list(),schedule:this.schedule(),busy:this.busy,
      lastFailure:this.lastFailure,modelEnabled:this.mode==='live'&&modelEnabled(),searchEnabled:this.mode==='live'&&searchEnabled(), reports, mode:this.mode,
      latest:reports[0] ? this.report(reports[0].id) : null,
    }
  }

  private forDay(date: string) {
    return this.db.prepare('SELECT id FROM app_reports WHERE owner=? AND mode=? AND date=?')
      .get(this.owner,this.mode,date)
  }

  async ask(id:string,body:Record<string,unknown>){
    const report=this.report(id)
    if(this.mode!=='live'||!modelEnabled())throw new AppError(409,'当前没有启用分析模型')
    if(this.busy)throw new AppError(409,'请等待本轮研究结束')
    const {question,index,role}=body
    if(report.createdAt!==body.createdAt)throw new AppError(409,'本期内容已更新，请刷新后重试')
    if(body.web===true&&!(this.mode==='live'&&searchEnabled()))throw new AppError(409,'未开启联网补查')
    const selected=report.sections.find(s=>s.role===role)
    if(typeof question!=='string'||!question.trim()||question.length>3000||!selected||
       typeof index!=='number'||!Number.isInteger(index)||!report.insights?.[index])
      throw new AppError(400,'请确认分析师、问题与引用的段落')
    try{
      return await measure(async usage=>({answer:await askAnalyst(report,index,selected.role,question.trim(),undefined,body.web===true?webSearch:undefined),usage}))
    }catch{
      throw new AppError(502,'模型未返回可核对的答案，请检查原文或缩小问题范围。')
    }
  }

  startGeneration(){
    this.ready()
    void this.generate().catch(()=>{/* 留存上期，在状态接口报告失败 */})
  }

  private ready(){
    if (this.busy) throw new AppError(409,'这期日报还在生成，请稍后查看')
    if(this.mode==='live'&&!modelEnabled()&&this.research===runResearch)throw new AppError(409,'真实日报需要启用模型，现有报告与资料已保留。')
    if(this.mode==='live'&&!searchEnabled()&&this.research===runResearch)throw new AppError(409,'真实日报需要启用联网搜索。')
    const holdings=this.portfolio.list()
    if(!holdings.length)throw new AppError(400,'请先添加持有或关注的公司')
    return holdings
  }

  async generate(){
    const holdings=this.ready()
    this.busy=true
    this.lastFailure=undefined
    const now=this.clock()
    const {date}=cnTime(now)
    this.progress='准备研究资料'
    let receipt:Usage|undefined, trace:Harness|undefined, finished:Report|undefined
    try{
      const {result,usage}=await measure(async usage=>{
        receipt=usage
        const result=await this.research({date,asOf:now.toISOString(),holdings,evidence:[],mode:this.mode},{
          audit:h=>{trace=this.active=h},
          progress:message=>{this.progress=message},
          strategy:process.env.WC_STRATEGY==='round-robin'?'round-robin':'dynamic',
        })
        return {result,usage}
      })
      const id = String(this.forDay(date)?.id ?? randomUUID())
      const report: Report = {
        ...result, usage, id, date, mode:this.mode, createdAt:this.clock().toISOString(), holdings,
      }
      // 生成成功后单次提交，失败不会清空已有的日报。
      this.db.prepare(`INSERT INTO app_reports(id,owner,mode,date,createdAt,headline,body)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,mode,date) DO UPDATE SET
          id=excluded.id, createdAt=excluded.createdAt, headline=excluded.headline, body=excluded.body`)
        .run(id,this.owner,this.mode,date,report.createdAt,report.headline,JSON.stringify(report))
      finished=report
      return report
    } catch(error) {
      const reason=error instanceof Error&&/^(主编未返回通过核验的结果|所有专家均未通过复核|没有可供核验的材料|输入超出模型上下文|输出达到模型容量)/.test(error.message)?error.message:'本次日报生成失败'
      this.lastFailure=reason+'。已保留历史日报，请检查模型和搜索设置后重试。'
      if(error instanceof ContextLimitError)throw new AppError(422,error.message+'，本期未覆盖旧日报。')
      if(error instanceof Error && /^(主编未返回通过核验的结果|所有专家均未通过复核|没有可供核验的材料)/.test(error.message))
        throw new AppError(502,error.message+'。旧日报已保留。')
      throw error
    } finally {
      this.active=undefined
      this.progress=''
      this.busy = false
      // 保留失败成本与同日重跑前的调度依据。记录中不含服务商原始响应和隐式推理。
      try{
        const detail={usage:receipt,tools:trace?.logs??finished?.researchLog,warnings:trace?.warnings??finished?.warnings,
          originals:finished?.originals,sections:finished?.sections,messages:finished?.messages,...trace?.findings,
          error:finished?undefined:this.lastFailure,holdings,reportId:finished?.id,headline:finished?.headline,
          brief:finished?.brief,insights:finished?.insights,sources:(trace?.rows??finished?.evidence)?.map(({id,title,url,publishedAt})=>({id,title,url,publishedAt}))}
        this.db.prepare('INSERT INTO daily_runs VALUES(?,?,?,?,?,?,?)').run(randomUUID(),this.owner,this.mode,
          now.toISOString(),this.clock().toISOString(),finished?'done':'failed',JSON.stringify(detail))
      }catch{console.warn('未能保存本次运行记录')}
    }
  }

  async initialize() {
    if (this.mode === 'demo' && this.portfolio.list().length
        && !this.db.prepare('SELECT 1 FROM app_reports WHERE owner=? AND mode=?').get(this.owner,this.mode)) {
      await this.generate()
    }
  }

  // 按北京时间补做今天到期、尚未生成的一期。不为往日编造或回填材料。
  async tick() {
    if (this.busy || !this.portfolio.list().length) return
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
