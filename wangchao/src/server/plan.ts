import type { DatabaseSync } from 'node:sqlite'
import type { SourceStatus } from '../contracts.ts'
import { completeJSON, modelEnabled } from './model.ts'

export type Complete = (system: string, user: string) => Promise<unknown>

export async function planIntervals(
  db: DatabaseSync, sources: SourceStatus[], apply: (id:string, minutes:number, reason:string) => void,
  complete: Complete | undefined = modelEnabled() && process.env.WC_CADENCE_AI !== '0' ? completeJSON : undefined
) {
  if (!complete || !sources.length) return
  // 同类来源共用一次评估。输入不含用户身份、持仓明细或原始快讯。
  const seen = db.prepare('SELECT 1 FROM app_cadence WHERE id=?')
  const pending = sources.filter(source => !seen.get(source.id) && source.state !== 'unsupported')
  if (!pending.length) return
  const names = [...new Set(pending.map(s => s.name))]
  const describe = names.map((name,index) => ({
    index, name, estimateMinutes:pending.find(s => s.name === name)?.intervalMinutes,
  }))
  let recommendations: unknown[] = []
  try {
    const answer = await complete(
      '为长期持仓日报估计各数据来源平均多久发布有意义的新信息，给出合理轮询间隔。' +
      '低频优先，行情不做逐笔，不能宣称实测。每个来源按 index 返回 JSON {"items":[{"index":0,"minutes":360,"reason":"简短中文理由"}]}。',
      JSON.stringify(describe),
    )
    if (answer && typeof answer === 'object' && 'items' in answer && Array.isArray(answer.items)) {
      recommendations = answer.items
    }
  } catch { /* 保留本地估算。本批不会在下一分钟反复扣费。 */ }
  for (const s of pending) {
    let accepted = false
    const i = names.indexOf(s.name)
    for (const r of recommendations) {
      if (!r || typeof r !== 'object') continue
      const item = r as Record<string, unknown>
      if (item.index !== i || typeof item.minutes !== 'number' || !Number.isFinite(item.minutes)
          || item.minutes < 1 || typeof item.reason !== 'string' || !item.reason.trim()) continue
      apply(s.id, Math.round(item.minutes), item.reason.trim().slice(0,70))
      accepted = true
      break
    }
    db.prepare('INSERT OR IGNORE INTO app_cadence(id,estimated) VALUES(?,?)').run(s.id, Number(accepted))
  }
}
