import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Newspaper, FileSearch, History, Settings2, CalendarClock, Check, CircleHelp, LoaderCircle, NotebookText, RotateCw, X } from 'lucide-react'
import type { AppState, Report, Security } from '../contracts.ts'
import { Brand } from './Illustration.tsx'
import { ArchivePage, Manage } from './Manage.tsx'
import { Daily } from './Daily.tsx'
import { Modal } from './Shared.tsx'
import './style.css'
import './edition.css'

import { SearchPage } from './Search.tsx'

const pages = { daily: '持仓日报', search: '企业检索', archive: '历史日报', manage: '持仓与定时' }
const navIcons = { daily: Newspaper, search: FileSearch, archive: History, manage: Settings2 }
type Page = keyof typeof pages
const route = () => location.hash.slice(1) || 'daily'
const change = (page: string) => { location.hash = page }
const manage = () => change('manage')
const latest = () => change('daily')
const archive = () => change('archive')
function symbols(list: Security[]) {
  return list.map(s => s.symbol).sort().join(',')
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

function ArchivedReport({ id }: { id: string }) {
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
  return report ? <Daily report={report} manage={manage} goBack={archive} backToToday={latest}/> : <Loading/>
}

function Loading() {
  return <div className="empty" role="status"><LoaderCircle className="spin" size={24}/>正在读取…</div>
}

function App() {
  const [app, setApp] = useState<AppState>()
  const [writing,setWriting] = useState('')
  const [progress,setProgress] = useState('')
  useEffect(()=>{
    if(writing!=='reports'&&!app?.busy){setProgress('');return}
    let active=true
    const tick=async()=>{
      try{
        const r=await request<{message:string}>('progress')
        if(active)setProgress(r.message)
      }catch{/* The report request handles network errors. */}
    }
    void tick()
    const interval=setInterval(tick,3000)
    return ()=>{active=false;clearInterval(interval)}
  },[writing,app?.busy])
  const [error,setError] = useState('')
  const [info,setInfo] = useState(false)
  const [toast,setToast] = useState('')
  const [hash,setHash] = useState(route)
  const requestId = useRef(0)
  const locked = useRef(false)
  const archiveId = hash.startsWith('archive/') ? hash.slice(8) : ''
  const page: Page = hash==='search'||hash.startsWith('search/')?'search':archiveId || hash === 'archive' ? 'archive' : hash === 'manage' ? 'manage' : 'daily'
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
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void refresh() }, app?.busy ? 3000 : 30000)
    return () => clearInterval(t)
  }, [refresh, app?.busy])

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

  const generating = writing === 'reports' || (app.busy && page!=='search')
  const disabled = !!writing || app.busy
  const report = app.latest
  const changed = report && symbols(report.holdings) !== symbols(app.holdings)
  const generate = () => void mutate('reports','POST',{},'日报已生成')
  const generationButton = <button className="primary generate" onClick={generate} disabled={disabled || !app.holdings.length || (app.mode==='live'&&!app.modelEnabled)}
      title={!app.holdings.length ? '请先添加持仓' : '按当前持仓生成，更新今日的日报'}>
      {generating ? <LoaderCircle className="spin" size={15}/> : <RotateCw size={15}/>}{generating ? '生成中' : report && !changed && report.date === new Date(Date.now()+28800000).toISOString().slice(0,10) ? '更新今日日报' : '生成日报'}
    </button>

  return <>
    <header className="topbar">
      <div className="page topbar-inner">
        <a href="#daily" className="brand-link" aria-label="望潮首页"><Brand/></a>
        <nav aria-label="主导航">
          {(Object.keys(pages) as Page[]).map(p => <a key={p} href={'#'+p} aria-current={p === page ? 'page' : undefined}>{React.createElement(navIcons[p],{size:16})}{pages[p]}</a>)}
        </nav>
        <div className="top-tools">
          <button className={'mode '+app.mode} onClick={() => setInfo(true)}><span/>{app.mode === 'demo' ? '演示模式' : app.modelEnabled?'在线研究':'公开资料'} <CircleHelp size={13}/></button>
          {generationButton}
        </div>
      </div>
    </header>
    {error && <div role="alert" className="error-bar">{error}<button className="icon-btn" aria-label="关闭错误提示" onClick={()=>setError('')}><X size={16}/></button></div>}
    <main className="page content">
      {app.mode==='live'&&!app.modelEnabled&&<div className="notice">未启用模型。可继续查看资料和历史，开启模型后才能生成真实日报。</div>}
      {generating && <div className="notice" role="status"><LoaderCircle className="spin" size={17}/>{progress||'正在检索持仓并撰写日报'}。{app.modelEnabled?'深度研究会检索、复核并撰稿，可能需要数分钟。':''}生成结束前可继续阅读上一版。</div>}
      {changed && page === 'daily' && !generating && <div className="notice">
        <span>持仓已变更。正在展示的日报保留了生成时的持仓。</span>
        {app.holdings.length > 0 ? <button className="link" disabled={disabled} onClick={generate}>按新持仓生成<ArrowRight size={15}/></button>
          : <button className="link" onClick={manage}>添加持仓<ArrowRight size={15}/></button>}
      </div>}
      {page === 'daily' ? report ?
        <Daily key={report.createdAt} report={report} manage={manage} backToToday={latest} schedule={app.schedule} canAsk={app.modelEnabled} canSearch={app.searchEnabled}/> :
        <div className="empty sheet"><NotebookText size={36}/><h2>{app.holdings.length ? '准备第一期日报' : '添加第一只持仓'}</h2>
          <p>先添加持仓，再生成日报。望潮会查公告、政策和市场讨论，说明哪些变化影响你的持仓。</p>
          {app.holdings.length ? generationButton : <button className="primary" onClick={manage}>管理持仓 <ArrowRight size={15}/></button>}
        </div>
        : page === 'search' ? <SearchPage app={app} id={hash.slice(7)} request={request} refresh={refresh}/>
        : page === 'archive' ? archiveId ? <ArchivedReport key={archiveId} id={archiveId}/> :
          <ArchivePage reports={app.reports} open={id => change('archive/'+id)} latest={latest}/> :
          <Manage app={app} busy={disabled} reload={() => void refresh(true)}
            toggle={(symbol,add) => add ? mutate('holdings','POST',{symbol},'已添加持仓，生成日报后可查看变化') :
              mutate('holdings/'+encodeURIComponent(symbol),'DELETE',undefined,'已移除持仓')}
            schedule={rule => mutate('schedule','PUT',rule,'定时设置已保存')}/>}
    </main>
    <footer className="page footer"><span>望潮　·　仅供研究参考</span><button className="link" onClick={manage}><CalendarClock size={14}/>{app.schedule.enabled ? '每天 ' + app.schedule.time + ' 生成 · 北京时间' : '定时日报已关闭'}</button></footer>
    {toast && <div className="toast" role="status"><Check size={15}/>{toast}</div>}
    {info && <Modal title="当前研究环境" close={() => setInfo(false)}>
      <p>{app.mode === 'demo' ? '当前使用模拟资料演示研究过程。数字、事件和企业披露仅作示例。' : '当前按各来源的刷新周期读取公开资料。缺失、延迟和失败的来源可在数据源页面查看。'}</p>
      <p>{app.modelEnabled ? '模型分析已开启。生成报告可能消耗 API 额度，未通过核验的内容将退修或舍弃。' : '当前未启用模型，仅演示模式可用样例。'}</p>
      <p>同一天重新生成将更新当期日报。自动生成仅在服务运行期间执行。</p>
      <div className="button-row"><button className="secondary" onClick={()=>{setInfo(false);manage()}}>持仓与数据源 <ArrowRight size={14}/></button></div>
    </Modal>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
