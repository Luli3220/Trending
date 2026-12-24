import type { DatabaseSync } from 'node:sqlite'
import type { Security, SourceMode } from '../contracts.ts'
import { disclosures, json } from '../data/live.ts'
import { listings, type Material } from '../data/model.ts'
import { extractFiling } from '../data/pdf.ts'

export const topics=['动力电池','储能','新能源汽车','充电设施','智能网联汽车','光伏','自动驾驶','轨道交通']
const aliases:Record<string,string[]>={
  BYD:['比亚迪','比亞迪','BYD'], LI:['理想汽车','理想汽車','Li Auto'],
  NIO:['蔚来','蔚來汽車','NIO'], SAIC:['上汽集团','上汽集团股份','上汽大众','上汽通用'],
}
const names:Record<string,string[]>={
  BYD:['腾势','方程豹','仰望','王朝','海洋'], LI:['理想汽车','理想汽車'],
  NIO:['乐道','萤火虫','樂道','螢火蟲'], SAIC:['荣威','智己','名爵','大通','五菱','宝骏'],
}
const caps={业务:6,品牌:5,市场:4,合作:4,指标:3}
type Fact={kind:keyof typeof caps;term:string;quote:string;page:number}
type Identity={legal:string;sector:string;url:string}
type Group={name:string;peers:string[];method:string;url:string}
export interface Dossier {
  issuerId:string; name:string; listings:string[]; built:string; gaps:string[]
  identity?:Identity; group?:Group
  report?:Pick<Material,'title'|'url'|'publishedAt'>
  facts:Fact[]; topic?:string
}
export type Profile={dossier:Dossier;status:'新建'|'复用'|'重建'|'沿用旧档'}
export function issuerMatches(issuerId:string,text:string) {
  return aliases[issuerId].some(t=>/^[a-z ]+$/i.test(t) ? new RegExp('\\b'+t+'\\b','i').test(text) : text.includes(t))
}

// 只接受披露中的连续原词。品牌字典用于消歧，不直接作为公司事实。
export function extractFacts(id:string,text:string) {
  const facts:Fact[]=[]
  for (const m of text.matchAll(/【第(\d+)页】([\s\S]*?)(?=【第\d+页】|$)/g)) {
    const page=Number(m[1])
    for (const part of m[2].replace(/\s+/g,'').split(/(?<=[。！？；])/)) {
      const add=(kind:Fact['kind'],term:string)=>{
        const at=part.indexOf(term)
        if (at<0 || facts.some(f=>f.term===term) || facts.filter(f=>f.kind===kind).length>=caps[kind]) return
        facts.push({kind,term,page,quote:part.slice(Math.max(0,at-75),at+term.length+85)})
      }
      if (/规划|有望|探索|计划|可能|預計|预计|拟在|擬在/.test(part)) continue
      if (/主营业务|主要业务|核心业务|主要从事|业务涵盖|业务覆盖|业务板块|本集团.{0,45}业务|本集團.{0,45}業務/.test(part)) {
        for(const t of [...topics,'乘用车','电子','新能源汽車','動力電池','儲能','智能電動汽車','電動汽車']) add('业务',t)
      }
      if (/旗下|品牌矩阵|品牌布局|品牌組合|多品牌/.test(part)) for (const t of names[id]) add('品牌',t)
      if (/(已在|本集团|本公司|公司已|本集團).{0,50}(投入本地生产|投产|销售|建厂|交付|出口|銷售)/.test(part))
        for (const t of ['巴西','泰国','匈牙利','欧洲','德国','日本','印度尼西亚','香港','欧洲市场','歐洲','德國','泰國']) add('市场',t)
      for (const match of part.matchAll(/(?:公司|本集团|本集團)与([\p{Script=Han}A-Za-z]{2,22}?)(?:签订|签署|达成战略合作|达成合作)/gu)) add('合作',match[1])
      if (/本集团|公司|集团实现|本集團/.test(part))
        for (const t of ['销量','销售量','交付量','营业收入','装机量','出口量','毛利率','銷量','收入總額']) add('指标',t)
    }
  }
  return facts
}

export async function identity(stock:Security,signal:AbortSignal):Promise<Identity> {
  const [code,suffix]=stock.symbol.split('.')
  const base='https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/'
  const result=await json(base+'CompanySurveyAjax?code='+suffix+code,signal) as {jbzl:Record<string,string>}
  const v=result.jbzl
  if (v.agdm!==code || v.agjc!==stock.name || !v.gsmc) throw Error('证券信息不匹配')
  return {legal:v.gsmc,sector:v.sszjhhy||'',url:base+'Index?code='+suffix+code}
}

export async function peers(stock:Security,signal:AbortSignal):Promise<Group> {
  const code=stock.symbol.split('.')[0]
  const secid=(code.startsWith('6')?'1.':'0.')+code
  const root='https://push2.eastmoney.com/api/qt/'
  type Row=Record<string,string>
  const read=async (url:string)=>(await json(url,signal) as {data:Row&{diff:Row[]}}).data
  const s=await read(root+'stock/get?fltt=2&fields=f57,f58,f127&secid='+secid)
  if (s.f57!==code||s.f58!==stock.name||!s.f127||s.f127==='-') throw Error('未核对行业')
  let url='',method='板块成分'
  let rows:Row[]
  const hasTarget=(items:Row[])=>items.some(x=>x.f12===code && x.f14===stock.name)
  try {
    const boards=await read(root+'slist/get?fltt=2&spt=3&fields=f12,f14,f3,f13&pi=0&pz=100&secid='+secid)
    const board=Object.values(boards.diff).find(v=>v.f14===s.f127 && /^BK\d+$/.test(v.f12))
    if (!board) throw Error('板块缺失')
    url=root+'clist/get?fltt=2&pn=1&pz=100&fid=f6&po=1&fields=f12,f14&fs=b:'+board.f12
    rows=Object.values((await read(url)).diff)
    if (!hasTarget(rows)) throw Error('成分缺少目标证券')
  } catch {
    method='同行业样本'
    url=root+'ulist.np/get?fltt=2&invt=2&fields=f12,f13,f14,f100&secids=0.002594,1.600104,1.601633,1.601127,0.300750,0.000625,1.601238,1.600418,0.000572,1.600733,1.600006,1.600166,0.000550,1.600660'
    rows=Object.values((await read(url)).diff).filter(r=>r.f100===s.f127)
    if (!hasTarget(rows)) throw Error('样本未核对')
  }
  return {name:s.f127,url,method,peers:rows.filter(v=>v.f12!==code && /^[036]\d{5}$/.test(v.f12)
    && typeof v.f14==='string' && v.f14.length>=2).slice(0,12).map(v=>v.f14)}
}

async function annual(stock:Security,now:number) {
  const signal=AbortSignal.timeout(180_000)
  const rows=await disclosures(stock.symbol,now,signal,true)
  const found=rows.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).find(r=>
    Date.parse(r.publishedAt)<=now && /年度报告|年度報告|年報|中期报告|中期報告/.test(r.title)
    && !/摘要|英文|公告|说明|意见|审计|提示/.test(r.title))
  if (!found) return
  const doc=await extractFiling(found,signal,165_000)
  const start=doc.body?.text.split('【第11页】')[0].replace(/\s+/g,'') ?? ''
  if (start.includes(stock.symbol.split('.')[0]) || issuerMatches(stock.issuerId,start)) return doc
}

export async function buildDossier(id:string,mode:SourceMode,now:number) {
  const stocks=listings.filter(l=>l.issuerId===id)
  const stock=stocks[0]
  const built=new Date(now).toISOString()
  const d:Dossier={issuerId:id,name:stock.name,listings:stocks.map(s=>s.symbol),built,gaps:[],facts:[]}
  if (mode==='demo') {
    d.report={title:'演示经营简报（虚构）',publishedAt:built}
    const line=id==='BYD'?'本集团主营业务涵盖新能源汽车和动力电池。旗下品牌包括腾势、方程豹。公司持续跟踪销量与毛利率。':
      '公司主营业务涵盖新能源汽车。公司持续跟踪交付量与毛利率。'
    d.facts=extractFacts(id,'【第1页】'+line)
  } else {
    const a=!stock.symbol.endsWith('.HK')
    const [doc,legal,group]=await Promise.all([
      annual(stock,now).catch(()=>undefined),
      a ? identity(stock,AbortSignal.timeout(8000)).catch(()=>undefined) : undefined,
      a ? peers(stock,AbortSignal.timeout(10000)).catch(()=>undefined) : undefined,
    ])
    if (legal) d.identity=legal
    else if(a) d.gaps.push('公司概况未核对')
    if (group) d.group=group
    else if(a) d.gaps.push('同行板块未核对')
    if(doc?.body) {
      d.report={title:doc.title,url:doc.url,publishedAt:doc.publishedAt}
      d.facts=extractFacts(id,doc.body.text)
    }
    if (!d.facts.length) d.gaps.push('最近一期定期报告缺少可核对的业务摘录')
  }
  d.topic=topics.find(t=>d.facts.some(f=>f.kind==='业务' && f.term===t))
  return d
}

export class Profiles {
  private db:DatabaseSync
  private mode:SourceMode
  private build:typeof buildDossier
  private pending=new Map<string,Promise<Profile>>()
  constructor(db:DatabaseSync,mode:SourceMode,build=buildDossier) {
    this.db=db
    this.mode=mode
    this.build=build
    db.exec('CREATE TABLE IF NOT EXISTS issuer_profiles(mode TEXT, issuer TEXT, retry INTEGER, body TEXT, PRIMARY KEY(mode,issuer))')
  }

  async get(id:string,now:number,force=false):Promise<Profile> {
    const active=this.pending.get(id)
    if(active) return active
    const row=this.db.prepare('SELECT * FROM issuer_profiles WHERE mode=? AND issuer=?').get(this.mode,id)
    const old:Dossier|undefined=row && JSON.parse(String(row.body))
    if(!force && old && now>=Date.parse(old.built) && now<Number(row!.retry)) return {dossier:old,status:'复用'}
    const task=this.update(id,now,old)
    this.pending.set(id,task)
    try {return await task} finally {this.pending.delete(id)}
  }

  private async update(id:string,now:number,old?:Dossier):Promise<Profile>{
    const next=await this.build(id,this.mode,now).catch(()=>undefined)
    const failed=!next || !!(old?.facts.length && (!next.facts.length ||
      (old.topic && !next.topic && old.report?.url===next.report?.url)))
    if(failed && !old) throw Error('无法建立企业档案')
    const dossier=failed?old!:next!
    const retry=now+86400_000*(failed||dossier.gaps.length?1:7)
    this.db.prepare('INSERT OR REPLACE INTO issuer_profiles VALUES (?,?,?,?)').run(this.mode,id,retry,JSON.stringify(dossier))
    return {dossier,status:failed?'沿用旧档':old?'重建':'新建'}
  }
}
