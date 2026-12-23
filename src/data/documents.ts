import type {DatabaseSync} from 'node:sqlite'
import type {CollectionTask, Material} from './model.ts'
import type {Evidence} from '../contracts.ts'
import {extractFiling} from './pdf.ts'
import {extractPolicy} from './policy.ts'

type Reader = (row:Material,signal:AbortSignal) => Promise<Material>

// 更新同一证券或同一主题时复用已保存的正文。新文件、变更后的标题或日期立即重读。
export async function processDocuments(db:DatabaseSync, task:CollectionTask, rows:Material[], now:number,
  read:Reader = task.need.dataset==='filing' ? extractFiling : extractPolicy): Promise<Material[]> {
  if (!rows.length) return []
  const previous = new Map<string,Evidence>()
  for (const item of db.prepare('SELECT content FROM data_items WHERE task=? AND current=1').all(task.id)) {
    const e = JSON.parse(String(item.content)) as Evidence
    if (e.body && e.url) previous.set(e.url, e)
  }
  const signal = AbortSignal.timeout(25_000)
  const lifetime = task.need.dataset === 'filing' ? 7 * 86_400_000 : 86_400_000
  return Promise.all(rows.map(async row => {
    if (row.body) return {...row,body:{...row.body,extractedAt:row.body.extractedAt ?? new Date(now).toISOString()}}
    if (!row.url) return row
    const old = previous.get(row.url)
    const title = (s:string) => s.replace(/^背景文件\s*·\s*/, '')
    if (old?.body && title(old.title) === title(row.title) && old.publishedAt === row.publishedAt &&
        now - Date.parse(old.body.extractedAt ?? old.fetchedAt) < lifetime) {
      return {...row, title:old.title, text:old.text, body:old.body}
    }
    // 一篇链接失败不影响其他文章，也绝不把索引标为已读正文。
    try {
      const enriched = await read(row,signal)
      if (enriched.body?.text.trim() && enriched.text.trim()) {
        return {...enriched,body:{...enriched.body,extractedAt:new Date(now).toISOString()}}
      }
    } catch { /* 保留原始索引，下个周期重新尝试 */ }
    return row
  }))
}
