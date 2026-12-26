import React,{useRef,useState} from 'react'
import {ArrowUp,AtSign,Paperclip,Square,X,FileText,LoaderCircle,ChevronDown} from 'lucide-react'
import {audiences,mentioned,names,stripMentions,hasQuestion,type Audience,type Artifact} from '../studio.ts'
import {request} from './request.ts'
import {Modal} from './Shared.tsx'

export type FileTextInput={name:string;content:string;note?:string}
export type Draft={text:string;audience:Audience;review?:Artifact;replyTo?:number;quote?:string;file?:FileTextInput}
const guidance={team:'主编分工，专家按需调查与复核',business:'核实消息、供应链与竞争对手动向',macro:'解读政策适用范围与影响路径',fundamental:'对比财务表现、拆解假设与测算',editor:'综合已有材料，梳理结论和分歧'}
export function Composer({draft,set,send,busy,stop,working,available,home,demo,focusKey}:{
  draft:Draft;set:React.Dispatch<React.SetStateAction<Draft>>;send:()=>void;busy:boolean;stop?:()=>void;working?:boolean;available:boolean;home?:boolean;demo:boolean;focusKey:number
}){
  const file=useRef<HTMLInputElement>(null)
  const field=useRef<HTMLTextAreaElement>(null)
  const [reading,setReading]=useState(false)
  const [edit,setEdit]=useState(false)
  const [error,setError]=useState('')
  const [menu,setMenu]=useState<number>()
  const [active,setActive]=useState(0)
  const [fragment,setFragment]=useState('')
  const {text,audience,review}=draft
  React.useEffect(()=>{if(focusKey)field.current?.focus()},[focusKey])
  const mentions=mentioned(text)
  const who=mentions.length===1?mentions[0]:mentions.length?'team':audience
  const choices=audiences.filter(a=>names[a].includes(fragment))
  function update(text:string,caret:number){
    const m=/[@＠][\u4e00-\u9fa5]{0,6}$/.exec(text.slice(0,caret))
    const partial=m?.[0].slice(1)??''
    setFragment(partial)
    setMenu(m&&!mentioned(m[0]).length&&audiences.some(a=>names[a].includes(partial))?m.index:undefined)
    setActive(0)
    set(d=>({...d,text}))
  }
  function choose(a:Audience){
    const end=field.current?.selectionEnd??text.length
    const before=text.slice(0,menu)+'@'+names[a]+' '
    set(d=>({...d,text:before+text.slice(end),audience:a}))
    setMenu(undefined)
    requestAnimationFrame(()=>{field.current?.focus();field.current?.setSelectionRange(before.length,before.length)})
  }
  async function upload(f:File){
    setError('')
    setReading(true)
    try{
      if(f.size>2800000)throw Error('请选择 2.8 MB 以内的附件。')
      let result:{content:string;note?:string}
      if(/\.(txt|md|csv)$/i.test(f.name)){
        result={content:await f.text()}
        if(result.content.length>80000)throw Error('文本超过 8 万字，请截取相关部分。')
      }else{
        const data=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader()
          reader.onload=()=>resolve(String(reader.result).split(',')[1])
          reader.onerror=()=>reject(Error('文件读取失败'))
          reader.readAsDataURL(f)
        })
        result=await request('extract','POST',{data})
      }
      if(!result.content.trim())throw Error('附件中没有可读内容。')
      set(d=>({...d,file:{name:f.name,...result}}))
      setEdit(true)
    }catch(e){setError((e as Error).message)}finally{setReading(false)}
  }
  const disabled=busy||reading||!available||!hasQuestion(text)||!!draft.file&&!draft.file.content.trim()
  function submit(){if(!disabled){setMenu(undefined);send()}}
  return <div className={'composer-wrap'+(home?' home-compose':'')}>
    {home&&<div className="lab-people" role="group" aria-label="选择研究成员">
      {audiences.map(a=><button key={a} aria-pressed={who===a} onClick={()=>set(d=>({...d,audience:a,text:stripMentions(d.text)}))}>{names[a].replace('专家','')}</button>)}
    </div>}
    <div className="composer">
      {draft.quote&&<div className="draft-file"><span className="draft-context">{draft.quote}</span>
        <button aria-label="取消引用" onClick={()=>set(d=>({...d,quote:undefined,replyTo:undefined}))}><X size={15}/></button></div>}
      {review&&<div className="draft-file">复核《{review.title}》V{review.version}<button aria-label="取消复核" onClick={()=>set(d=>({...d,review:undefined,quote:undefined,text:d.text.startsWith('请复核这份成果的关键假设')?'':d.text}))}><X size={15}/></button></div>}
      {draft.file&&<div className="draft-file"><button onClick={()=>setEdit(true)}><FileText size={15}/>{draft.file.name}</button><button aria-label="移除附件" onClick={()=>set(d=>({...d,file:undefined}))}><X size={15}/></button></div>}
      {error&&<p role="alert">{error}</p>}
      <textarea aria-label="研究问题" ref={field} maxLength={8000} placeholder={working?'随时补充材料，或告诉团队要改变哪些条件…':home?'输入问题、粘贴新闻链接，或 @ 一位专家…':'继续提问、修改假设，或 @ 其他专家…'}
        rows={home?4:2} value={text} disabled={busy}
        onChange={e=>update(e.target.value,e.target.selectionStart)}
        onBlur={e=>{if(!e.relatedTarget?.closest('.mention-menu'))setMenu(undefined)}} onClick={()=>setMenu(undefined)}
        onPaste={e=>{const f=e.clipboardData.files[0];if(f&&!reading){e.preventDefault();void upload(f)}}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||e.keyCode===229)return
          if(menu!==undefined){
            if(e.key==='Escape'){setMenu(undefined);return}
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActive((active+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length);return}
            if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();choose(choices[active]);return}
          }
          if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit()}
        }}/>
      {menu!==undefined&&<div className="mention-menu" onMouseDown={e=>e.preventDefault()}>{choices.map((a,i)=><button key={a} className={i===active?'active':''} onClick={()=>choose(a)}>{names[a]}</button>)}</div>}
      <div className="composer-actions">
        <input type="file" hidden ref={file} accept=".pdf,.csv,.md,.txt,.png,.jpeg,.jpg" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=''}}/>
        <button className="icon-btn" aria-label="添加附件" title="支持截图、PDF、TXT、Markdown、CSV，最大 2.8 MB" disabled={reading||busy} onClick={()=>file.current?.click()}>{reading?<LoaderCircle className="spin" size={18}/>:<Paperclip size={18}/>}</button>
        <button className="icon-btn" aria-label="提及专家" onClick={()=>{
          const n=field.current?.selectionStart??text.length
          update(text.slice(0,n)+'@'+text.slice(n),n+1)
          field.current?.focus()
          requestAnimationFrame(()=>field.current?.setSelectionRange(n+1,n+1))
        }}><AtSign size={18}/></button>
        {home?<small>{guidance[who]}</small>:<label className="lab-select">{names[who]}<ChevronDown size={13}/>
          <select aria-label="研究成员" value={who} onChange={e=>set(d=>({...d,audience:e.target.value as Audience,text:stripMentions(d.text)}))}>
            {audiences.map(a=><option key={a} value={a}>{names[a]}</option>)}
          </select></label>}
        {working&&<button className="lab-stop" onClick={stop} disabled={busy}><Square size={11}/>停止</button>}
        <button className="primary" onClick={submit} disabled={disabled} aria-label={home?'开始研究':'发送'}>
          {busy?<LoaderCircle className="spin" size={16}/>:<ArrowUp size={17}/>}
          {home?(who==='team'?'团队研究':'单独研究'):working?'补充':'发送'}
        </button>
      </div>
    </div>
    {(home||!available)&&<small className="lab-hint">{demo?'离线演示使用虚构案例和情景算例，无法查询真实公司。':available?'问题、公司名单和附件文字会发给配置的模型。联网研究会消耗 API 额度。':'请启用模型后再发起研究。'}</small>}
    {edit&&draft.file&&<Modal title={draft.file.name} close={()=>setEdit(false)} variant="source">
      <p>{draft.file.note} 可直接修改，研究时只提交下面的文字。</p>
      <textarea className="lab-file-edit" aria-label="附件文字" value={draft.file.content} maxLength={80000} onChange={e=>set(d=>({...d,file:{...d.file!,content:e.target.value}}))}/>
      <div className="source-footer"><button className="link" onClick={()=>{set(d=>({...d,file:undefined}));setEdit(false)}}>移除附件</button>
        <button className="primary" disabled={!draft.file.content.trim()} onClick={()=>setEdit(false)}>完成核对</button></div>
    </Modal>}
  </div>
}
