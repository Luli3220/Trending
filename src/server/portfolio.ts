import {createHash} from 'node:crypto'
import type {DatabaseSync} from 'node:sqlite'
import type {Security, SourceMode} from '../contracts.ts'

// 目录仅用于输入建议和旧数据迁移，研究能力与目录无关。
export const suggestions:Security[]=[
  {name:'英伟达',symbol:'NVDA',issuerId:'NVDA'},
  {name:'苹果',symbol:'AAPL',issuerId:'AAPL'},
  {name:'腾讯控股',symbol:'00700.HK',issuerId:'TENCENT'},
  {name:'台积电',symbol:'2330.TW',issuerId:'TSMC'},
  {name:'比亚迪',symbol:'002594.SZ',issuerId:'BYD'},
  {name:'比亚迪股份',symbol:'01211.HK',issuerId:'BYD'},
  {name:'上汽集团',symbol:'600104.SH',issuerId:'SAIC'},
  {name:'蔚来',symbol:'09866.HK',issuerId:'NIO'},
  {name:'理想汽车',symbol:'02015.HK',issuerId:'LI'},
  {name:'礼来',symbol:'LLY',issuerId:'LLY'},
]

export class Portfolio {
  private db:DatabaseSync
  private owner:string
  private mode:SourceMode
  constructor(db:DatabaseSync,owner:string,mode:SourceMode,seed:boolean){
    this.db=db
    this.owner=owner
    this.mode=mode
    db.exec(`CREATE TABLE IF NOT EXISTS portfolios(owner TEXT,mode TEXT,PRIMARY KEY(owner,mode));
      CREATE TABLE IF NOT EXISTS companies(owner TEXT, mode TEXT,symbol TEXT,name TEXT,issuerId TEXT,
        bucket TEXT CHECK(bucket IN ('held','watch')),PRIMARY KEY(owner,mode,symbol));`)
    db.exec('BEGIN IMMEDIATE')
    try{
      if(db.prepare('INSERT OR IGNORE INTO portfolios VALUES (?,?)').run(owner,mode).changes){
        const legacy=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='data_holdings'").get()
        const existed=legacy&&db.prepare('SELECT 1 FROM app_users WHERE id=?').get(owner)
        if(existed){
          const rows=db.prepare(`SELECT symbol FROM data_holdings h WHERE owner=? AND EXISTS
            (SELECT 1 FROM data_refs r JOIN data_tasks t ON t.id=r.task WHERE r.owner=h.owner AND r.symbol=h.symbol AND t.mode=?)
            ORDER BY rowid`).all(owner,mode)
          for(const row of rows)this.save(row.symbol,'held')
        }else if(seed){
          this.save('002594.SZ','held')
          this.save('NVDA','watch')
          this.save('00700.HK','watch')
        }
      }
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  list():Security[]{
    return this.db.prepare('SELECT symbol,name,issuerId,bucket AS "group" FROM companies WHERE owner=? AND mode=? ORDER BY rowid')
      .all(this.owner,this.mode).map(row=>({...row} as unknown as Security))
  }
  save(raw:unknown,group:unknown,name?:unknown){
    if(group!=='held'&&group!=='watch')throw Error('请选择持有或关注')
    if(typeof raw!=='string'||(name!==undefined&&typeof name!=='string'))throw Error('请输入公司名称')
    const code=raw.normalize('NFKC').trim().toUpperCase()
    const label=String(name??'').trim().replace(/ +/g,' ')
    const existing=this.list().find(h=>code?h.symbol===code:h.name.toLowerCase()===label.toLowerCase())
    if(!existing&&code&&!/^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(code))throw Error('请检查证券代码，例如 NVDA 或 00700.HK')
    if(label&&(!/^[\p{L}\p{M}\p{N} &·,.'’()（）-]{1,80}$/u.test(label)||!/[\p{L}\p{N}]/u.test(label)))throw Error('请填写有效的公司名称')
    const known=suggestions.find(h=>code?h.symbol===code:h.name.toLowerCase()===label.toLowerCase())
    const company=existing??known
    if(existing&&label&&existing.name.toLowerCase()!==label.toLowerCase())throw Error('此代码已用于'+existing.name+'，请核对名称')
    const displayName=label||company?.name
    if(!displayName)throw Error('请填写公司名称')
    const symbol=company?.symbol||code||'@'+createHash('sha256').update(label.toLowerCase()).digest('hex').slice(0,18).toUpperCase()
    this.db.prepare(`INSERT INTO companies(owner,mode,symbol,name,issuerId,bucket) VALUES(?,?,?,?,?,?)
      ON CONFLICT(owner,mode,symbol) DO UPDATE SET bucket=excluded.bucket`)
      .run(this.owner,this.mode,symbol,displayName,company?.issuerId??symbol,group)
  }
  remove(symbol:unknown){
    if(typeof symbol!=='string'||!this.db.prepare('DELETE FROM companies WHERE owner=? AND mode=? AND symbol=?')
      .run(this.owner,this.mode,symbol).changes)throw Error('未找到这家公司')
  }
}
