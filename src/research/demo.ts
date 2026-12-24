import type {Message,ResearchInput,ResearchResult,ReportSection} from '../contracts.ts'
import {EvidenceDesk,roles} from './evidence.ts'
import {discuss,editorial,independent} from './demo-rules.ts'

// Local classroom fixture. Never called for a model request or live data.
export async function demoResearch(input:ResearchInput):Promise<ResearchResult>{
  if(input.mode!=='demo')throw Error('演示模式专用')
  const desk=new EvidenceDesk(input)
  const sections:ReportSection[]=roles.map(role=>independent(role,desk.forRole(role)))
  const messages:Message[]=sections.map(({role,summary,full,evidenceIds},i)=>({id:'m'+(i+1),stage:'independent',role,summary,full,evidenceIds}))
  const next=()=>'m'+(messages.length+1)
  const warnings=new Set<string>()
  for(const s of sections){
    const msg=discuss(s.role,messages,desk.rows)
    if(msg.target===undefined)delete msg.target
    messages.push({role:s.role,id:next(),stage:'discussion',...msg})
    if(msg.action!=='SEARCH')continue
    const answer=await desk.investigate(msg.query??msg.summary,s.role,next(),warnings)
    messages.push(answer)
    const reply=discuss(s.role,messages,desk.rows,answer)
    messages.push({id:next(),role:s.role,stage:'discussion',...reply})
    if(reply.action==='REVISE')Object.assign(s,{summary:reply.summary,full:reply.full,evidenceIds:reply.evidenceIds})
  }
  return {...editorial(sections,desk.rows,input),sections,messages,evidence:desk.rows,
    insights:sections.filter(s=>s.evidenceIds.length).map(s=>({title:s.title,fact:s.summary,reading:'',caveat:'',evidenceIds:s.evidenceIds})),
    warnings:[...warnings],engine:'rules',author:'demo'}
}
