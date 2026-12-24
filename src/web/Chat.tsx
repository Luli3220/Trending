import React,{useEffect,useRef,useState} from 'react'
import {ArrowUp,Check,ChevronRight,FileText,LoaderCircle,MessagesSquare,Plus,Square,Users} from 'lucide-react'
import type {AppState,Chat,ChatScope,ChatSummary,Evidence,Report,Role} from '../contracts.ts'
import {EvidenceDrawer} from './Daily.tsx'
import {RoleIcon,roles,when} from './Shared.tsx'
import './chat.css'

const members:Role[]=['fundamental','macro','market','sentiment']
const skills={fundamental:'销量与经营质量',macro:'政策门槛与影响',market:'行情和同行比较',sentiment:'传闻与市场分歧'}
const names={active:'讨论中',done:'已汇总',stopped:'已停止',error:'未完成'}
const scopes={all:'全部资料',official:'公告与政策原文',filings:'仅公司公告'}
const prompts=['销量增长能证明终端需求回暖吗？','这项政策具体影响哪些产品？','市场传闻中哪些说法有原文支持？']
type Request=<T>(url:string,method?:string,body?:object)=>Promise<T>

export function ChatPage({app,hash,request}:{app:AppState;hash:string;request:Request}){
  const [,path,reportId,pointId]=hash.split('/')
  const id=path==='from'?undefined:path
  const from=path==='from'
  const index=pointId===undefined?undefined:Number(pointId)
  const [room,setRoom]=useState<Chat>()
  const [history,setHistory]=useState<ChatSummary[]>([])
  const [source,setSource]=useState<Report|null>(from?null:app.latest)
  const [question,setQuestion]=useState('')
  const [chosen,setChosen]=useState<Role[]>(['fundamental','macro'])
  const [scope,setScope]=useState<ChatScope>('all')
  const [web,setWeb]=useState(false)
  const [busy,setBusy]=useState(false)
  const [err,setErr]=useState('')
  const [evidence,setEvidence]=useState<Evidence[]>([])
  const [selected,setSelected]=useState<number|null>(null)
  const feed=useRef<HTMLDivElement>(null)
  const pinned=useRef(true)
  const input=useRef<HTMLTextAreaElement>(null)
  const version=useRef(0)
  const active=room?.status==='active'
  const point=index==null?undefined:source?.insights?.[index]
  const title=room?.title||point?.title||(from?source?.headline:'发起投研群聊')
  const reportTitle=room?room.source?.headline:source?.headline
  const date=room?room.source?.date:source?.date

  useEffect(()=>{
    let disposed=false,timer:number|undefined
    const load=async()=>{
      try{
        const data=await request<Chat>('chats/'+id)
        if(disposed)return
        if(data.round>=version.current){
          if(!version.current||data.round>version.current){setChosen(data.participants);setScope(data.scope)}
          version.current=data.round
          setRoom(data)
          setHistory(list=>[data,...list.filter(h=>h.id!==id)])
        }
        if(data.status==='active'||data.round<version.current)timer=window.setTimeout(load,1300)
      }catch(e){
        if(!disposed){setErr((e as Error).message);timer=window.setTimeout(load,5000)}
      }
    }
    request<ChatSummary[]>('chats').then(list=>{if(!disposed)setHistory(list)}).catch(e=>setErr(e.message))
    if(id)void load()
    if(from&&reportId)request<Report>('reports/'+reportId).then(report=>{
      if(disposed)return
      setSource(report)
      const selected=index==null?undefined:report.insights?.[index]
      const subject=selected?.title||report.headline
      setChosen(/传闻|门店|降价|舆情/.test(subject)?['sentiment','fundamental']:
        /股价|行情/.test(subject)?['market','fundamental']:['fundamental','macro'])
      setQuestion('请复核「'+subject+'」。哪些证据支持这个判断？哪些因素可能改变它？')
    }).catch(e=>setErr(e.message))
    return ()=>{disposed=true;clearTimeout(timer)}
  },[id,from,reportId,index,request,room?.round,room?.status])

  useEffect(()=>{
    if(pinned.current&&feed.current)feed.current.scrollTop=feed.current.scrollHeight
  },[room?.posts.length,room?.progress])

  function choose(role:Role){
    setChosen(prev=>prev.includes(role)?prev.filter(r=>r!==role):[...prev,role])
  }
  async function submit(){
    if(!question.trim()||busy||chosen.length<2)return
    setBusy(true);setErr('')
    try{
      const next=await request<{id:string;round:number}>(id?'chats/'+id+'/messages':'chats','POST',{
        question,participants:chosen,scope,web:web&&scope==='all',round:room?.round,
        ...(!id&&source?{reportId:source.id,createdAt:source.createdAt,index}:{})})
      setQuestion('');setWeb(false);pinned.current=true
      if(!id)location.hash='chat/'+next.id
      else{
        version.current=next.round
        const r=await request<Chat>('chats/'+id)
        setRoom(r);setScope(r.scope)
      }
    }catch(e){setErr((e as Error).message)}
    finally{setBusy(false)}
  }
  async function stop(){
    setBusy(true)
    try{
      await request('chats/'+id+'/stop','POST',{})
      setRoom(await request<Chat>('chats/'+id))
    }catch(e){setErr((e as Error).message)}
    finally{setBusy(false)}
  }
  async function inspect(ref:string){
    try{
      const items=await request<Evidence[]>('chats/'+id+'/evidence')
      setEvidence(items);setSelected(items.findIndex(e=>e.id===ref))
    }catch(e){setErr((e as Error).message)}
  }
  const ready=(!id||!!room)&&(!from||!!source&&(index===undefined||!!point))
  return <div className="chats">
    <aside className="chat-side sheet">
      <div className="section-head"><h2><MessagesSquare size={18}/>投研群聊</h2><a className="link" href="#chat"><Plus size={16}/>新讨论</a></div>
      <h4><Users size={15}/>邀请分析师 <small>已选 {chosen.length} 位</small></h4>
      {members.map(role=><button key={role} type="button" className="invite" onClick={()=>choose(role)} aria-pressed={chosen.includes(role)}>
        <RoleIcon role={role} small/><span>{roles[role].label}<small>{skills[role]}</small></span>
        <i>{chosen.includes(role)&&<Check size={13}/>}</i>
      </button>)}
      <p className="note muted">{chosen.length<2?'至少选择两位分析师才能发起群聊。':'成员可随时调整，发送后生效。'}</p>
      <h4>最近的讨论</h4>
      <div className="room-list">{history.map(r=><a key={r.id} href={'#chat/'+r.id} aria-current={id===r.id?'page':undefined}>
        <strong>{r.title}</strong><small>{when(r.updated)} · {names[r.status]}</small></a>)}
        {!history.length&&<small>发起后可在这里继续讨论</small>}
      </div>
    </aside>
    <section className="room sheet">
      <div className="room-header">
        <div className="section-head"><h2>{title}</h2>{room&&<small>第 {room.round} 轮 · {names[room.status]}</small>}</div>
        {reportTitle?<div className="room-source"><FileText size={14}/><span>{date} 日报快照 · {reportTitle}</span>
          {!id&&!from&&<button className="link" onClick={()=>setSource(null)}>移除日报</button>}</div>:
          <div className="room-source"><span>使用当前持仓已采集的材料</span>
            {!id&&app.latest&&!from&&<button className="link" onClick={()=>setSource(app.latest)}>引用最新日报</button>}</div>}
      </div>
      <div className="room-feed" ref={feed} onScroll={e=>{
        const el=e.currentTarget;pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<90
      }}>
        {!room&&!id&&<div className="welcome">
          <div className="room-emblem"><MessagesSquare size={28}/></div>
          <h1>{from?'围绕这条判断展开讨论':'今天想和分析师聊什么？'}</h1>
          <p>{point?.fact||'选择两位或更多分析师。提出问题后，他们会依次发言、复核证据、汇总判断。你可以随时插话。'}</p>
          {!from&&<div className="starters">{prompts.map((q,i)=><button key={q} onClick={()=>{
            setQuestion(q);setChosen(i===1?['macro','fundamental']:['fundamental','sentiment']);input.current?.focus()
          }}>{q}<ChevronRight size={15}/></button>)}</div>}
        </div>}
        {!!id&&!room&&<p>载入讨论中…</p>}
        {room?.posts.map(m=>{
          const user=m.speaker==='user',group=m.speaker==='group'
          if(m.speaker==='system')return <div key={m.id} className="room-note">{m.text}</div>
          return <div key={m.id} className={'post '+(user?'mine':group?'collective':'')}>
            {m.speaker!=='user'&&m.speaker!=='group'&&<RoleIcon role={m.speaker} small/>}
            <div className="post-copy">
              <div className="post-meta"><strong>{m.speaker==='user'?'我':m.speaker==='group'?'本轮结论':roles[m.speaker].label}</strong>
                <small>{when(m.at,'time')} · 第 {m.round} 轮{m.rules?' · 规则整理':''}</small></div>
              <div className="post-body">{m.text}</div>
              {!!m.refs.length&&<div className="citations"><span>依据</span>{m.refs.map((ref,i)=>
                <button key={ref} aria-label={'查看本条依据 '+(i+1)} onClick={()=>void inspect(ref)}>{i+1}</button>)}</div>}
              {m.reason&&<small className="post-reason">{m.reason}</small>}
            </div>
          </div>
        })}
        {active&&<div className="chat-progress" role="status"><LoaderCircle className="spin" size={16}/>{room.progress}…</div>}
        {room?.usage&&!active&&<div className="room-note">本轮模型调用 {room.usage.modelCalls} 次 · 补查 {room.usage.searchCalls} 次
          {room.usage.thinkingConfirmed?' · 思考已验证 '+room.usage.thinkingConfirmed+' 次':''}
          {room.usage.estimate!==null&&room.usage.estimate>0?' · 估算 ¥'+room.usage.estimate.toFixed(4):''}</div>}
      </div>
      <div className="composer">
        {err&&<p role="alert">{err}</p>}
        <div className="compose-controls">
          <select value={scope} aria-label="本轮资料范围" onChange={e=>{setScope(e.target.value as ChatScope);setWeb(false)}}>
            {Object.entries(scopes).map(([k,v])=><option value={k} key={k}>{v}</option>)}
          </select>
          {app.webEnabled&&scope==='all'&&<label><input type="checkbox" checked={web} onChange={e=>setWeb(e.target.checked)}/>本轮联网补查</label>}
          {active&&<button className="link" disabled={busy} onClick={()=>void stop()}><Square size={12}/>停止本轮</button>}
        </div>
        <div className="compose-box">
          <textarea aria-label="讨论问题" ref={input} rows={2} maxLength={600} value={question} onChange={e=>setQuestion(e.target.value)}
            placeholder={active?'补充条件，按新要求重新讨论…':room?'继续追问，或调整研究条件…':'输入研究问题，Enter 发送，Shift + Enter 换行'}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(ready)void submit()}}}/>
          <button className="primary" disabled={busy||!ready||chosen.length<2||!question.trim()} onClick={()=>void submit()}>
            {busy?<LoaderCircle className="spin" size={15}/>:<ArrowUp size={16}/>}{active?'补充条件':room?'发送':'开始讨论'}</button>
        </div>
        <small>{app.modelEnabled?'问题与所选材料会发送给模型，每轮最多 '+(chosen.length+1)+' 次调用。':'规则演示，仅展示已有材料，不调用模型。'}
          {web?'问题将作为公开搜索词发送，请勿填写隐私信息。':'聊天单独保存，不改写日报。'}</small>
      </div>
    </section>
    {selected!==null&&<EvidenceDrawer report={{evidence}} selected={selected} close={()=>setSelected(null)}/>}
  </div>
}
