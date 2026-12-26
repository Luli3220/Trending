import {randomUUID} from 'node:crypto'
import type {DatabaseSync} from 'node:sqlite'
import type {Report,Security,SourceMode,Evidence} from '../contracts.ts'
import {audiences,contextOf,mentioned,hasQuestion,type Anchor,type Audience,type Topic,type TopicMeta} from '../studio.ts'
import {EditorialError} from '../research/editor-check.ts'
import {conduct,type Room} from '../research/studio.ts'
import type {Options} from '../research/harness.ts'
import {modelEnabled,CapacityError} from './model.ts'
import {measure} from './usage.ts'
import {AppError} from './error.ts'

type Config={db:DatabaseSync;mode:SourceMode;owner:string;now:()=>string;holdings:()=>Security[];report:(id:string)=>Report;options:Options}
function view({sources,background,mode,...t}:Room):Topic{return t}

export class Studio {
  private config:Config
  private running=new Map<string,AbortController>()
  constructor(config:Config) {
    this.config=config
    const {db,mode,owner}=config
    db.exec('CREATE TABLE IF NOT EXISTS studio_topics(id TEXT PRIMARY KEY,owner TEXT,mode TEXT,updated TEXT,serial INTEGER,meta TEXT,body TEXT)')
    db.exec('CREATE TABLE IF NOT EXISTS studio_sources(topic TEXT, id TEXT, partial INTEGER, body TEXT, PRIMARY KEY(topic,id))')
    const interrupted=db.prepare("SELECT body FROM studio_topics WHERE owner=? AND mode=? AND json_extract(meta,'$.status')='working'").all(owner,mode)
    for(const row of interrupted)this.pause(JSON.parse(String(row.body)),'上次服务中断，已保存完成的成果。可继续研究。')
  }
  private save(room:Room){
    const {db,owner,mode,now}=this.config
    room.updatedAt=now()
    room.serial++
    const {id,title,updatedAt,status,authors,revisions}=room
    const meta:TopicMeta={id,title,updatedAt,status,authors,revisions}
    // 原文只写入一次，搜索摘要读到全文时允许升级。编号和正文在同一事务内发布。
    db.exec('BEGIN IMMEDIATE')
    try{
      const known=new Map(db.prepare('SELECT id,partial FROM studio_sources WHERE topic=?').all(id).map(r=>[r.id,r.partial]))
      const put=db.prepare('INSERT OR REPLACE INTO studio_sources VALUES(?,?,?,?)')
      for(const e of room.sources){
        if(!known.has(e.id)||(known.get(e.id)&&!e.excerptOnly))put.run(id,e.id,Number(!!e.excerptOnly),JSON.stringify(e))
      }
      db.prepare('INSERT OR REPLACE INTO studio_topics VALUES(?,?,?,?,?,?,?)')
        .run(id,owner,mode,updatedAt,room.serial,JSON.stringify(meta),JSON.stringify({...room,sources:[]}))
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  private load(id:string,full=false):Room{
    const {db,owner,mode}=this.config
    const row=db.prepare('SELECT body FROM studio_topics WHERE owner=? AND mode=? AND id=?').get(owner,mode,id)
    if(!row)throw new AppError(404,'没有找到这个专题')
    const room:Room=JSON.parse(String(row.body))
    if(full&&!room.sources.length)room.sources=db.prepare('SELECT body FROM studio_sources WHERE topic=? ORDER BY rowid').all(id)
      .map(r=>JSON.parse(String(r.body)) as Evidence)
    return room
  }
  get(id:string,since?:number){
    const {db,owner,mode}=this.config
    if(since&&db.prepare('SELECT 1 FROM studio_topics WHERE owner=? AND mode=? AND id=? AND serial=?').get(owner,mode,id,since))
      return {unchanged:true}
    return view(this.load(id))
  }
  source(id:string,sourceId:string){
    const {db,owner,mode}=this.config
    const source=db.prepare('SELECT s.body FROM studio_sources s JOIN studio_topics t ON s.topic=t.id WHERE t.owner=? AND t.mode=? AND t.id=? AND s.id=?')
      .get(owner,mode,id,sourceId)
    if(source)return JSON.parse(String(source.body)) as Evidence
    const embedded=this.load(id).sources.find(e=>e.id===sourceId)
    if(!embedded)throw new AppError(404,'没有找到这份资料')
    return embedded
  }
  list():TopicMeta[]{
    const {db,owner,mode}=this.config
    return db.prepare('SELECT meta FROM studio_topics WHERE owner=? AND mode=? ORDER BY updated DESC,rowid DESC').all(owner,mode)
      .map(row=>JSON.parse(String(row.meta)))
  }
  private pause(room:Room,message:string){
    this.running.get(room.id)?.abort()
    this.running.delete(room.id)
    room.status='paused'
    room.progress=''
    room.entries.push({author:'system',text:message,at:this.config.now(),tools:room.pendingTools})
    room.pendingTools=[]
    this.save(room)
    return view(room)
  }
  stop(id:string){
    const room=this.load(id)
    return room.status==='working'?this.pause(room,'已停止本轮研究，已有成果和资料已保留。'):view(room)
  }
  private create(text:string,anchor?:Anchor):Room{
    const {now,mode,report}=this.config
    const room:Room={id:randomUUID(),mode,serial:0,title:text.slice(0,55),holdings:[],updatedAt:now(),authors:[],status:'ready',progress:'',
      revisions:0,audience:'team',study:{goal:text,changes:[],constraints:[],open:[]},entries:[],artifacts:[],materials:{},sources:[]}
    if(anchor){
      if(typeof anchor.reportId!=='string')throw new AppError(400,'无效的日报引用')
      const r=report(anchor.reportId)
      const origin=contextOf(r,anchor)
      if(!origin)throw new AppError(409,'原日报或段落已变更，请重新选择。')
      room.origin=origin
      const entries=[...(r.insights??[]).map(p=>({author:'editor',text:[p.title,p.fact,p.reading,p.caveat].join(' '),evidenceIds:p.evidenceIds})),
        ...r.sections.map(s=>({author:s.role,text:s.full,evidenceIds:s.evidenceIds})),
        ...r.messages.filter(m=>m.stage==='discussion').map(m=>({author:m.role,text:[m.summary,m.request,m.full].filter(Boolean).join(' '),evidenceIds:m.evidenceIds}))]
      room.background={portfolio:r.holdings,entries:entries.slice(-36).map(e=>({...e,text:e.text.slice(0,900)}))}
      const cited=new Set([...origin.evidenceIds,...entries.flatMap(e=>e.evidenceIds)])
      room.sources=r.evidence.filter(e=>cited.has(e.id))
      for(const e of room.sources)room.materials[e.id]=e.title
    }
    return room
  }
  send(body:Record<string,unknown>,id?:string){
    const {mode,now,options,holdings}=this.config
    if(mode==='live'&&!modelEnabled()&&!options.complete&&!options.chat)throw new AppError(409,'请先启用研究模型')
    const text=typeof body.text==='string'?body.text.trim():''
    if(!hasQuestion(text)||text.length>8000)throw new AppError(400,'请输入具体的研究问题，最多 8000 字。')
    const room=id?this.load(id,true):this.create(text,body.anchor as Anchor)
    const at=now()
    const calls=mentioned(text)
    const audience=calls.length===1?calls[0]:calls.length?'team':(body.audience??room.audience) as Audience
    if(!audiences.includes(audience))throw new AppError(400,'请选择团队或专家')
    const review=room.artifacts.find(a=>a.id===body.review)
    if(body.review&&!review)throw new AppError(400,'没有找到要复核的版本')
    if(review&&review.author===audience&&/复核|核对|验证|审查/.test(text))
      throw new AppError(400,'请邀请其他成员复核，或直接给原作者新的条件来修订。')
    let attachment:string|undefined
    if(body.file){
      const {name,content}=body.file as Record<string,unknown>
      if(typeof name!=='string'||!name.trim()||typeof content!=='string'||!content.trim()||content.length>80000)
        throw new AppError(400,'附件需包含 1 至 80000 字的正文')
      attachment=randomUUID()
      room.sources.push({id:attachment,source:'用户附件',supplied:true,mode,kind:'news',symbols:[],title:name.slice(0,140),text:content,publishedAt:at,fetchedAt:at})
      room.materials[attachment]=name.slice(0,140)
    }
    if(room.status==='working'){
      this.running.get(room.id)?.abort()
      room.entries.push({author:'system',text:'收到新的条件，已暂停原安排并保留已完成的工作。',at,tools:room.pendingTools})
    }
    room.pendingTools=[]
    room.holdings=holdings()
    room.entries.push({author:'user',text,audience,at,review:review?.id,attachment})
    room.audience=audience
    room.status='working'
    room.progress='正在阅读问题与已有资料'
    const controller=new AbortController()
    this.running.set(room.id,controller)
    this.save(room)
    const {signal}=controller
    void measure(async usage=>{
      room.usage=usage
      try{
        await conduct(room,{...options,signal},now,()=>this.save(room))
        if(!signal.aborted)room.status='ready'
      }catch(error){
        if(!signal.aborted){
          room.status='error'
          room.entries.push({author:'system',at:now(),text:error instanceof EditorialError||error instanceof CapacityError?error.message:'这轮未能交付完整成果。请检查模型连接，或补充更具体的材料后继续。已有版本已保留。',tools:room.pendingTools})
          room.pendingTools=[]
        }
      }finally{
        if(!signal.aborted){
          this.running.delete(room.id)
          room.progress=''
          this.save(room)
        }
      }
    }).catch(()=>console.warn('未能保存专题进度'))
    return view(room)
  }
}
