import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as wait} from 'node:timers/promises'
import {Workspace} from '../src/server/service.ts'
import {mentioned,stripMentions,contextOf,type Topic} from '../src/studio.ts'
import type {Evidence} from '../src/contracts.ts'
import type {Studio} from '../src/server/studio.ts'
import type {Options} from '../src/research/harness.ts'

process.env.WC_SEARCH='0'
process.env.WC_LLM='0'
function setup(t:{after:(fn:()=>void)=>void},studio:Options){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws=new Workspace(db,'live',{studio})
  return {db,ws,lab:ws.studio}
}
const doc={title:'测算表',markdown:'假设单价上涨，固定数量时增加支出。',message:'请检查口径。',goal:'核对采购假设',constraints:['采购量固定'],open:[],changes:['重算预算']}
const plan={message:'先核对采购量。',goal:'核对采购假设',jobs:[{role:'fundamental',task:'做表'}]}
function deferred<T>(){
  let resolve!:(value:T)=>void
  const promise=new Promise<T>(r=>{resolve=r})
  return {resolve,promise}
}
const get=(lab:Studio,id:string)=>lab.get(id) as Topic
async function done(lab:Studio,id:string){
  for(let i=0;i<500;i++){
    const t=get(lab,id)
    if(t.status!=='working')return t
    await wait(10)
  }
  throw Error('未完成')
}
test('指定单个专家不调用主编，带上用户组合、附件与历史版本，跨角色复核不覆盖原稿',async t=>{
  const packets:Record<string,any>[]=[]
  const {lab,ws,db}=setup(t,{complete:async(_,raw)=>{
    packets.push(JSON.parse(raw))
    return {...doc,markdown:packets.length===1?'原表 [E1]':'税后口径修订 [E1]',invites:[{role:'business',task:'验证'}]}
  }})
  await ws.changeHolding('AAPL',true,'held','苹果')
  assert.throws(()=>lab.send({text:'@基本面专家，'}),/具体的研究问题/)
  assert.equal(lab.list().length,0)
  const {id}=lab.send({text:'@基本面专家 帮我算',file:{name:'成本.csv',content:'假设100元'}})
  const first=await done(lab,id)
  assert.equal(first.status,'ready')
  assert.deepEqual(packets.map(p=>p.role),['fundamental'])
  assert.equal(packets[0].holdings[0].symbol,'AAPL')
  assert.equal(packets[0].supplied[0].content,'假设100元')
  const a=first.artifacts[0]
  assert.equal(a.markdown,'原表 [1]')
  assert.equal(lab.source(id,a.evidenceIds[0]).text,'假设100元')
  lab.send({text:'@政策专家 也核对一下',review:a.id},id)
  const next=await done(lab,id)
  assert.deepEqual(packets.map(p=>p.role),['fundamental','macro'])
  assert.equal(packets[1].review.markdown,'原表 [E1]')
  assert.deepEqual(next.artifacts[0],a)
  assert.equal(next.artifacts[1].parent,a.id)
  assert.equal(next.artifacts[1].version,2)
  const saved=new Workspace(db,'live').studio
  assert.deepEqual(get(saved,id),next)
  assert.deepEqual(saved.get(id,next.serial),{unchanged:true})
  for(const other of [new Workspace(db,'live',{owner:'other'}),new Workspace(db,'demo')]){
    assert.deepEqual(other.studio.list(),[])
    assert.throws(()=>other.studio.get(id),/没有找到/)
    assert.throws(()=>other.studio.source(id,a.evidenceIds[0]),/没有找到/)
  }
  assert.deepEqual(mentioned('＠宏观政策专家 和 @基本面专家'),['macro','fundamental'])
  assert.equal(stripMentions('@政策专家 看下'), '看下')
})
test('团队由主编分工，专家可邀请计划外同事，回应会交回原作者重估',async t=>{
  const order:string[]=[]
  const {lab}=setup(t,{complete:async(_,raw)=>{
    const {phase,role}=JSON.parse(raw)
    order.push(phase==='audit'?'终审':role)
    if(phase==='audit')return {verdict:'pass',note:'核对采购量假设',issues:[],calculations:[]}
    if(phase==='plan')return plan
    if(order.length===2)return {...doc,invites:[{role:'macro',task:'关税适用吗？'}]}
    if(role==='macro')return {...doc,markdown:'豁免适用',recheck:[{output:'A1',reason:'豁免后重新估算'}]}
    return {...doc,markdown:order.length>6?'新增免税条件，分地区披露。':'豁免后不增加支出'}
  }})
  const {id}=lab.send({text:'哪些条件影响采购？'})
  const room=await done(lab,id)
  assert.equal(room.status,'ready')
  assert.deepEqual(order,['editor','fundamental','macro','fundamental','editor','终审'])
  assert.equal(room.artifacts.at(-1)?.series,'main')
  assert.equal(room.artifacts[2].parent,room.artifacts[0].id)
  assert.ok(room.entries.some(e=>e.author==='macro'&&e.target==='fundamental'&&e.text.includes('豁免后')))
  lab.send({text:'团队复核',review:room.artifacts.at(-1)!.id},id)
  const second=await done(lab,id)
  assert.equal(second.artifacts.at(-1)?.version,2)
  assert.equal(second.artifacts.at(-1)?.parent,room.artifacts.at(-1)?.id)
})
test('中途改变条件会取消旧请求，复用已完成的工作，迟到的旧稿不能覆盖新结果',async t=>{
  const pending=deferred<unknown>()
  const started=deferred<void>()
  let prior:string|undefined
  const {lab}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return {...plan,jobs:[...plan.jobs,{role:'macro',task:'调查短期冲击'}]}
    if(p.role==='macro'){started.resolve();return pending.promise}
    if(p.phase==='solo'){
      prior=p.priorOutputs[0].title
      return {...doc,title:'长期竞争',goal:'长期竞争',constraints:['未来 3 年']}
    }
    return doc
  }})
  const {id}=lab.send({text:'短期与长期比较'})
  await started.promise
  lab.send({text:'@商业情报专家 只看未来 3 年'},id)
  const changed=await done(lab,id)
  assert.equal(prior,doc.title)
  assert.equal(changed.study.goal,'长期竞争')
  assert.equal(changed.artifacts.length,2)
  assert.deepEqual(changed.study.constraints,['未来 3 年'])
  pending.resolve({...doc,title:'过时的分析'})
  await wait(15)
  assert.deepEqual(get(lab,id),changed)
})
test('专家的实际工具调用保留查询结果，只有摘要的材料不能当作已核实的证据',async t=>{
  const at=new Date(Date.now()-60000).toISOString()
  const row:Evidence={id:'web-a',publishedAt:at,fetchedAt:at,mode:'live',symbols:[],url:'https://example.com/a',source:'样例',title:'来源',text:'摘要',kind:'news',excerptOnly:true}
  let n=0
  const {lab}=setup(t,{search:async()=>[row],read:async e=>({...e,excerptOnly:false,text:'正式公告'}),
    chat:async()=>{
      n++
      if(n===1||n===3)return {role:'assistant',content:null,reasoning_content:'不可公开',tool_calls:[{id:'test',type:'function',function:n===1?
        {name:'search',arguments:'{"query":"公开公告"}'}:{name:'read',arguments:'{"id":"E1"}'}}]}
      return {role:'assistant',content:JSON.stringify({...doc,markdown:'依据[E1]'})}
    }})
  const {id}=lab.send({text:'@商业情报 核实'})
  const topic=await done(lab,id)
  assert.equal(topic.status,'ready')
  assert.equal(n,4)
  assert.equal(topic.entries.at(-1)?.tools?.length,2)
  assert.equal(topic.artifacts[0].markdown,'依据[1]')
  assert.equal(lab.source(id,'web-a').text,'正式公告')
  assert.ok(!JSON.stringify(topic).includes('不可公开'))
})
test('停止、错误和无效的复核请求不破坏历史，未启用真实模型时禁止发起',async t=>{
  const {lab,db}=setup(t,{complete:async()=>({...doc,markdown:'[E999]'})})
  assert.throws(()=>new Workspace(db,'live').studio.send({text:'无模型'}),/启用/)
  const {id}=lab.send({text:'@主编 复核'})
  const failed=await done(lab,id)
  assert.equal(failed.status,'error')
  assert.equal(failed.artifacts.length,0)
  assert.throws(()=>lab.send({text:'无效',review:'wrong'},id),/版本/)
  assert.deepEqual(get(lab,id),failed)
  lab.send({text:'继续'},id)
  const stopped=lab.stop(id)
  await wait(10)
  assert.equal(stopped.status,'paused')
  assert.deepEqual(get(lab,id),stopped)
})
test('从日报和晨会继承对应文字与证据，离线专题不会联网，已发表日报不被改写',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws=new Workspace(db,'demo')
  await ws.initialize()
  const report=ws.state().latest!
  const anchor={kind:'point' as const,index:1,reportId:report.id,createdAt:report.createdAt}
  assert.throws(()=>ws.studio.send({text:'核实',anchor:{...anchor,createdAt:'过期'}}),/变更/)
  assert.match(contextOf(report,{...anchor,kind:'meeting'})!.text,/库存/)
  assert.match(contextOf(report,{...anchor,kind:'message',index:3})!.title,/基本面/)
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('不应联网')})
  const {id}=ws.studio.send({text:'@政策专家 何时生效？',anchor})
  const result=await done(ws.studio,id)
  assert.equal(result.status,'ready')
  assert.equal(result.origin?.text,report.insights![1].fact)
  assert.deepEqual(result.artifacts[0].evidenceIds,['policy'])
  assert.deepEqual(report,ws.report(report.id))
  assert.equal(mock.mock.callCount(),0)
})

test('用户提供的 HTTPS 链接通过读取工具核实，失败的页面不可用于引用',async t=>{
  const reads:string[]=[]
  const {lab}=setup(t,{complete:async()=>({...doc,markdown:'依据[E1]'}),search:async()=>[],read:async row=>{
    reads.push(row.url!)
    if(row.url?.endsWith('no'))throw Error('无法读取')
    return {...row,text:'查到正文',excerptOnly:false}
  }})
  const a=lab.send({text:'@商业情报 请核实 https://example.com/yes ，另一个 https://127.0.0.1/local'})
  const good=await done(lab,a.id)
  assert.equal(good.status,'ready')
  assert.deepEqual(reads,['https://example.com/yes'])
  const source=lab.source(a.id,good.artifacts[0].evidenceIds[0])
  assert.equal(source.supplied,true)
  assert.equal(source.text,'查到正文')
  const b=lab.send({text:'@政策专家 核实 https://example.com/no'})
  const bad=await done(lab,b.id)
  assert.equal(bad.status,'error')
  assert.ok(bad.entries.some(e=>e.text.includes('暂时无法读取')))
  assert.throws(()=>lab.source(b.id,source.id),/没有找到/)
})
test('循环邀请提前停止，仍有分歧的事项交给主编并显示在专题中',async t=>{
  const {lab}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return plan
    if(p.phase==='audit')return {verdict:'pass',note:'核对采购量假设',issues:[],calculations:[]}
    if(p.phase==='final')return doc
    return {...doc,invites:[{role:p.role==='fundamental'?'macro':'fundamental',task:'待查 '+p.priorOutputs.length}]}
  }})
  const {id}=lab.send({text:'研究政策变动'})
  const room=await done(lab,id)
  assert.equal(room.artifacts.length,3)
  assert.equal(room.status,'ready')
  assert.ok(room.runs?.[0].steps.some(s=>s.state==='merged'))
})
test('演示可在同一专题改变预算假设并保留前版',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const lab=new Workspace(db,'demo').studio
  const {id}=lab.send({text:'@基本面专家 设备涨价 15%，原来采购额 100 亿，若数量不变呢？'})
  const first=await done(lab,id)
  assert.match(first.entries.at(-1)!.text,/追加 15 亿元/)
  lab.send({text:'那如果预算不变呢？'},id)
  const second=await done(lab,id)
  assert.match(second.entries.at(-1)!.text,/下降约 13%/)
  assert.deepEqual(second.artifacts[0],first.artifacts[0])
  assert.equal(second.artifacts[1].version,2)
})
test('演示团队也能独立终审计算，不会误把最终稿再次当成验算回复',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const lab=new Workspace(db,'demo').studio
  const {id}=lab.send({text:'设备涨价15%，预算固定100亿元，数量如何变化？'})
  const t1=await done(lab,id)
  assert.equal(t1.status,'ready')
  assert.equal(t1.artifacts.at(-1)?.check?.calculations.length,2)
  assert.equal(t1.artifacts.at(-1)?.check?.calculations[1].result,'-13%')
})
