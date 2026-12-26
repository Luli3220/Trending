import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as wait} from 'node:timers/promises'
import {Workspace} from '../src/server/service.ts'
import type {Topic} from '../src/studio.ts'
import {assess,calculate,inspectDraft} from '../src/research/editor-check.ts'
import {speech} from '../src/research/studio-flow.ts'

const budget='腾讯服务器预算固定，采购总量减少。'
const doc={title:'采购预算与折旧',message:budget,revision:'重新计算数量',markdown:budget}
const plan={message:'先看看预算到底锁住了什么。',jobs:[{role:'fundamental',task:'对照预算和数量。'}]}
const ok={verdict:'pass',issues:[],note:'按相同的投用时间和年限核算。',calculations:[]}
const check={label:'预算固定时采购量变化',expression:'1 ÷ (1+15%) − 1',result:'-13.04%'}
function workspace(t:{after:(cb:()=>void)=>void},respond:(packet:Record<string,any>)=>unknown){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const calls:string[]=[]
  const lab=new Workspace(db,'live',{studio:{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    calls.push(p.phase+':'+p.role)
    return respond(p)
  }}}).studio
  async function run(text='请团队对照两种预算',id?:string){
    const next=lab.send({text},id)
    for(let n=0;n<100;n++){
      const result=lab.get(next.id) as Topic
      if(result.status!=='working')return result
      await wait(5)
    }
    throw Error('未按期完成')
  }
  return {run,calls,lab}
}
test('复算单位、百分数、符号和投用时间，不执行模型提供的代码',()=>{
  assert.equal(calculate('2,400 × 60% × 15% ÷ 5'),43.2)
  assert.ok(Math.abs(calculate(check.expression)+.13043478)<1e-7)
  for(const bad of ['1 / 0','2+','NaN','process.exit()','(1','5**2','3;run()'])assert.throws(()=>calculate(bad))
  assert.ok(inspectDraft('1 - 1/1.15 = -13.0%').length)
  assert.ok(inspectDraft('651 × 4 ≈ 1600亿元').length)
  assert.equal(inspectDraft('1 / 1.15 - 1 = -13.0%').length,0)
  assert.equal(inspectDraft('采购预算固定，折旧不增加。').length,0)
  const historical='情形1：预算固定但单台价格含15%涨价、折旧期不变——设备台账原值因涨价上升，年折旧同B版增量（60%占比2027年43.2亿元）。\n折旧不增、现金不增。'
  assert.ok(assess({...ok,verdict:'revise',issues:['同一条件下折旧结果前后矛盾']},{...doc,markdown:historical},false).issues.length)
  assert.equal(inspectDraft('预算固定时，新增折旧为0亿元，与维持原采购量时新增折旧43.2亿元有区别。').length,0)
  assert.throws(()=>assess({...ok,calculations:[check]},doc,false))
  assert.throws(()=>assess({...ok,calculations:[]},{...doc,markdown:'测算增量为43.2亿元'},false))
})
test('审核发现固定预算矛盾时，未经核验的稿件不会进入聊天或成果库，重算通过才可见',async t=>{
  const {calls,run}=workspace(t,p=>{
    if(p.phase==='plan')return plan
    if(p.phase==='work')return {message:'同样的钱只能买更少的设备。'}
    if(p.phase==='final')return {...doc,markdown:'预算固定，新增折旧43.2亿元。\n预算不变不新增折旧。'}
    if(p.phase==='audit')return p.draft.markdown.includes('13.04')?{...ok,calculations:[check]}:{...ok,verdict:'revise',issues:['固定预算的两处表述冲突']}
    if(p.phase==='revise'&&p.issues[0].includes('固定预算'))return {...doc,markdown:'采购量变化为 1 / (1 + 15%) - 1 ≈ -13.04%，总折旧不变。'}
  })
  const room=await run()
  assert.equal(room.status,'ready')
  assert.equal(room.artifacts.length,1)
  assert.deepEqual(room.artifacts[0].check,{note:ok.note,calculations:[check],corrected:true})
  assert.doesNotMatch(JSON.stringify(room),/43\.2/)
  assert.deepEqual(calls,['plan:editor','work:fundamental','final:editor','audit:editor','revise:editor','audit:editor'])
})
test('终审逻辑仍有分歧时不替换已发表版本，下一轮可继续',async t=>{
  let fail=false
  const {run}=workspace(t,p=>{
    if(p.phase==='audit')return fail?{...ok,verdict:'revise',issues:['摘要和表格里的时间范围不一致。']}:ok
    return doc
  })
  const first=await run('@主编 请梳理结论')
  fail=true
  const failed=await run('换一个时间范围',first.id)
  assert.equal(failed.status,'error')
  assert.match(failed.entries.at(-1)!.text,/时间范围/)
  assert.deepEqual(failed.artifacts,first.artifacts)
  fail=false
  const next=await run('按同一时间比较',first.id)
  assert.equal(next.artifacts.length,1)
  assert.equal(next.entries.at(-1)?.reuse,first.artifacts[0].id)
})
test('同一位专家不能自邀、自审、重复派单，分工与对话分开，短答无需报告',async t=>{
  const {calls,run}=workspace(t,p=>{
    if(p.phase==='plan')return {...plan,jobs:[...plan.jobs,{role:'fundamental',task:'请再对照预算和数量。'},{role:'business',task:'确认采购条款'}]}
    if(p.phase==='final')return doc
    if(p.phase==='audit')return ok
    if(p.role==='fundamental')return {...doc,invites:[{role:'fundamental',task:'核对一次'},{role:'business',task:'部分订单是不是锁了价格？'}]}
    return {message:'目前没有锁价比例的披露。',invites:[{role:'business',task:'继续查'}],recheck:[{role:'business',reason:'继续'}]}
  })
  const room=await run()
  assert.equal(room.status,'ready')
  assert.deepEqual(calls,['plan:editor','work:fundamental','work:business','final:editor','audit:editor'])
  assert.equal(room.entries[1].text,plan.message)
  assert.equal(room.entries[1].assignments?.length,2)
  assert.ok(!room.entries.some(e=>e.author===e.target))
  const reply=room.entries.find(e=>e.author==='business')!
  assert.equal(room.entries[reply.replyTo!].text,'部分订单是不是锁了价格？')
  assert.equal(reply.artifact,undefined)
  assert.equal(speech('苹果 A19 和 A18 的变化。'),'苹果 A19 和 A18 的变化。')
  assert.equal(speech('A100 的采购成本如何？'),'A100 的采购成本如何？')
})
test('历史原稿归同一作者，不能绕过自审限制，遇到无新信息时可不交稿',async t=>{
  const {calls,run}=workspace(t,p=>{
    if(p.phase==='plan')return plan
    if(p.phase==='audit')return ok
    if(p.phase==='work')return {...doc,recheck:[{output:'A1',reason:'旧稿请再复核一遍。'}]}
    return doc
  })
  const first=await run('@基本面 估计采购成本')
  const next=await run('@团队 还有遗漏吗？',first.id)
  assert.equal(next.status,'ready')
  assert.equal(calls.filter(c=>c==='work:fundamental').length,1)
  assert.ok(!next.entries.some(e=>e.author===e.target))
})
test('指定成果的团队复核会跳过原作者，即便主编仍将他列入计划',async t=>{
  const {lab,run,calls}=workspace(t,p=>p.phase==='audit'?ok:p.phase==='plan'?plan:doc)
  const first=await run('@基本面 请估算')
  const review=first.artifacts[0].id
  assert.throws(()=>lab.send({text:'复核',audience:'fundamental',review},first.id),/其他成员/)
  lab.send({text:'复核这份成果',audience:'team',review},first.id)
  await wait(20)
  assert.deepEqual(calls,['solo:fundamental','plan:editor','work:business','final:editor','audit:editor'])
})
test('专题中相同查询直接复用资料，新问题明确要求重新检索时才再次联网',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const at=new Date(Date.now()-20000).toISOString()
  let n=0
  const lab=new Workspace(db,'live',{studio:{
    search:async()=>{
      n++
      return [{mode:'live',kind:'filing',id:'q1',symbols:[],source:'示例',text:'正文',title:'公告',publishedAt:at,fetchedAt:at}]
    },
    chat:async messages=>messages.at(-1)?.role==='tool'?{role:'assistant',content:JSON.stringify({...doc,markdown:'正文[E1]'})}:
      {role:'assistant',content:null,tool_calls:[{id:'lookup',type:'function',function:{name:'search',arguments:'{"query":"财报  成本"}'}}]},
  }}).studio
  for(const text of ['@基本面 核实','再算数量','重新检索']){
    const t=lab.send({text},lab.list()[0]?.id)
    await wait(12)
    assert.equal((lab.get(t.id) as Topic).status,'ready')
    assert.equal(n,text==='重新检索'?2:1)
  }
})
