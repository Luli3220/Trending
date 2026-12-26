import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as wait} from 'node:timers/promises'
import type {Options} from '../src/research/harness.ts'
import type {Topic,Run,Artifact} from '../src/studio.ts'
import {Workspace} from '../src/server/service.ts'
import {assess,inspectDraft} from '../src/research/editor-check.ts'
import {Discussion,similar,speech} from '../src/research/studio-flow.ts'
import {instruction} from '../src/research/studio-prompts.ts'
import {changed} from '../src/research/studio-context.ts'
import {experiment} from '../scripts/studio-comparison.ts'

const plan={message:'哪些证据会改变判断？',jobs:[{role:'macro',task:'判断政策状态'}]}
const doc={title:'政策对照',message:'仍待确认。',markdown:'仍待确认。',revision:'说明边界'}
const pass={verdict:'pass',issues:[],note:'核对逻辑',calculations:[]}
const gate=()=>{
  let release!:()=>void
  const promise=new Promise<void>(r=>release=r)
  return {release,promise}
}
function setup(t:TestContext,opts:Options={},demo=false){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const lab=new Workspace(db,demo?'demo':'live',{studio:{search:null,...opts}}).studio
  const read=(id:string)=>lab.get(id) as Topic
  async function done(id:string){
    for(let i=0;i<800;i++){
      const room=read(id)
      if(room.status!=='working')return room
      await wait(10)
    }
    throw Error('task timed out')
  }
  return {lab,read,done}
}
test('角色提示按阶段加载，不限制发言长度或改写产品名',()=>{
  const full='苹果 A19 与 A18、V8 和 E5。'.repeat(30)
  assert.equal(speech(full),full)
  for(const phase of ['solo','plan','work','final','revise']){
    const system=instruction('business',phase,false)
    assert.doesNotMatch(system,/采购量|折旧|60 个字|最多.*数字/)
    assert.doesNotMatch(system,/跨语言/)
  }
  assert.match(instruction('macro','work',true),/自己查/)
  assert.match(instruction('fundamental','solo',true),/独立完成/)
})
test('直接问题只调用主编一次，不派单不成稿',async t=>{
  const {lab,done}=setup(t,{complete:async()=>({intent:'question',message:'两个百分比相减得到百分点差。'})})
  const result=await done(lab.send({text:'什么是百分点？'}).id)
  assert.equal(result.status,'ready')
  assert.equal(result.runs![0].calls,1)
  assert.equal(result.artifacts.length,0)
  assert.equal(result.entries.length,2)
})
test('交付中查询具体数字出处不打断原工作，引用仍指向原文',async t=>{
  const entered=gate(),end=gate()
  const {lab,done,read}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return plan
    if(p.phase==='work')return {message:'文件尚为草案[E1]。',evidenceIds:['E1']}
    if(p.phase==='audit')return {...pass,facts:[{claim:'文件尚为草案',source:1}]}
    entered.release()
    await end.promise
    return {...doc,markdown:'文件尚为草案[E1]。'}
  }})
  const {id}=lab.send({text:'看看这份文件',file:{name:'附件',content:'文件尚为草案'}})
  await entered.promise
  const before=read(id)
  const question=lab.send({text:'这个数字出处在哪？',replyTo:2},id)
  assert.equal(question.status,'working')
  assert.equal(question.runs!.length,1)
  assert.equal(question.runs![0].calls,before.runs![0].calls)
  assert.equal(lab.source(id,question.entries.at(-1)!.evidenceIds![0]).text,'文件尚为草案')
  end.release()
  assert.equal((await done(id)).artifacts.length,1)
})
test('质疑短消息、原作者多次返场、缺失目标和合并触发均可追溯',()=>{
  const run={steps:[],strategy:'dynamic'} as unknown as Run
  const flow=new Discussion(run)
  for(const text of ['境内订单增长了吗','境外订单增长了吗','境外订单没有增长吗','境外订单增长15%吗','境外订单增长15个百分点吗']){
    flow.add('business',{role:'macro',task:text,entry:2,challenge:true},5)
  }
  flow.add('fundamental',{role:'macro',task:'请境内订单增长了吗',entry:2,challenge:true},7)
  const job=flow.next()!
  assert.equal(job.steps.length,6)
  assert.equal(job.task.split('\n').length,5)
  flow.finish(job,12,['source'],'已修订')
  assert.ok(job.steps.every(s=>s.response===12&&s.evidenceIds?.[0]==='source'))
  for(const entry of [13,16,19]){
    flow.add('business',{role:'macro',task:'生效日有新的公告吗？',entry,challenge:true},entry)
    assert.equal(flow.next()?.role,'macro')
  }
  flow.add('business',{task:'无法定位的质疑',entry:199,challenge:true,invalid:true},20)
  assert.ok(flow.unresolved.has('无法定位的质疑'))
  assert.equal(similar('请比较境外订单增速','请比较境内订单增速'),false)
})
test('原文证据映射到局部编号，重复转载归组，退修能请求专家补证',async t=>{
  let sourcePacket:any,work=0
  const {lab,done}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return plan
    if(p.phase==='work'){work++;return {message:'请核实文件。'}}
    if(p.phase==='audit'){
      sourcePacket=p
      if(p.draft.markdown.includes('正式生效'))return {verdict:'revise',note:'原文仍是草案',issues:['草案未生效'],jobs:[{role:'macro',task:'再看日期'}],calculations:[]}
      return {...pass,facts:[{claim:'尚在征求意见',source:1}]}
    }
    if(p.phase==='solo')return {...doc,markdown:'公告[E1]'}
    return {...doc,markdown:(p.phase==='final'?'正式生效':'尚在征求意见')+'[E2][E1]'}
  }})
  const file={name:'甲.txt',content:'尚在征求意见'}
  const first=await done(lab.send({text:'@政策专家 读原文',file}).id)
  const last=await done(lab.send({text:'团队独立判断',audience:'team',file:{...file,name:'乙.txt'}},first.id).id)
  assert.equal(last.status,'ready')
  assert.equal(work,2)
  assert.equal(sourcePacket.sources[0].title,'乙.txt')
  assert.equal(sourcePacket.sources[0].supplied,true)
  assert.equal(sourcePacket.sources[1].group,sourcePacket.sources[0].group)
  assert.match(sourcePacket.sources[0].passages[0].excerpt,/征求意见/)
  assert.equal(last.artifacts.at(-1)!.check!.corrected,true)
})
test('披露值不强求公式，计算方向和百分点不能混用',()=>{
  const fact={...doc,markdown:'原文披露收入同比下降10%[1]',evidenceIds:['a']}
  assert.equal(assess({...pass,facts:[{claim:'同比下降10%',source:1}]},fact,false).issues.length,0)
  const cases=[['收入同比增长10%','90/100-1','-10%','收入变化'],['差10个百分点','20%-10%','10%','增速差（百分点）']]
  for(const [markdown,expression,result,label] of cases){
    assert.ok(assess({...pass,calculations:[{expression,result,label,claim:markdown}]},{...doc,markdown},false).issues.length)
  }
})
test('情景可以退回原基准，已锁价部分与涨幅分开计算',async t=>{
  const {lab,done}=setup(t,{},true)
  const first=await done(lab.send({text:'@基本面 原采购额100亿元，涨幅15%，数量不变。'}).id)
  const scenario=await done(lab.send({text:'假如其中40%已锁价呢？'},first.id).id)
  assert.match(scenario.entries.at(-1)!.text,/9 亿元/)
  assert.equal(scenario.artifacts.at(-1)!.scenario,true)
  const baseline=await done(lab.send({text:'回到基准情景'},first.id).id)
  assert.equal(baseline.current,first.current)
  assert.equal(baseline.artifacts.length,2)
  const decline=await done(lab.send({text:'如果改变折旧年限？'},first.id).id)
  assert.match(decline.entries.at(-1)!.text,/离线案例/)
  assert.equal(decline.artifacts.length,2)
})
test('措辞变化不升版，关键数值、条件、材料变化时仍升版',()=>{
  const prev={markdown:'所以增长10%。',chart:[],evidenceIds:['a'],study:{constraints:['季度']}} as unknown as Artifact
  assert.equal(changed(prev,{...prev,markdown:'增长10%'},undefined,false),false)
  assert.equal(changed(prev,{...prev,markdown:'增长20%'},undefined,true),true)
  assert.equal(changed(prev,{...prev,evidenceIds:['b']},undefined,true),true)
  assert.equal(changed(prev,{...prev,study:{...prev.study!,constraints:['全年']}},undefined,true),true)
})
test('共享模型预算耗尽后不再派单，未解决的任务交给主编',async t=>{
  const {lab,done}=setup(t,{studioBudget:{calls:6},complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return plan
    if(p.phase==='work')return {message:'暂时不清楚',invites:[{role:'business',task:'供应商受到影响吗？'}]}
    return p.phase==='audit'?pass:doc
  }})
  const data=await done(lab.send({text:'政策如何影响供应商？'}).id)
  assert.equal(data.status,'ready')
  assert.match(data.runs![0].reason!,/预算/)
  assert.ok(data.runs![0].calls<=6)
  assert.ok(data.study.open.includes('供应商受到影响吗？'))
})
test('同预算、同介入点运行两种策略，并保留取消轮的消耗',async()=>{
  for(const kind of ['delivery','amendment','error'] as const)for(const strategy of ['dynamic','round-robin'] as const){
    const x=await experiment(kind,strategy)
    assert.equal(x.result.correct,true)
    assert.equal(x.result.evidence,2)
    assert.equal(x.result.corrected,kind==='error')
    if(kind==='amendment')assert.ok(x.result.cancelledCalls>0)
  }
})
test('三位研究员接受独立委托，按不同的材料返回可检查的结果',async t=>{
  for(const role of ['business','macro','fundamental'] as const){
    const asked:string[]=[]
    const {lab,done}=setup(t,{complete:async(_,raw)=>{
      const p=JSON.parse(raw);asked.push(p.role)
      const row=p.supplied.at(-1)
      return {message:row.content,markdown:row.content+'['+row.id+']',title:'核对'}
    }})
    const execute=async(content:string,id?:string)=>done(lab.send({audience:role,text:'核对该材料的说法',file:{name:'例子.txt',content}},id).id)
    const first=await execute('甲公司A19境内产量100')
    const second=await execute('甲公司A19境外产量110',first.id)
    assert.deepEqual(asked,[role,role])
    assert.match(second.artifacts[1].markdown,/A19境外产量110/)
    assert.equal(second.artifacts[1].parent,first.artifacts[0].id)
    assert.equal(lab.source(first.id,second.artifacts[1].evidenceIds[0]).text,'甲公司A19境外产量110')
  }
})
test('质疑只有发言的研究员，允许带着新材料补查，不把无人回应的分歧吞掉',async t=>{
  let seen=0
  const {lab,done}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan')return {...plan,jobs:[...plan.jobs,{role:'business',task:'核对生效日'}]}
    if(p.phase==='work'){
      if(p.role==='business')return {message:'这只是草案。',recheck:[{entry:2,reason:'请给出生效日。'}]}
      seen++
      return seen===1?{message:'已于本月生效。'}:{pass:true}
    }
    if(p.phase==='audit')return pass
    return {...doc,markdown:p.unresolved.join('')}
  }})
  const room=await done(lab.send({text:'规则什么时候适用？'}).id)
  assert.equal(seen,2)
  assert.ok(room.study.open.includes('请给出生效日。'))
  assert.equal(room.runs![0].steps.find(s=>s.kind==='challenge')?.state,'open')
  assert.equal(room.artifacts.at(-1)?.markdown,'请给出生效日。')
})
test('补充材料不废弃尚未交稿的独立调查，下一次主编分工拿到旧成果和新线索',async t=>{
  const entered=gate(),end=gate()
  let plans=0
  const {lab,done}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='plan'){
      plans++
      if(plans===1)return plan
      return {intent:'question',message:p.priorOutputs[0].title+'与'+p.supplied[0].content}
    }
    entered.release()
    await end.promise
    return doc
  }})
  const {id}=lab.send({text:'核对能源政策'})
  await entered.promise
  lab.send({text:'补充材料',file:{name:'补充.txt',content:'地方细则'}},id)
  end.release()
  const final=await done(id)
  assert.equal(plans,2)
  assert.equal(final.entries.at(-1)!.text,'政策对照与地方细则')
  assert.equal(final.artifacts.length,1)
  assert.equal(final.runs![0].reason,'纳入补充材料')
})
test('不把带货币单位、强调标记和不同减号的算式截成错误的后半段',()=>{
  for(const s of ['169 − (−691) = 860','169亿元 - (-691) = 860亿元','**169**[1] – (-691) = 860','甲 - (-691) = 860','169[2] − (−691) = 860']){
    assert.deepEqual(inspectDraft(s),[])
  }
  assert.equal(inspectDraft('169亿元 - (-691) = 870亿元').length,1)
  assert.equal(inspectDraft('1 − 1 / 1.15 = −13%').length,1)
})
test('明确只读附件时不开放搜索工具，仍允许读原文',async t=>{
  const seen:string[]=[]
  const {lab,done}=setup(t,{search:async()=>assert.fail('不应搜索'),chat:async(_,tools)=>{
    seen.push(...tools.map(tool=>(tool as {function:{name:string}}).function.name))
    return {role:'assistant',content:JSON.stringify({intent:'question',message:'请看附件[E1]'})}
  }})
  const room=await done(lab.send({text:'@情报 只用附件解释',file:{name:'文档',content:'原文'}}).id)
  assert.equal(room.status,'ready')
  assert.deepEqual(seen,['read'])
})
test('终审记录格式错误只重试终审，反馈不把错误 JSON 作为候选稿',async t=>{
  let checks=0
  const {lab,done}=setup(t,{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.phase==='solo')return doc
    checks++
    if(checks===1)return {...pass,verdict:'revise',issues:['calculations 中的表达式不应以逗号分隔']}
    if(p.correction?.priorDraft||p.draft.markdown!==doc.markdown)throw Error('错误草稿被用于重审')
    return pass
  }})
  const room=await done(lab.send({text:'@主编 核对并交稿'}).id)
  assert.equal(checks,2)
  assert.equal(room.status,'ready')
  assert.equal(room.artifacts[0].check?.corrected,false)
})
test('轻微的写作建议保留在终审说明，明确通过的稿件无需退修',()=>{
  const review=assess({...pass,issues:['历史比较还可扩充，但不影响本期结论。']},doc,false)
  assert.equal(review.issues.length,0)
  assert.match(review.check.note,/历史比较/)
  assert.doesNotMatch(instruction('macro','work',true),/evidenceIds|invites|recheck|markdown/)
})
