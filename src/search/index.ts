import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { Evidence, Security, SourceMode } from '../contracts.ts'
import { Profiles, type Profile } from './profile.ts'
import { screen, type Audit } from './audit.ts'
import type { DataService } from '../data/index.ts'

export interface SearchMeta {
  id:string; issuer:string; name:string; createdAt:string; count:number; fresh:number
}
export interface SearchRun extends SearchMeta,Profile {
  audit:Audit
  reason:'添加持仓'|'手动检索'|'生成日报'
  mode:SourceMode
  sources:{name:string;scope:string;state:string;lastSuccessAt:string|null}[]
}

// 档案只保存公开信息，运行记录和新增标记单独按用户隔离。
export class SearchDesk {
  private db:DatabaseSync
  private mode:SourceMode
  private owner:string
  private profiles:Profiles
  private data:DataService
  private clock:()=>Date
  constructor(db:DatabaseSync,mode:SourceMode,owner:string,data:DataService,clock:()=>Date){
    this.db=db
    this.mode=mode
    this.owner=owner
    this.data=data
    this.clock=clock
    this.profiles=new Profiles(db,mode)
    db.exec('CREATE TABLE IF NOT EXISTS search_runs(id TEXT PRIMARY KEY, owner TEXT, mode TEXT, issuer TEXT, meta TEXT, body TEXT);'+
      'CREATE INDEX IF NOT EXISTS runs_owner ON search_runs(owner,mode,issuer)')
  }

  history():SearchMeta[] {
    return this.db.prepare('SELECT meta FROM search_runs WHERE owner=? AND mode=? ORDER BY rowid DESC')
      .all(this.owner,this.mode).map(r=>JSON.parse(String(r.meta)))
  }
  open(id:string):SearchRun|undefined {
    const row=this.db.prepare('SELECT body FROM search_runs WHERE owner=? AND mode=? AND id=?')
      .get(this.owner,this.mode,id)
    return row && JSON.parse(String(row.body))
  }
  async collect(holdings:Security[],rebuild?:string,refresh?:string){
    const ids=[...new Set(holdings.map(h=>h.issuerId))]
    const profiles=await Promise.all(ids.map(id=>this.profiles.get(id,this.clock().getTime(),rebuild===id)))
    // 采集期间可能已经撤订，不可因建档完成而恢复旧持仓。
    const current=this.data.holdings(this.owner)
    for(const h of current){
      const profile=profiles.find(p=>p.dossier.issuerId===h.issuerId)
      if(profile) this.data.add(this.owner,h.symbol,profile.dossier.topic)
      if(this.mode==='live' && refresh===h.issuerId) this.data.refresh(this.owner,h.symbol)
    }
    await this.data.collectDue()
    return profiles
  }

  async run(reason:SearchRun['reason'],target?:string,rebuild=false) {
    const profiles=await this.collect(this.data.holdings(this.owner),rebuild?target:undefined,reason==='手动检索'?target:undefined)
    const holdings=this.data.holdings(this.owner)
    const rows=this.data.evidence(this.owner,true)
    const sources=this.data.sources(this.owner)
    const evidence=new Map<string,Evidence>()
    const runs:SearchMeta[]=[]
    for(const profile of profiles){
      const d=profile.dossier,issuer=d.issuerId
      if((target && issuer!==target)||!holdings.some(h=>h.issuerId===issuer))continue
      const prev=this.db.prepare('SELECT body FROM search_runs WHERE owner=? AND mode=? AND issuer=? AND json_extract(meta,\'$.count\')>0 ORDER BY rowid DESC LIMIT 1')
        .get(this.owner,this.mode,issuer)
      const prior=prev?(JSON.parse(String(prev.body)) as SearchRun).audit.events.map(e=>e.key):[]
      const now=this.clock()
      const result=screen(rows,d,holdings,now.getTime(),prior)
      const audit=result.audit
      const meta:SearchMeta={id:randomUUID(),issuer,name:d.name,createdAt:now.toISOString(),
        count:audit.events.length,fresh:audit.events.filter(g=>g.fresh).length}
      const run:SearchRun={...meta,...profile,audit,reason,mode:this.mode,
        sources:sources.filter(s=>s.scope==='国内乘用车'||s.scope==='汽车以旧换新'||s.scope===d.topic||
          d.listings.some(symbol=>s.scope.endsWith(symbol))).map(({name,scope,state,lastSuccessAt})=>({name,scope,state,lastSuccessAt}))}
      this.db.prepare('INSERT INTO search_runs VALUES(?,?,?,?,?,?)')
        .run(meta.id,this.owner,this.mode,issuer,JSON.stringify(meta),JSON.stringify(run))
      runs.push(meta)
      for(const row of result.evidence){
        const key=row.kind==='policy'?row.url??row.id:row.id
        if(!evidence.has(key)) evidence.set(key,row)
      }
    }
    return {runs,evidence:[...evidence.values()]}
  }
}
