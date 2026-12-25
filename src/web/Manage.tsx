import React, { useState } from 'react'
import { Archive, ArrowRight, CalendarClock, Bookmark, BriefcaseBusiness, Plus, X } from 'lucide-react'
import type { AppState, Security, Group } from '../contracts.ts'
import { Modal, when } from './Shared.tsx'

type Schedule = AppState['schedule']
function ScheduleForm({ original, busy, save }: {
  original: Schedule; busy: boolean; save: (schedule: Schedule) => Promise<boolean>
}) {
  const [enabled, setEnabled] = useState(original.enabled)
  const [time, setTime] = useState(original.time)
  return <form className="sheet schedule-form" onSubmit={e => { e.preventDefault(); void save({ enabled, time }) }}>
    <div className="section-head">
      <h2><CalendarClock size={19}/>定时日报</h2>
      <button type="button" aria-label="每日自动生成" className="switch" role="switch" aria-checked={enabled} disabled={busy} onClick={() => setEnabled(v => !v)}><span/></button>
    </div>
    <p className="muted">{enabled ? '每天最多自动生成一期。在设定时间之后启动服务时，若当天暂无日报，将自动补生成。' : '自动生成已关闭。仍可随时手动生成日报。'}</p>
    <label htmlFor="schedule-time">每天生成时间 · 北京时间</label>
    <input id="schedule-time" type="time" value={time} onChange={e => setTime(e.target.value)} disabled={busy || !enabled} required />
    <p className="muted note">这是开始研究的时间。请预留阅读前的研究时间，并保持本地服务运行。</p>
    <button className="primary" disabled={busy || !time || (enabled === original.enabled && time === original.time)}>保存设置</button>
  </form>
}

export function Manage({ app, busy, toggle, schedule }: {
  app: AppState
  busy: boolean
  toggle: (symbol:string,group?:Group,name?:string)=>Promise<boolean>
  schedule: (schedule:Schedule)=>Promise<boolean>
}) {
  const [deleting,setDeleting]=useState<Security>()
  const [name,setName]=useState('')
  const [symbol,setSymbol]=useState('')
  const [group,setGroup]=useState<Group>('held')
  const groups={held:'持有',watch:'关注'}
  const list=Object.keys(groups) as Group[]
  const hits=app.catalog.filter(h=>!app.holdings.some(c=>c.symbol===h.symbol)&&
    (h.name.includes(name.trim())||h.symbol.includes(name.trim().toUpperCase()))&&h.symbol.includes(symbol.trim().toUpperCase()))
  return <>
    <div className="page-title"><h1>我的公司</h1><p>持有和关注的公司都会进入每日研究。切换分组不会改动已发布的日报。</p></div>
    <div className="reading-grid settings">
      <section className="sheet holdings">
        <form className="company-form" onSubmit={async e=>{
          e.preventDefault()
          const pick=app.catalog.find(h=>h.symbol===name.trim().toUpperCase()&&!symbol.trim())
          if(await toggle(pick?.symbol??symbol,group,pick?.name??name)){
            setName('');setSymbol('')
          }
        }}>
          <div className="section-head"><h2>添加公司</h2>
            <div className="segmented">{list.map(g=><button key={g} type="button" aria-pressed={group===g} onClick={()=>setGroup(g)}>{groups[g]}</button>)}</div>
          </div>
          <div className="company-fields">
            <label>公司名称<input required maxLength={80} value={name} placeholder="输入任意公司名称" onChange={e=>{if(app.catalog.some(h=>h.symbol===symbol&&h.name===name))setSymbol('');setName(e.target.value)}}/></label>
            <label>证券代码 <small>选填</small><input maxLength={24} value={symbol} placeholder="例如 NVDA" onChange={e=>setSymbol(e.target.value.toUpperCase())}/></label>
            <button disabled={busy||!name.trim()} className="primary"><Plus size={16}/>加入{groups[group]}</button>
          </div>
          {!!hits.length&&<div className="suggestions">{hits.slice(0,5).map(h=><button key={h.symbol} type="button" onClick={()=>{setName(h.name);setSymbol(h.symbol)}}>{h.name} <small>{h.symbol}</small></button>)}</div>}
          <small>{app.mode==='demo'?'演示模式仅展示虚构公司的固定样稿。':'研究时会把公司名称、分组和代码发给模型。请核对上市地和代码。'}</small>
        </form>
        {list.map(g=>{
          const members=app.holdings.filter(h=>(h.group??'held')===g)
          const to=g==='held'?'watch':'held'
          return <section key={g} className="bucket">
            <h2>{g==='held'?<BriefcaseBusiness size={18}/>:<Bookmark size={18}/>}我{groups[g]}的公司 <small>{members.length}</small></h2>
            {members.length?<ul>{members.map(h=><li key={h.symbol}>
              <div><strong>{h.name}</strong>{!h.symbol.startsWith('@')&&<span>{h.symbol}</span>}</div>
              <button className="link" disabled={busy} onClick={()=>void toggle(h.symbol,to)}>移至{groups[to]}</button>
              <button className="icon-btn" disabled={busy} aria-label={'移除'+h.name} onClick={()=>setDeleting(h)}><X size={16}/></button>
            </li>)}</ul>:<p className="muted">还没有{groups[g]}的公司</p>}
          </section>
        })}
      </section>
      <ScheduleForm key={String(app.schedule.enabled)+app.schedule.time} original={app.schedule} save={schedule} busy={busy}/>
    </div>
    {deleting&&<Modal title="移除公司" close={()=>setDeleting(undefined)}>
      <p>确定移除{deleting.name}吗？历史日报会保留。</p>
      <div className="button-row"><button className="secondary" onClick={()=>setDeleting(undefined)}>取消</button>
        <button className="primary" disabled={busy} onClick={async()=>{await toggle(deleting.symbol);setDeleting(undefined)}}>确认移除</button></div>
    </Modal>}
  </>
}

export function ArchivePage({ reports, open, latest }: {
  reports: AppState['reports']; open: (id:string) => void; latest: () => void
}) {
  return <>
    <div className="page-title"><h1>往期日报</h1><p>共 {reports.length} 期。同一天重新研究会替换当期。</p></div>
    <ol className="sheet archive">
      {!reports.length && <li className="empty"><p>还没有日报。</p><button className="link" onClick={latest}>去生成第一期</button></li>}
      {reports.map(r => {
        const [date,weekday]=when(r.date,'calendar').split(' · ')
        return <li key={r.id}><button className="archive-item" onClick={() => open(r.id)}>
          <span className="archive-date">{date}<small>{weekday}</small></span>
          <span className="archive-title">{r.headline}</span>
          <small>{r.mode === 'demo' ? '虚构样稿，' : ''}{when(r.createdAt, 'time')} 生成</small>
        </button></li>
      })}
    </ol>
  </>
}
