import React, { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Building2, ChartNoAxesCombined, Landmark, MessagesSquare, Search, X } from 'lucide-react'
import type { Action, Evidence, Message } from '../contracts.ts'

export const roles = {
  business: { label: '商业情报', icon: Search },
  editor: { label: '主编', icon: Building2 },
  macro: { label: '宏观政策', icon: Landmark },
  fundamental: { label: '企业基本面', icon: Building2 },
  market: { label: '盘面', icon: ChartNoAxesCombined },
  sentiment: { label: '舆情', icon: MessagesSquare },
  search: { label: '情报研究员', icon: Search },
}
export const actionNames: Record<Action, string> = {
  SUPPORT: '补充证据', CHALLENGE: '提出质疑', ASK: '提问', INVITE: '邀请',
  SEARCH: '委托调查', REVISE: '修订判断', AGREE: '认同', PASS: '暂无补充',
}
export const kindNames: Record<Evidence['kind'], string> = {
  policy: '政策', filing: '公告', quote: '行情', industry: '行业', community: '讨论', news: '新闻',
}

const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const stamp = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const calendar = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
export function when(value: string | null, format: 'calendar' | 'time' | 'stamp' = 'stamp') {
  if (!value) return '—'
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf())) return '—'
  if (format === 'calendar') return calendar.format(date).replace('日', '日 · ')
  return (format === 'time' ? clock : stamp).format(date)
}

export function RoleIcon({ role, small = false }: { role: Message['role']; small?: boolean }) {
  const Icon = roles[role].icon
  return <span className={'role-mark ' + role + (small ? ' mini' : '')} title={roles[role].label}><Icon size={small ? 17 : 20} strokeWidth={1.75}/></span>
}

export function Modal({ title, close, drawer = false, variant, children }: {
  title: string; close: () => void; drawer?: boolean; variant?:'source'|'meeting'|'artifact'; children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return createPortal(
    <dialog ref={ref} aria-labelledby={id} className={drawer ? 'drawer' : variant ? 'modal '+variant+'-modal' : 'modal'}
      onCancel={e => { e.preventDefault(); close() }}
      onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div className="dialog-content">
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button className="icon-btn" aria-label="关闭" onClick={close}><X size={19}/></button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>, document.body,
  )
}
