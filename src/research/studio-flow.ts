import {experts,type Expert} from '../contracts.ts'
import type {Artifact,Author,Entry,Step,Run} from '../studio.ts'
import {text} from './harness.ts'

export type Task={role:Expert;task:string}
export type Job=Task & {from:Author;steps:Step[];priority:number}
export type Followup={role?:Author;task:string;review?:Artifact;entry?:number;challenge?:boolean;invalid?:boolean}
export const prose=(value:unknown)=>text(value)
export const speech=prose
export function tasks(value:unknown):Task[]{
  if(!Array.isArray(value))return []
  return value.flatMap(j=>j&&experts.includes(j.role)&&typeof j.task==='string'&&j.task.trim()?
    [{role:j.role as Expert,task:prose(j.task)}]:[])
}
// 只忽略礼貌用语和末尾标点，保留地区、否定、时间、符号与单位。
const normal=(s:string)=>s.normalize('NFC').trim().replace(/^(?:麻烦|请|帮我)+/,'').replace(/[。？?！!]+$/,'').trim()
export const similar=(a:string,b:string)=>normal(a)===normal(b)

export function followups(raw:{invites?:unknown;recheck?:unknown},artifacts:Artifact[],entries:Entry[]):Followup[]{
  const result:Followup[]=tasks(raw.invites)
  if(Array.isArray(raw.recheck))for(const r of raw.recheck){
    if(!r||typeof r.reason!=='string'||!r.reason.trim())continue
    const doc=typeof r.output==='string'&&/^A\d+$/.test(r.output)?artifacts[Number(r.output.slice(1))-1]:artifacts.find(a=>a.id===r.output)
    const entry=Number.isSafeInteger(r.entry)?r.entry:undefined
    const target=entry===undefined?undefined:entries[entry]
    const role=target?.author??doc?.author??r.role
    const invalid=(r.output!=null&&!doc)||(r.entry!=null&&!target)||(target&&doc&&target.author!==doc.author)
    const fallback=entries.findLastIndex(e=>e.author===role)
    result.push({role,task:speech(r.reason),challenge:true,invalid,review:doc,entry:entry??(doc?undefined:fallback>=0?fallback:undefined)})
  }
  return result
}

export class Discussion {
  pending:Job[]=[]
  unresolved=new Set<string>()
  private seen=new Map<string,Step>()
  private run:Run
  private cursor=0
  constructor(run:Run){this.run=run}
  add(from:Author,f:Followup,source?:number,kind:Step['kind']='question',basis=''){
    const {role,task,review}=f
    const step:Step={role:role??'editor',task,kind:f.challenge?'challenge':kind,state:'queued',source,
      targetEntry:f.entry,targetVersion:review?.id}
    this.run.steps.push(step)
    if(f.invalid||!role||(role!=='editor'&&!experts.includes(role))){
      step.role='editor'
      this.defer(step,'无法定位，留给主编核对')
      return false
    }
    if(role===from){
      step.state='skipped';step.explanation='原作者可以修订，不能自行发起独立复核'
      return false
    }
    const key=JSON.stringify([role,normal(task),review?.id,f.entry,basis])
    const prev=this.seen.get(key)
    if(prev){
      step.state='merged';step.explanation='相同问题已交办';step.response=prev.response
      if(prev.state==='open')this.unresolved.add(task)
      const same=this.pending.find(j=>j.steps.includes(prev))
      if(same)same.steps.push(step)
      return false
    }
    this.seen.set(key,step)
    if(role==='editor')return true
    const priority=kind==='audit'?3:f.challenge?2:from!=='editor'?1:0
    const pending=this.pending.find(j=>j.role===role)
    if(pending){
      pending.steps.push(step)
      if(!pending.task.split('\n').some(s=>similar(s,task)))pending.task+='\n'+task
      if(pending.priority<priority){pending.priority=priority;pending.from=from}
    }else this.pending.push({role,task,steps:[step],from,priority})
    return true
  }
  plan(jobs:Task[],source?:number,kind:Step['kind']='work'){
    for(const job of jobs)this.add('editor',job,source,kind)
  }
  next():Job|undefined{
    if(!this.pending.length)return
    let job:Job
    if(this.run.strategy==='round-robin'){
      const role=experts[this.cursor++%experts.length]
      const index=this.pending.findIndex(j=>j.role===role)
      if(index<0){
        const task='根据目前的讨论，检查你的专业范围内有无遗漏。'
        const step:Step={role,task,kind:'work',state:'queued',explanation:'固定轮询'}
        this.run.steps.push(step)
        job={role,task,from:'editor',steps:[step],priority:0}
      }else job=this.pending.splice(index,1)[0]
    }else job=this.pending.sort((a,b)=>b.priority-a.priority).shift()!
    for(const s of job.steps)s.state='active'
    return job
  }
  defer(s:Step,reason:string){
    s.state='open';s.explanation=reason;this.unresolved.add(s.task)
  }
  finish(job:Job,response:number|undefined,evidenceIds:string[],reason:string,open=false){
    for(const s of job.steps){
      s.response=response;s.evidenceIds=evidenceIds
      if(open||response===undefined&&s.kind==='challenge')this.defer(s,reason)
      else {s.state=response===undefined?'skipped':'answered';s.explanation=reason}
    }
  }
  stop(reason:string){
    for(const j of this.pending.splice(0))for(const s of j.steps)this.defer(s,reason)
  }
}
