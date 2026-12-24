import {articleGroups,citedSources,emptyChapter,type Report,type Role} from '../contracts.ts'

const roles:Record<Role|'editor'|'search',string>={business:'商业情报',editor:'主编',macro:'宏观政策',fundamental:'企业基本面',market:'盘面',sentiment:'舆情',search:'检索'}
const plain=(s:string)=>s.replace(/[<>]/g,c=>c==='<'?'＜':'＞').replace(/([\\\[\]`*_])/g,'\\$1')
const safe=(url?:string)=>url&&/^https:\/\//.test(url)&&!/[<>\s]/.test(url)?url:undefined

export function markdown(r:Report){
  const index=new Map(r.evidence.map((e,i)=>[e.id,i]))
  function links(ids:string[]){
    return [...new Set(ids)].map(id=>{
      const i=index.get(id)
      if(i===undefined)return ''
      const url=safe(r.evidence[i].url)
      const label='['+(i+1)+']'
      return url?label+'(<'+url+'>)':label
    }).join('')
  }
  const lines=['# '+plain(r.headline),'','望潮 · '+r.date+' 研究日报','',
    r.mode==='demo'?'> 演示数据，事件与数字均为虚构。':'> 仅供研究，请核对原始材料和数据时间。','',
    r.holdings.map(h=>(h.group==='watch'?'关注 · ':'持有 · ')+plain(h.name)+(h.symbol.startsWith('@')?'':'（'+plain(h.symbol)+'）')).join(' · '),'',
    '## 今日摘要','',plain(r.brief)+' '+links(r.leadEvidenceIds??[]),'']
  for(const group of articleGroups(r.insights??[])){
    if(group.heading)lines.push('## '+group.heading,'')
    if(!group.items.length&&group.heading)lines.push(emptyChapter,'')
    for(const p of group.items){
      if(p.title)lines.push('### '+plain(p.title),'')
      lines.push(plain([p.fact,p.reading,p.caveat].filter(Boolean).join(''))+' '+links(p.evidenceIds),'')
      if(p.rates?.length)lines.push(...p.rates.map(rate=>'- '+plain(rate.label)+'　'+rate.percent+'% '+links(rate.evidenceIds)),'')
    }
  }
  function fold(title:string,content:string[]){
    if(content.length)lines.push('<details><summary>'+title+'</summary>','',...content,'','</details>','')
  }
  const cited=citedSources(r)
  fold('消息来源与引用 · '+cited.length,cited.map(e=>{
    const url=safe(e.url)
    const title=plain(e.title.replace(/\s+/g,' '))
    return '- ['+(index.get(e.id)!+1)+'] '+(url?'['+title+'](<'+url+'>)':title)+' · '+plain(e.source)+' · '+plain(e.publishedAt)
  }))
  fold('专家完整报告',r.sections.flatMap(s=>['### '+roles[s.role]+' · '+plain(s.title),'',plain(s.summary),'',plain(s.full)+' '+links(s.evidenceIds),'']))
  fold('群聊与修订',r.messages.flatMap(m=>['**'+m.id+' · '+roles[m.role]+'** '+(m.target?'→ '+roles[m.target]:'')+
    (m.triggerIds?.length?' 回应 '+m.triggerIds.join('、'):'')+' '+(m.action??'独立研究'),'',
    plain(m.summary),'',plain(m.full)+' '+links(m.evidenceIds),'']))
  fold('检索与阅读记录',(r.researchLog??[]).flatMap(log=>['**'+roles[log.role]+'**　'+plain(log.purpose),'',
    plain(log.query)+'　'+plain(log.status)+' '+links(log.ids),'']))
  fold('复核提示',r.warnings.map(w=>plain(w)))
  return lines.join('\n')
}

export function manuscript(r:Report){
  if(r.author!=='model')throw Error('该期没有可下载的模型原稿')
  const groups=articleGroups(r.insights??[])
  const structured=!!groups[0].heading
  return [r.originalHeadline??r.headline,...(structured?['今日摘要']:[]),r.brief,
    ...groups.flatMap(g=>[g.heading,...g.items.flatMap(p=>[p.title,p.fact])])].filter(Boolean).join('\n\n')+'\n'
}
