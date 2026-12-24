import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Newspaper, History, Settings2, CalendarClock, Check, CircleHelp, LoaderCircle, NotebookText, RotateCw, X } from 'lucide-react'
import type { AppState, Report, Security, ResearchTrace } from '../contracts.ts'
import { Brand } from './Illustration.tsx'
import { ArchivePage, Manage } from './Manage.tsx'
import { Daily, ResearchProcess } from './Daily.tsx'
import { Modal } from './Shared.tsx'
import './style.css'
import './edition.css'


const pages = { daily: '研究日报', manage: '我的公司', archive: '往期日报' }
const navIcons = { daily: Newspaper, archive: History, manage: Settings2 }
type Page = keyof typeof pages
const route = () => location.hash.slice(1) || 'daily'
const change = (page: string) => { location.hash = page }
const manage = () => change('manage')
const latest = () => change('daily')
const archive = () => change('archive')
function symbols(list: Security[]) {
  return list.map(s => s.symbol+'|'+(s.group??'held')).sort().join(',')
}

async function request<T>(url: string, method = 'GET', body?: object): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + url, {
      method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('暂时无法连接本地服务，请检查服务是否运行。')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error || '服务暂时不可用，请稍后重试。')
  return data as T
}

function ArchivedReport({ id,app }: { id:string;app:AppState }) {
  const [report,setReport] = useState<Report>()
  const [error,setError] = useState('')
  useEffect(() => {
    let active = true
    request<Report>('reports/' + encodeURIComponent(id)).then(r => {
      if (active) setReport(r)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [id])
  if (error) return <div className="empty"><p>{error}</p><button className="secondary" onClick={archive}>返回历史日报</button></div>
  return report ? <Daily canAsk={app.apiVersion===4&&app.modelEnabled} canSearch={app.searchEnabled} report={report} manage={manage} goBack={archive} backToToday={latest}/> : <Loading/>
}

function Loading() {
  return <div className="empty" role="status"><LoaderCircle className="spin" size={24}/>正在读取…</div>
}

function App() {
  const [app, setApp] = useState<AppState>()
  const [writing,setWriting] = useState('')
  const [progress,setProgress]=useState('')
  const [trace,setTrace]=useState<ResearchTrace>()
  const [viewProcess,setViewProcess]=useState(false)
  const [error,setError] = useState('')
  const [info,setInfo] = useState(false)
  const [toast,setToast] = useState('')
  const [hash,setHash] = useState(route)
  const requestId = useRef(0)
  const locked = useRef(false)
  const archiveId = hash.startsWith('archive/') ? hash.slice(8) : ''
  const page: Page = archiveId || hash === 'archive' ? 'archive' : hash === 'manage' ? 'manage' : 'daily'
  useEffect(() => {
    const onHash = () => {
      window.scrollTo(0,0)
      setHash(route())
      setInfo(false)
    }
    window.addEventListener('hashchange',onHash)
    return () => window.removeEventListener('hashchange',onHash)
  }, [])
  useEffect(() => { document.title = pages[page] + ' · 望潮' }, [page])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(''), 2700)
      return () => clearTimeout(t)
    }
  }, [toast])

  const refresh = useCallback(async (manual = false) => {
    if (locked.current) return
    const n = ++requestId.current
    try {
      const data = await request<AppState>('state')
      if (n !== requestId.current) return
      setApp(data)
      if (manual) { setToast('状态已刷新'); setError('') }
    } catch (e) {
      if (n === requestId.current) setError((e as Error).message)
    }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(()=>{
    if(!app?.busy){setProgress('');setTrace(undefined);if(app?.lastFailure)setViewProcess(false);return}
    let active=true
    const tick=async()=>{
      try{
        const r=await request<{message:string;busy:boolean;trace?:ResearchTrace}>('progress')
        if(!active)return
        if(r.busy){setProgress(r.message);setTrace(r.trace)}
        else await refresh()
      }catch{if(active)void refresh()}
    }
    void tick()
    const interval=setInterval(tick,2500)
    return ()=>{active=false;clearInterval(interval)}
  },[refresh,app?.busy,app?.lastFailure])
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void refresh() }, 30000)
    return () => clearInterval(t)
  }, [refresh])

  async function mutate(url: string, method: string, body: object | undefined, message: string) {
    if (locked.current) return false
    locked.current = true
    ++requestId.current
    setError('')
    setWriting(url)
    try {
      const data = await request<AppState>(url, method, body)
      setApp(data)
      setToast(message)
      if (url === 'reports') { latest(); window.scrollTo(0,0) }
      return true
    } catch(e) {
      setError((e as Error).message)
      return false
    } finally {
      locked.current = false
      setWriting('')
    }
  }
  if (!app) return <main className="page startup"><Brand/>{error ?
    <div className="empty"><p role="alert">{error}</p><button className="secondary" onClick={() => void refresh(true)}>重新连接</button></div> : <Loading/>}</main>

  const generating = writing === 'reports' || app.busy
  const outdated=app.apiVersion!==4
  const disabled = outdated || !!writing || app.busy
  const report = app.latest
  const changed = report && symbols(report.holdings) !== symbols(app.holdings)
  const generate = () => void mutate('reports','POST',{background:app.mode==='live'},app.mode==='live'?'研究已在后台启动':'日报已生成')
  const generationButton = <button className="primary generate" onClick={generate} disabled={disabled || !app.holdings.length || (app.mode==='live'&&(!app.modelEnabled||!app.searchEnabled))}
      title={!app.holdings.length ? '请先添加公司' : '按当前持有和关注的公司重新研究'}>
      {generating ? <LoaderCircle className="spin" size={15}/> : <RotateCw size={15}/>}{generating ? '生成中' : report && !changed && report.date === new Date(Date.now()+28800000).toISOString().slice(0,10) ? '更新日报' : '生成日报'}
    </button>

  return <>
    <header className="topbar">
      <div className="page topbar-inner">
        <a href="#daily" className="brand-link" aria-label="望潮首页"><Brand/></a>
        <nav aria-label="主导航">
          {(Object.keys(pages) as Page[]).map(p => <a key={p} href={'#'+p} aria-current={p === page ? 'page' : undefined}>{React.createElement(navIcons[p],{size:16})}{pages[p]}</a>)}
        </nav>
        <div className="top-tools">
          <button className={'mode '+app.mode} onClick={() => setInfo(true)}><span/>{app.mode === 'demo' ? '演示模式' : app.modelEnabled&&app.searchEnabled?'在线研究':'仅浏览'} <CircleHelp size={13}/></button>
          {generationButton}
        </div>
      </div>
    </header>
    {error && <div role="alert" className="error-bar">{error}<button className="icon-btn" aria-label="关闭错误提示" onClick={()=>setError('')}><X size={16}/></button></div>}
    <main className="page content">
      {outdated&&<div className="notice">此端口运行的是旧版服务，仅可查看归档。请使用新版服务地址，或重启当前服务后刷新。</div>}
      {app.mode==='live'&&(!app.modelEnabled||!app.searchEnabled)&&<div className="notice">真实日报需要模型和联网搜索。请检查 .env 中的 WC_LLM、WC_SEARCH 与密钥，重启后再生成。</div>}
      {app.lastFailure&&!error&&!generating&&<div role="alert" className="notice">{app.lastFailure}</div>}
      {generating && <div className="notice" role="status"><LoaderCircle className="spin" size={17}/>{progress||'正在准备本期研究'}。{app.modelEnabled?'研究会在后台继续，可以关闭页面，请保持本地服务运行。':''}{trace&&<button className="link" onClick={()=>setViewProcess(true)}>查看实时过程 <ArrowRight size={14}/></button>}</div>}
      {viewProcess&&(app.busy?trace:report)&&<ResearchProcess report={(app.busy?trace:report)!} status={app.busy?progress:undefined} close={()=>setViewProcess(false)}/>}
      {changed && page === 'daily' && !generating && <div className="notice">
        <span>公司列表已变更，本期仍显示生成时的组合。</span>
        {app.holdings.length > 0 ? <button className="link" disabled={disabled} onClick={generate}>按新组合生成<ArrowRight size={15}/></button>
          : <button className="link" onClick={manage}>添加公司<ArrowRight size={15}/></button>}
      </div>}
      {page === 'daily' ? report ?
        <Daily key={report.createdAt} report={report} manage={manage} backToToday={latest} schedule={app.schedule} canAsk={app.apiVersion===4&&app.modelEnabled} canSearch={app.searchEnabled}/> :
        <div className="empty sheet"><NotebookText size={36}/><h2>{generating?'正在撰写第一期日报':app.holdings.length ? '准备第一期日报' : '添加第一家公司'}</h2>
          <p>添加持有或关注的公司，三位专家将从商业动态、宏观政策和全球竞争力出发，研究与你有关的变化。</p>
          {app.holdings.length ? generationButton : <button className="primary" onClick={manage}>我的公司 <ArrowRight size={15}/></button>}
        </div>
        : page === 'archive' ? archiveId ? <ArchivedReport key={archiveId} id={archiveId} app={app}/> :
          <ArchivePage reports={app.reports} open={id => change('archive/'+id)} latest={latest}/> :
          <Manage app={app} busy={disabled}
            toggle={(symbol,group,name) => group ? mutate('holdings','POST',{symbol,group,name},'已更新公司列表') :
              mutate('holdings/'+encodeURIComponent(symbol),'DELETE',undefined,'已移除公司')}
            schedule={rule => mutate('schedule','PUT',rule,'定时设置已保存')}/>}
    </main>
    <footer className="page footer"><span>望潮　·　仅供研究参考</span><button className="link" onClick={manage}><CalendarClock size={14}/>{app.schedule.enabled ? '每天 ' + app.schedule.time + ' 生成 · 北京时间' : '定时日报已关闭'}</button></footer>
    {toast && <div className="toast" role="status"><Check size={15}/>{toast}</div>}
    {info && <Modal title="当前研究环境" close={() => setInfo(false)}>
      <p>{app.mode === 'demo' ? '当前使用模拟资料演示研究过程。数字、事件和企业披露仅作示例。' : '研究时，公司名单和分组将发给所配置的模型。商业情报、宏观政策和企业基本面三位专家可自主搜索公开资料、交叉复核，由主编成稿。'}</p>
      <p>{app.modelEnabled ? '模型分析已开启。生成报告可能消耗 API 额度，引用缺失时会要求补正。' : '当前未启用模型，仅演示模式可用样例。'}</p>
      <p>同一天重新生成将更新当期日报。自动生成仅在服务运行期间执行。</p>
      <div className="button-row"><button className="secondary" onClick={()=>{setInfo(false);manage()}}>我的公司 <ArrowRight size={14}/></button></div>
    </Modal>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
