import React, { useState } from 'react'
import { Archive, ArrowRight, CalendarClock, Check, ChevronDown, Database, Layers3, Plus, RefreshCw } from 'lucide-react'
import type { AppState, Security, SourceStatus } from '../contracts.ts'
import { Modal, when } from './Shared.tsx'

type Schedule = AppState['schedule']
const stateNames: Record<SourceStatus['state'], string> = {
  pending: '待采集', ok: '已更新', stale: '数据过期', failed: '获取失败', unsupported: '暂不支持',
}

function formatInterval(min: number) {
  if (min >= 1440 && !(min % 1440)) return min / 1440 + ' 天'
  if (min >= 60 && !(min % 60)) return min / 60 + ' 小时'
  return min + ' 分钟'
}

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
    <p className="muted note">要在开盘前阅读，可设为 08:00。仅在本地服务运行时执行。</p>
    <button className="primary" disabled={busy || !time || (enabled === original.enabled && time === original.time)}>保存设置</button>
  </form>
}

export function Manage({ app, busy, toggle, schedule, reload }: {
  app: AppState
  busy: boolean
  toggle: (symbol: string, add: boolean) => Promise<boolean>
  schedule: (schedule: Schedule) => Promise<boolean>
  reload: () => void
}) {
  const [deleting, setDeleting] = useState<Security | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [confirmError, setConfirmError] = useState(false)
  return <>
    <div className="page-title"><h1>持仓与定时</h1><p>按持仓匹配资料，同一行业的公共数据共享采集。</p></div>
    <div className="reading-grid settings">
      <section className="sheet holdings">
        <div className="section-head"><h2><Layers3 size={19}/>管理持仓</h2><small>已添加 {app.holdings.length} / {app.catalog.length} 只</small></div>
        <ul>{app.catalog.map(h => {
          const included = app.holdings.some(i => i.symbol === h.symbol)
          return <li key={h.symbol}>
            <span className={'exchange ' + (h.symbol.endsWith('.HK') ? 'hk' : '')}>{h.symbol.endsWith('.HK') ? '港' : h.symbol.endsWith('.SZ') ? '深' : '沪'}</span>
            <div><strong>{h.name}</strong><span>{h.symbol}</span></div>
            {included ? <button aria-label={'移除' + h.name + h.symbol} className="remove" onClick={() => { setDeleting(h); setConfirmError(false) }} disabled={busy}>
                <Check size={15}/>已添加<span> · 移除</span>
              </button> : <button className="secondary" aria-label={'添加' + h.name + h.symbol} onClick={() => void toggle(h.symbol,true)} disabled={busy}><Plus size={15}/>添加</button>}
          </li>
        })}</ul>
      </section>
      <ScheduleForm key={String(app.schedule.enabled) + app.schedule.time} original={app.schedule} save={schedule} busy={busy} />
    </div>
    <section className="sheet feeds">
      <div className="section-head">
        <h2><Database size={18}/>数据源 <span className="count">{app.sources.length}</span></h2>
        <button className="link" onClick={reload} disabled={busy}><RefreshCw size={14}/>刷新状态</button>
      </div>
      {app.sources.length ? <>
        <p className="muted note">根据各来源的预计更新频率分别采集。展开一行可查看周期依据和异常说明，时间均为北京时间。</p>
        <div className="feed-row headings"><span>来源与覆盖范围</span><span>检查间隔</span><span>上次成功</span><span>下次检查</span><span>状态</span></div>
        {app.sources.map(s => <details key={s.id}>
          <summary className="feed-row">
            <span className="feed-name">{s.name}<small>{s.scope}</small></span>
            <span>{formatInterval(s.intervalMinutes)}</span>
            <span className="desktop-time">{when(s.lastSuccessAt)}</span>
            <span className="desktop-time">{when(s.nextRunAt)}</span>
            <span className={'source-state ' + s.state}>{stateNames[s.state]}</span>
            <ChevronDown size={15}/>
          </summary>
          <div className="feed-note"><span className="mobile-time">上次成功 {when(s.lastSuccessAt)}　下次检查 {when(s.nextRunAt)}</span>{s.reason}</div>
        </details>)}
      </> : <p className="muted">添加持仓后会在这里显示采集计划。</p>}
    </section>
    {deleting && <Modal title="移除持仓" close={() => setDeleting(null)}>
      <p>要从关注范围移除 {deleting.name}（{deleting.symbol}）吗？已有日报将保留。</p>
      {confirmError && <p role="alert">移除未完成，请稍后重试。</p>}
      <div className="button-row">
        <button className="secondary" disabled={waiting} onClick={() => setDeleting(null)}>取消</button>
        <button className="primary" disabled={waiting || busy} onClick={async () => {
          setWaiting(true)
          const ok = await toggle(deleting.symbol,false)
          setWaiting(false)
          if (ok) setDeleting(null)
          else setConfirmError(true)
        }}>确认移除</button>
      </div>
    </Modal>}
  </>
}

export function ArchivePage({ reports, open, latest }: {
  reports: AppState['reports']; open: (id:string) => void; latest: () => void
}) {
  return <>
    <div className="page-title"><h1>历史日报</h1><p>共 {reports.length} 期，同日重新生成会更新当期内容。</p></div>
    <div className="sheet archive">
      {!reports.length && <div className="empty"><Archive size={34}/><h2>暂无日报</h2><button className="link" onClick={latest}>前往研究日报<ArrowRight size={14}/></button></div>}
      {reports.map(r => <button key={r.id} className="archive-item" onClick={() => open(r.id)}>
        <span className="archive-date">{r.date}</span>
        <span className="archive-title">{r.headline}</span>
        <small>{r.mode === 'demo' ? '模拟 · ' : ''}{when(r.createdAt, 'time')}</small>
        <ArrowRight size={18}/>
      </button>)}
    </div>
  </>
}
