import React,{useState} from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {FileText,ChevronRight} from 'lucide-react'
import {names,audiences,type Artifact,type Audience,type Topic} from '../studio.ts'
import {Modal,when} from './Shared.tsx'

export type Cite=(id:string,context?:string)=>void
export type Review=(a:Artifact,who:Audience)=>void

export function Inline({text,ids,cite}:{text:string;ids?:string[];cite:Cite}){
  return text.split(/(\[\d+\])/g).map((part,i)=>{
    const id=ids?.[Number(part.slice(1,-1))-1]
    return id&&/^\[\d+\]$/.test(part)?<button key={i} className="inline-source" onClick={()=>cite(id,text)}>{part}</button>:part
  })
}
export function Card({item,open,review}:{item:Artifact;open:()=>void;review?:Review}){
  return <div className="lab-card">
    <button onClick={open} aria-haspopup="dialog">
      <FileText size={19}/><span><strong>{item.title}</strong><small>{names[item.author]} · V{item.version} {item.evidenceIds.length?' · '+item.evidenceIds.length+' 份依据':''}</small></span>
      <ChevronRight size={16}/>
    </button>
    {review&&<button className="link" onClick={()=>review(item,'team')}>邀请团队复核</button>}
  </div>
}

function Article({item,topic,cite,other}:{item:Artifact;topic:Topic;cite:Cite;other?:Artifact}){
  const cleanLine=(s:string)=>s.replace(/\[\d+\]/g,'').trim()
  const original=new Set(other?.markdown.split('\n').map(cleanLine))
  const lines=item.markdown.split('\n')
  const changed=(line?:number)=>other&&line&&!original.has(cleanLine(lines[line-1]??''))?'changed':undefined
  const rates=item.chart??[]
  const limit=Math.max(1,...rates.map(r=>Math.abs(r.percent)))
  const signed=rates.some(r=>r.percent<0)
  return <article className="lab-article">
    <small>V{item.version}　{names[item.author]}　{when(item.createdAt)}</small>
    <h3>{item.title}</h3>
    <p className="revision-note">{item.revision}</p>
    {item.check&&<details className="lab-check">
      <summary>{item.check.corrected?'修订后 · ':''}{item.check.facts?.length?'已核对 '+item.check.facts.length+' 项事实依据':item.check.calculations.length?'算式已验算':'逻辑核对说明'}{item.check.calculations.length?' · '+item.check.calculations.length+' 项验算':''}</summary>
      <p>{item.check.note}</p>
      {item.check.facts?.map((f,i)=><button key={i} className="checked-source" onClick={()=>cite(item.evidenceIds[f.source-1],f.claim)}>[{f.source}] {f.claim}</button>)}
      {item.study?.open.map((q,i)=><p key={i}>待核实 · {q}</p>)}
      {item.check.calculations.map((c,i)=><div key={i}><span>{c.label}</span><code>{c.expression} ≈ {c.result}</code></div>)}
      <small>仅覆盖列出的项目。点击事实依据可查看原文。</small>
    </details>}
    <div className="lab-body">
      <Markdown remarkPlugins={[gfm]} skipHtml components={{
        img:()=>null,
        tr:({node,children})=><tr className={changed(node?.position?.start.line)}>{children}</tr>,
        p:({node,children})=><p className={changed(node?.position?.start.line)}>{children}</p>,
        a:({href,children})=>{
          const n=Number(href?.match(/^#ref-(\d+)$/)?.[1])
          const id=item.evidenceIds[n-1]
          return id?<button className="inline-source" onClick={()=>cite(id,item.markdown)}>[{n}]</button>:<>{children}</>
        },
        table:({children})=><div className="lab-table"><table>{children}</table></div>,
      }}>{item.markdown.replace(/\[E\d+\s+(第\s*\d+\s*页)\]/g,(_,p)=>'（'+p+'）'+(item.evidenceIds.length===1?'[1]':'')).replace(/\[(\d+)\](?!\()/g,'[$1](#ref-$1)')}</Markdown>
    </div>
    {rates.length>1&&<figure className="lab-graph">{rates.map((r,i)=><div key={i}>
      <span>{r.label}</span><div className={'change-track'+(signed?'':' unsigned')}><i className={r.percent<0?'loss':''}
        style={{width:Math.abs(r.percent)*(signed?50:100)/limit+'%',[r.percent<0?'right':'left']:signed?'50%':0}}/></div><b>{r.percent}%</b>
    </div>)}</figure>}
    {!!item.evidenceIds.length&&<section className="lab-sources"><h4>原始依据</h4>
      {item.evidenceIds.map((id,i)=><button key={id} onClick={()=>cite(id,item.markdown)}>[{i+1}]　{topic.materials[id]}</button>)}
    </section>}
  </article>
}
export function ArtifactDialog({topic,initial,close,cite,review}:{topic:Topic;initial:Artifact;close:()=>void;cite:Cite;review:Review}){
  const versions=topic.artifacts.filter(a=>initial.series.startsWith('draft')?a.series===initial.series:!a.series.startsWith('draft'))
  const [id,setId]=useState(initial.id)
  const [other,setOther]=useState('')
  const [who,setWho]=useState<Audience>('team')
  const item=versions.find(a=>a.id===id)!
  const compared=versions.find(a=>a.id===other)
  const parent=versions.find(a=>a.id===item.parent)
  return <Modal title={compared?'版本对照':'研究成果'} close={close} variant="artifact">
    <div className="artifact-controls">
      <label>查看 <select value={id} onChange={e=>{setId(e.target.value);setOther('')}}>
        {versions.map(v=><option value={v.id} key={v.id}>V{v.version} · {v.scenario?'情景':names[v.author]}</option>)}
      </select></label>
      {versions.length>1&&<label>对照 <select value={other} onChange={e=>setOther(e.target.value)}>
        <option value="">选择版本</option>
        {versions.filter(v=>v.id!==id).map(v=><option value={v.id} key={v.id}>V{v.version} · {v.scenario?'情景':names[v.author]}</option>)}
      </select></label>}
      {parent&&!other&&<button className="link" onClick={()=>setOther(parent.id)}>与 V{parent.version} 对比</button>}
    </div>
    {compared&&<p className="compare-hint">底色标出另一版中没有的段落和表格行。</p>}
    <div className={compared?'lab-compare':''}>
      {compared&&<Article item={compared} other={item} topic={topic} cite={cite}/>}
      <Article item={item} other={compared} topic={topic} cite={cite}/>
    </div>
    {versions.length>1&&<details className="lab-history"><summary>修订记录 · {versions.length} 版</summary>
      {[...versions].reverse().map(v=><button key={v.id} onClick={()=>{setId(v.id);setOther('')}}>
        <b>V{v.version}</b> {v.parent&&'基于 V'+versions.find(x=>x.id===v.parent)?.version+' · '}{names[v.author]}　{when(v.createdAt)}<br/>{v.revision}
      </button>)}
    </details>}
    <div className="artifact-controls invite">
      <select aria-label="邀请谁复核" value={who===item.author?'team':who} onChange={e=>setWho(e.target.value as Audience)}>
        {audiences.filter(a=>a!==item.author).map(a=><option key={a} value={a}>{names[a]}</option>)}
      </select>
      <button className="primary" onClick={()=>review(item,who===item.author?'team':who)}>邀请复核 V{item.version}</button>
    </div>
  </Modal>
}
