import {experts,type Expert} from '../contracts.ts'
import type {Artifact,Author} from '../studio.ts'
import {text} from './harness.ts'

export type Task={role:Expert;task:string}
export type Job=Task & {from:Author;replyTo?:number;returning?:boolean}
export type Followup={role:Author;task:string;review?:Artifact}

// 新会话不把工作编号写入模型可见的正文。旧稿中仍可能有这些标记。
export function prose(value:unknown){
  return text(value)
    .replace(/(?:完整|详细)?\s*JSON\s*(?:附后|如下|见附件)[。.]?/gi,'')
    .replace(/(?:复核|修订)?[（(]?V\d+(?:版|校对定稿|定稿)?[）)]?(?=稿|修订|已出|复核|[，。；、：\s]|$)/gi,'')
    .replace(/(?<![A-Za-z0-9])A\d{1,2}(?:[、/和与]A\d{1,2})*(?=的|稿|中|已|第|相应|[，。：、\s]|$)/g,'前稿')
    .replace(/(?<![A-Za-z0-9])E\d+(?:[、/]E\d+)*(?![A-Za-z0-9])/g,'原始资料')
    .replace(/^[\s：，、。]+/,'').trim()
}
export function speech(value:unknown){
  const line=prose(value).replace(/^(?:收到[，。！ ]*|先给结论[：: ]*|(?:我先)?抓住一个关键疑点[：: ]*)+/,'')
  if(!line||line.length>210||/完整\s*JSON|无需再调度|^[#|]/i.test(line))
    throw Error('把发言改为一两句自然对话，直接说发现或问题，不贴报告和工作指令。')
  return line
}
export function tasks(value:unknown):Task[]{
  if(!Array.isArray(value))return []
  return value.flatMap(j=>j&&experts.includes(j.role)&&typeof j.task==='string'&&j.task.trim()?
    [{role:j.role as Expert,task:prose(j.task).slice(0,300)}]:[]).slice(0,3)
}
const normal=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/请|麻烦|一下|帮我|重新|再|核实|确认|核对|复核|检查|[^\p{L}\p{N}%]/gu,'')
export function similar(a:string,b:string){
  const x=normal(a),y=normal(b)
  if(x===y)return true
  if(Math.min(x.length,y.length)<5||x.match(/\d+/g)?.join()!==y.match(/\d+/g)?.join())return false
  const pairs=(str:string)=>new Set(Array.from(str.slice(1),(_,i)=>str.slice(i,i+2)))
  const p=pairs(x),q=pairs(y)
  const shared=[...p].filter(t=>q.has(t)).length
  return 2*shared/(p.size+q.size)>.76
}

// 每条新用户消息单独调度。专家仅在同事指出具体冲突时返场一次，不再展开新一轮委派。
export class Discussion {
  pending:Job[]=[]
  private done=new Set<Expert>()
  private asked=new Map<Expert,string[]>()
  private reviewed=new Set<string>()
  private returned=new Set<Expert>()
  unresolved=new Set<string>()
  plan(jobs:Task[]){
    for(const j of jobs)this.schedule(j,'editor')
  }
  private schedule(job:Task,from:Author,replyTo?:number){
    if(job.role===from)return false
    const previous=this.asked.get(job.role)??[]
    if(previous.some(t=>similar(t,job.task)))return false
    this.asked.set(job.role,[...previous,job.task])
    const pending=this.pending.find(j=>j.role===job.role)
    if(pending){
      pending.task+='\n'+job.task
      // 原有的任务保留，新增问题一次回答。
      pending.from=from
      pending.replyTo=replyTo
    }else this.pending.push({...job,from,replyTo,returning:this.done.has(job.role)})
    return true
  }
  next(){
    const j=this.pending.shift()
    if(j){
      this.done.add(j.role)
      if(j.returning)this.returned.add(j.role)
    }
    return j
  }
  invite(from:Expert,f:Followup,replyTo:number,artifacts:Artifact[]){
    const {role,task,review}=f
    if(role===from||review?.author===from||!task)return false
    if(review){
      if(this.reviewed.has(review.id)||artifacts.findLast(a=>a.series===review.series)!==review)return false
      this.reviewed.add(review.id)
    }
    if(role==='editor')return true // 主编收稿时一起处理
    if(this.returned.has(from)||this.returned.has(role)||this.done.has(role)&&!review){
      if(!this.asked.get(role)?.some(q=>similar(q,task)))this.unresolved.add(task)
      return false
    }
    return this.schedule({role,task},from,replyTo)
  }
}

export function followups(raw:{invites?:unknown;recheck?:unknown},artifacts:Artifact[]):Followup[]{
  const checks:Followup[]=[]
  if(Array.isArray(raw.recheck))for(const r of raw.recheck.slice(0,3)){
    if(!r||typeof r.reason!=='string'||!r.reason.trim())continue
    const review=typeof r.output==='string'&&/^A\d+$/.test(r.output)
      ?artifacts[Number(r.output.slice(1))-1]:artifacts.findLast(a=>a.author===r.role)
    if(review)checks.push({role:review.author,task:speech(r.reason),review})
  }
  // 同一作者只收到一条合并后的问题，优先保留有依据的质疑。
  for(const job of tasks(raw.invites)){
    if(!checks.some(j=>j.role===job.role))checks.push(job)
  }
  return checks
}
