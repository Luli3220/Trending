import React,{useEffect,useState} from 'react'
import { Building2, ChevronDown, FileSearch, RotateCw, Search } from 'lucide-react'
import type { AppState } from '../contracts.ts'
import type { SearchRun } from '../search/index.ts'
import type { Candidate } from '../search/audit.ts'
import { kindNames,when } from './Shared.tsx'
import './search.css'

function Source({url,children}:{url?:string;children:React.ReactNode}) {
  return url && /^https:\/\//.test(url) ? <a className="link" target="_blank" rel="noreferrer" href={url}>{children} ↗</a> : <span>{children}</span>
}

function Profile({run}:{run:SearchRun}) {
  const {dossier:d}=run
  const [active,set]=useState(d.facts.find(f=>f.term===d.topic)??d.facts[0])
  return <aside>
    <section className="sheet dossier">
      <h2><Building2 size={18}/>企业档案</h2>
      <h3>{d.name}</h3>
      <small>{d.listings.join(' / ')}　·　{run.status}</small>
      {d.identity && <p><Source url={d.identity.url}>{d.identity.legal}</Source><br/>{d.identity.sector}</p>}
      <div className="terms">
        {d.facts.map(f=><button key={f.term} aria-pressed={active===f} onClick={()=>set(f)}>{f.term}</button>)}
      </div>
      {active && <div className="sentence"><b>{active.kind} · {active.term}</b><p>{active.quote}</p>
        <Source url={d.report?.url && d.report.url+'#page='+active.page}>{d.report?.title} · 第 {active.page} 页</Source></div>}
      {d.topic && <p>{run.mode==='demo'?'演示主题':'追加政策检索'}　<strong>{d.topic}</strong></p>}
      {d.group && <details><summary><Source url={d.group.url}>{d.group.name}</Source> · {d.group.method}<ChevronDown size={15}/></summary>
        <p>{d.group.peers.join('、')||'暂无可比公司'}</p></details>}
      {d.gaps.map(g=><p key={g}>{g}</p>)}
      <small>建档于 {when(d.built)} · 北京时间</small>
    </section>
    <details className="sheet source-log"><summary>来源记录 · {run.sources.length} 项<ChevronDown size={16}/></summary>
      {run.sources.map((s,i)=><p key={i}>{s.name} · {s.scope}<br/><small>
        {s.state==='ok'?'最近成功 '+when(s.lastSuccessAt):s.state==='unsupported'?'未配置':s.state==='pending'?'待采集':'未更新'}</small></p>)}
    </details>
  </aside>
}

function Item({item}:{item:Candidate['lead']}) {
  return <div className="search-item"><Source url={item.url}>{item.title}</Source>
    <p>{item.source}　{item.symbols.join(' ')}　·　{when(item.publishedAt)}　·　{item.reason}</p></div>
}
function Event({group:g}:{group:Candidate}) {
  const c=g.check
  return <details className="search-event">
    <summary><span>{kindNames[g.lead.kind]}</span><div><strong>{g.lead.title}</strong>
      <p>{when(g.lead.publishedAt)}　·　{g.lead.reason}{g.others.length>0?'　·　'+(1+g.others.length)+' 条记录':''}</p></div>
      {g.fresh && <small>新增</small>}<ChevronDown size={16}/></summary>
    {c && <div className="sales-check">
      <b>销量口径复核 · 第 {c.page} 页</b>
      <p>单月同比　({c.current} ÷ {c.prior} − 1) × 100% = {c.yoy}%</p>
      <p>累计同比　({c.total} ÷ {c.priorTotal} − 1) × 100% ≈ {c.cumulative}%</p>
      <small>原表　{c.row}</small></div>}
    <p className="excerpt">{g.excerpt}</p>
    {g.related && <div className="search-item">上年依据　<Source url={g.related.url}>{g.related.title}</Source></div>}
    {[g.lead,...g.others].map((v,i)=><Item key={i} item={v}/>)}
  </details>
}
function Funnel({run}:{run:SearchRun}) {
  const {events,input,merged,discarded}=run.audit
  const [tab,select]=useState('候选')
  const hits=events.filter(g=>g.lead.reason.startsWith('档案'))
  const rows=tab==='档案命中'?hits:tab==='合并'?events.filter(g=>g.others.length):events
  const raw=tab==='采集'?[...events.flatMap(g=>[g.lead,...g.others]),...discarded]:tab==='筛除'?discarded:null
  return <section className="sheet funnel">
    <div className="section-head"><h2><FileSearch size={18}/>检索过程</h2><small>较上轮新增 {run.fresh} 个候选</small></div>
    <div className="funnel-counts">
      {Object.entries({采集:input,筛除:discarded.length,合并:merged,候选:events.length}).map(([label,n])=>
        <button key={label} aria-pressed={tab===label} onClick={()=>select(label)}>{label}<b>{n}</b></button>)}
    </div>
    <div className="section-head"><strong>{tab==='合并'?'合并为 '+rows.length+' 组':tab+'记录'}</strong>
      <button className="link" onClick={()=>select(tab==='档案命中'?'候选':'档案命中')}>{tab==='档案命中'?'全部候选':'档案命中 · '+hits.length}</button></div>
    {raw?raw.map((r,i)=><Item item={r} key={i}/>):rows.map(g=><Event key={g.lead.id} group={g}/>)}
    {!(raw??rows).length && <p className="empty">这一轮没有{tab}记录。</p>}
  </section>
}

export function SearchPage({app,id,request,refresh}:{app:AppState;id:string;
    request:<T>(url:string,method?:string,body?:object)=>Promise<T>;refresh:()=>Promise<void>}) {
  const history=app.searches??[]
  const options=[...new Map([...history,...app.holdings.map(h=>({issuer:h.issuerId,name:h.name}))].map(v=>[v.issuer,v.name])).entries()]
  const [choice,setChoice]=useState('')
  const issuer=history.find(r=>r.id===id)?.issuer??choice??''
  const selected=issuer||app.holdings[0]?.issuerId||options[0]?.[0]
  const holding=app.holdings.find(h=>h.issuerId===selected)
  const runs=history.filter(r=>r.issuer===selected)
  const current=id||runs[0]?.id
  const [run,setRun]=useState<SearchRun>()
  const [error,setError]=useState('')
  const [pending,setPending]=useState('')
  useEffect(()=>{
    let active=true
    setError('')
    setRun(undefined)
    if(current) request<SearchRun>('runs/'+encodeURIComponent(current)).then(r=>{
      if(active) setRun(r)
    }).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[current,request])
  async function search(rebuild:boolean) {
    if (!holding) return
    setPending(rebuild?'正在更新档案与检索资料…':'正在核对最新可用材料…')
    setError('')
    try {
      const next=await request<SearchRun>('search','POST',{symbol:holding.symbol,rebuild})
      await refresh()
      location.hash='search/'+next.id
    } catch(e){setError((e as Error).message)}
    finally {setPending('')}
  }
  return <div className="workbench">
    <div className="desk-head"><div><h1>企业检索</h1><p>选择持仓，查企业档案、原始公告和消息筛选过程。重新检索不会改写日报。</p></div>
      <div className="button-row">
        <button className="secondary" disabled={!holding||!!pending||app.busy} onClick={()=>void search(true)}><RotateCw size={15}/>更新档案并检索</button>
        <button className="primary" disabled={!holding||!!pending||app.busy} onClick={()=>void search(false)}><Search size={15}/>重新检索</button>
      </div>
    </div>
    <div className="desk-pick">
      {options.map(([k,n])=><button key={k} aria-pressed={k===selected} onClick={()=>{setChoice(k);location.hash='search'}}>{n}</button>)}
      {!!runs.length && <select aria-label="运行记录" value={current} onChange={e=>location.hash='search/'+e.target.value}>
        {runs.map((r,i)=><option value={r.id} key={r.id}>{i===0?'最新':'历史'} · {when(r.createdAt)} · 第 {runs.length-i} 轮</option>)}
      </select>}
    </div>
    {error && <div className="notice" role="alert">{error}</div>}
    {pending && <div className="notice" role="status">{pending}</div>}
    {run ? <>
      <p className="note">{run.reason}　·　{run.mode==='demo'?'演示数据，内容虚构':'在线数据，按来源周期复用采集结果'}　·　{when(run.createdAt)} 快照</p>
      <div className="desk-grid" key={run.id}><Profile run={run}/><Funnel run={run}/></div>
    </> : !error && <div className="empty sheet">{current?'读取记录中…':holding?'这家公司还没有检索记录，可以点击重新检索。':<a className="link" href="#manage">添加持仓</a>}</div>}
  </div>
}
