import type { Report, Role } from '../contracts.ts'
const role: Record<Role,string> = {macro:'宏观政策',fundamental:'企业基本面',market:'盘面',sentiment:'舆情'}
const plain = (s:string) => s.replace(/[<>]/g,c => c === '<' ? '＜':'＞').replace(/([\\\[\]`*_])/g,'\\$1')
export function markdown(r: Report) {
  const lines = [
    '# 望潮 · ' + r.date + ' 研究日报', '',
    r.mode === 'demo' ? '> 演示数据，事件与数字均为虚构。' : '> 仅供研究。请核对原始材料和数据时间。',
    '',r.holdings.map(h=>h.name+'（'+h.symbol+'）').join(' · '),'',
    '## '+plain(r.headline),'',...(r.originalHeadline?['> 编辑改题，原题为《'+plain(r.originalHeadline)+'》。','']:[]),plain(r.brief)+(r.leadEvidenceIds??[]).map(id=>' 〔'+(r.evidence.findIndex(e=>e.id===id)+1)+'〕').join(''),'',
  ]
  for(const p of r.insights??[]){
    const refs=p.evidenceIds.map(id=>r.evidence.findIndex(e=>e.id===id)+1).filter(Boolean)
    const links=refs.map(n=>{
      const url=r.evidence[n-1].url
      return url&&/^https:\/\//.test(url)&&!/[<>\s]/.test(url)?' [〔'+n+'〕](<'+url+'>)':' 〔'+n+'〕'
    })
    lines.push(plain([p.fact,p.reading,p.caveat].filter(Boolean).join(''))+links.join(''),'')
  }
  for(const b of r.bridges??[]){
    const i=r.evidence.findIndex(e=>e.id===b.id)
    lines.push('### '+plain(r.evidence[i].title)+' · 销量拆解','',
      '| 销量（辆） | 上年同月 | 本月 | 同比增减 |','| --- | ---: | ---: | ---: |',
      ...b.rows.map(x=>'| '+x.label+' | '+x.prior+' | '+x.current+' | '+(x.delta>0?'+':'')+x.delta+' |'),'',
      '单月同比 '+b.yoy+'%　年内累计同比 '+b.cumulative+'%　按销量列复算，参考材料 '+(i+1),'')
  }
  if (r.watch.length) lines.push('<details><summary>下一步验证</summary>','',...r.watch.map(item=>plain(item)),'','</details>','')
  lines.push('<details><summary>分析师附注</summary>','')
  for (const s of r.sections) {
    const refs = s.evidenceIds.map(id=>r.evidence.findIndex(e=>e.id===id)+1).filter(Boolean)
    const text = s.full.startsWith(s.summary) ? s.full : s.summary+'\n\n'+s.full
    lines.push('### '+role[s.role]+' · '+plain(s.title),'',plain(text),'')
    if (refs.length) lines.push('参考材料 '+refs.join('、'),'')
  }
  lines.push('</details>','')
  if(r.researchLog?.length){
    lines.push('<details><summary>专家检索记录</summary>','')
    for(const row of r.researchLog){
      const refs=row.ids.map(id=>r.evidence.findIndex(e=>e.id===id)+1).filter(Boolean)
      lines.push('**'+role[row.role]+'**　'+plain(row.purpose),'',plain(row.query||'未发起搜索')+'　'+plain(row.status)+(refs.length?'　参考材料 '+refs.join('、'):''),'')
    }
    lines.push('</details>','')
  }
  lines.push('## 参考材料','')
  for (const [i,e] of r.evidence.entries()) {
    const title = plain(e.title.replace(/\s+/g,' '))
    const link = e.url && /^https?:\/\//.test(e.url) && !/[<>\s]/.test(e.url) ?
      '[' + title + '](<' + e.url + '>)' : title
    lines.push((i+1) + '. ' + plain(e.source) + ' · ' + link + ' · ' + plain(e.publishedAt))
  }
  lines.push('',...r.warnings.map(w=>'> ' + plain(w)),'',
    '生成方式 · '+({rules:'本地规则',llm:'模型研究',mixed:'模型与规则结合'}[r.engine]),'')
  if(r.usage) {
    const u=r.usage
    if(u.thinkingCalls)lines.push('高强度思考请求 '+u.thinkingCalls+' 次，确认返回推理 '+(u.thinkingConfirmed??0)+' 次。'+(u.reasoningTokens==null?'':'推理 '+u.reasoningTokens+' tokens，计入输出。'),'')
    lines.push('模型 '+u.modelCalls+' 次，联网补查 '+u.searchCalls+' 次。输入 '+u.input+'，输出 '+u.output+' tokens。'+
      (u.estimate===null?'未能估价。':'按旧版预算单价估算约 ¥'+u.estimate.toFixed(4)+'，以实际账单为准。'),'')
  }
  return lines.join('\n')
}

// Titles and paragraphs only. Analyst notes and program-generated tables are
// intentionally available in the cited Markdown export, not in this file.
export function manuscript(r:Report){
  if(r.author!=='model')throw Error('该期没有可下载的模型原稿')
  return [r.originalHeadline??r.headline,r.brief,...(r.insights??[]).map(p=>p.fact)].join('\n\n')+'\n'
}
