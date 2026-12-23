import type { Report, Role } from '../contracts.ts'
const role: Record<Role,string> = {macro:'宏观政策',fundamental:'企业基本面',market:'盘面',sentiment:'舆情'}
const plain = (s:string) => s.replace(/[<>]/g,c => c === '<' ? '＜':'＞').replace(/([\\\[\]`*_])/g,'\\$1')
export function markdown(r: Report) {
  const lines = [
    '# 望潮 · ' + r.date + ' 研究日报', '',
    r.mode === 'demo' ? '> 演示数据，事件与数字均为虚构。' : '> 仅供研究。请核对原始材料和数据时间。',
    '',r.holdings.map(h=>h.name+'（'+h.symbol+'）').join(' · '),'',
    '## '+plain(r.headline),'',plain(r.brief),'',
  ]
  for (const s of r.sections) {
    const refs = s.evidenceIds.map(id=>r.evidence.findIndex(e=>e.id===id)+1).filter(Boolean)
    const text = s.full.startsWith(s.summary) ? s.full : s.summary+'\n\n'+s.full
    lines.push('### '+role[s.role]+' · '+plain(s.title),'',plain(text),'')
    if (refs.length) lines.push('参考材料 '+refs.join('、'),'')
  }
  if (r.watch.length) lines.push('## 后续关注','',...r.watch.map(item=>'- '+plain(item)),'')
  lines.push('## 参考材料','')
  for (const [i,e] of r.evidence.entries()) {
    const title = plain(e.title.replace(/\s+/g,' '))
    const link = e.url && /^https?:\/\//.test(e.url) && !/[<>\s]/.test(e.url) ?
      '[' + title + '](<' + e.url + '>)' : title
    lines.push((i+1) + '. ' + plain(e.source) + ' · ' + link + ' · ' + plain(e.publishedAt))
  }
  lines.push('',...r.warnings.map(w=>'> ' + plain(w)),'',
    '生成方式 · '+({rules:'本地规则',llm:'模型研究',mixed:'模型与规则结合'}[r.engine]),'')
  return lines.join('\n')
}
