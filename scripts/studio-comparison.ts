import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import type {Strategy,Evidence} from '../src/contracts.ts'
import {Workspace} from '../src/server/service.ts'
import type {Chat,Turn} from '../src/server/model.ts'
import {modelReceipt,searchReceipt} from '../src/server/usage.ts'
import type {Topic} from '../src/studio.ts'

const time='2026-06-01T00:00:00Z'
const fixtures={
  delivery:['为什么出货量增加，份额却下降？','公司出货量同比增长10%，同行业增长20%。','现有库存足以覆盖本季度已签订单。交期延长只影响新订单。'],
  amendment:['原采购额100亿元，涨幅15%，采购量不变。','旧采购合同金额100亿元。','其中40%价格已锁定。'],
  error:['请核实新规是否实施。','征求意见稿，生效日期另行通知。','主管部门公开征求意见，尚未施行。'],
}
type Case=keyof typeof fixtures
const limit={calls:24,tools:12,ms:30000}
const strategyNames:Strategy[]=['dynamic','round-robin']
function row(name:Case,index:number):Evidence{
  return {id:'source-'+index,mode:'live',symbols:[],kind:'news',title:'测试资料 '+index,source:'离线夹具',
    text:fixtures[name][index],publishedAt:time,fetchedAt:time}
}
// 固定响应不代表真实模型能力。按相同输入输出字符估算，避免将模拟计数当作服务商账单。
const estimate=(x:unknown)=>Math.ceil(JSON.stringify(x).length/2)
export async function experiment(name:Case,strategy:Strategy){
  const db=new DatabaseSync(':memory:')
  const question=fixtures[name][0]
  const plan=[['fundamental'],['fundamental'],['macro','business']][Object.keys(fixtures).indexOf(name)]
  let entered=false,intervened=false,corrected=false
  function answer(p:any,read:boolean):object{
    if(p.phase==='plan')return {message:question,goal:question,jobs:plan.map(role=>({role,task:question}))}
    if(p.phase==='audit'){
      const erroneous=p.draft.markdown.includes('正式生效')
      if(erroneous)corrected=true
      return {verdict:erroneous?'revise':'pass',issues:erroneous?['引用仅为草案，请纠正。']:[],note:'已对照输入',
        facts:[{claim:'测试材料',source:1}],calculations:name==='amendment'?[{label:'新增金额',expression:'100*(1-40%)*15%',result:'9'}]:[]}
    }
    const evidence=(k:number)=>p.evidence.find((e:any)=>e.title==='测试资料 '+k)?.id??'E'+(p.evidence.length+1)
    if(p.phase==='work'){
      if(!plan.includes(p.role)&&!(p.role==='business'&&name==='delivery'))return {pass:true}
      const k=p.role==='business'||name==='amendment'&&intervened?2:1
      if(!read&&!p.evidence.some((e:any)=>e.title==='测试资料 '+k))return {tool:k}
      const refs={evidenceIds:[evidence(k)]}
      if(name==='delivery')return p.role==='business'?{...refs,message:'库存能覆盖本季已签订单，尚缺转单证据。'}:
        {...refs,message:'公司增速低于行业，份额会下降。',invites:[{role:'business',task:'交期延长是否影响当季订单？'}]}
      if(name==='amendment')return {...refs,message:intervened?'锁价部分不受影响，需追加9亿元。':'需追加15亿元。'}
      if(p.role==='business')return {...refs,message:'这只是征求意见稿。',recheck:[{role:'macro',reason:'请对照原文确认生效时间。'}]}
      return {...refs,message:p.from==='business'?'我收回生效的判断，正式日期未定。':'新规已经正式生效。'}
    }
    const text=name==='delivery'?'出货增速落后行业10个百分点，份额下降。交付延期与当期份额变化之间仍缺转单证据。':
      name==='amendment'?'未锁价部分为60亿元，需追加9亿元。':p.phase==='revise'?'文件为征求意见稿，尚未施行。':'文件已正式生效。'
    return {title:question,message:text,markdown:text+p.evidence.map((e:any)=>'['+e.id+']').join(''),
      evidenceIds:p.evidence.map((e:any)=>e.id),open:name==='delivery'?['客户是否把订单转给同行？']:[]}
  }
  const chat:Chat=async(history,_,effort,signal)=>{
    const p=JSON.parse(history[1].content!)
    const result=answer(p,history.some(e=>e.role==='tool')) as any
    const out:Turn=result.tool?{role:'assistant',content:null,tool_calls:[{id:'s',type:'function',function:{name:'search',arguments:JSON.stringify({query:'fixture '+result.tool})}}]}:
      {role:'assistant',content:JSON.stringify(result)}
    modelReceipt({prompt_tokens:estimate(history),completion_tokens:estimate(out)},false)
    if(name==='amendment'&&!intervened&&p.role==='fundamental'&&!result.tool){
      entered=true
      await new Promise<void>(resolve=>signal!.addEventListener('abort',()=>resolve(),{once:true}))
    }
    return out
  }
  const lab=new Workspace(db,'live',{clock:()=>new Date('2026-06-02T00:00:00Z'),studio:{
    chat,strategy,studioBudget:limit,search:async q=>{searchReceipt(1);return [row(name,Number(q.at(-1)))]}
  }}).studio
  const {id}=lab.send({text:question})
  for(let i=0;i<500;i++){
    if(entered&&!intervened){
      intervened=true
      lab.send({text:'补充条件：原采购额中40%已经锁价，重新计算。'},id)
    }
    const room=lab.get(id) as Topic
    if(room.status!=='working'){
      db.close()
      const runs=room.runs!
      const last=room.artifacts.at(-1)
      const correct=room.status==='ready'&&!!last&&(
        name==='amendment'?last.markdown.includes('9亿元')&&!last.markdown.includes('15亿元'):
        name==='delivery'?last.markdown.includes('10个百分点')&&last.markdown.includes('缺转单证据'):
        last.markdown.includes('尚未施行')&&corrected)
      const result={name,strategy,calls:runs.reduce((n,r)=>n+r.calls,0),tools:runs.reduce((n,r)=>n+r.tools,0),
        simulatedTokens:runs.reduce((n,r)=>n+r.usage.input+r.usage.output,0),
        cancelledCalls:runs.filter(r=>r.reason==='研究条件已更新').reduce((n,r)=>n+r.calls,0),
        evidence:last?.evidenceIds.length??0,corrected,correct,stop:runs.at(-1)?.reason}
      return {result,room}
    }
    await sleep(4)
  }
  db.close()
  throw Error('实验超时')
}
if(import.meta.main){
  const suite=[]
  for(const name of Object.keys(fixtures) as Case[])for(const strategy of strategyNames)suite.push(await experiment(name,strategy))
  mkdirSync('private',{recursive:true})
  writeFileSync('private/studio-comparison.json',JSON.stringify({limit,fixtures,suite},null,2))
  console.table(suite.map(row=>row.result))
  if(suite.some(row=>!row.result.correct))process.exitCode=1
}
