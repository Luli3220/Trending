import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Workspace, AppError, cnTime } from '../src/server/service.ts'
import { planIntervals } from '../src/server/plan.ts'
import { markdown } from '../src/server/export.ts'
import { runResearch } from '../src/research/index.ts'

// Node 为每个测试文件隔离进程。整个套件禁止意外触发外部模型和真实检索。
process.env.WC_LLM = '0'
process.env.WC_SEARCH = '0'
const denied = (status:number) => (err:unknown) => err instanceof AppError && err.status === status

test('切换模型后不继承离线定时，显式生成能走完整 JSON 协议并保存归档',async t => {
  const db = new DatabaseSync(':memory:')
  const saved = {...process.env}
  t.after(()=>{db.close();process.env=saved})
  const ws = new Workspace(db,'demo')
  ws.setSchedule(true,'00:00')
  process.env.WC_LLM = '1'
  process.env.WC_CADENCE_AI = '1'
  process.env.WC_LLM_URL = 'http://127.0.0.1:4321/v1/chat/completions'
  process.env.WC_LLM_KEY = 'fixture-only'
  const model = t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const prompt = JSON.parse(JSON.parse(String(init.body)).messages[1].content)
    const answer = Array.isArray(prompt)
      ? { items: prompt.map(i => ({index:i.index, minutes:300, reason:'样例源'})) }
      : prompt.stage === 'editor' ? {headline:'测试日报', brief:'交叉核对完成。',leadEvidenceIds:['E1'],paragraphs:[{text:'测试段落',evidenceIds:['E1']}], watch:['跟踪新披露']}
      : {title:'检查材料', action:'PASS', summary:'已检查。', full:'样例完整发言。', evidenceIds:[prompt.evidence[0].id]}
    return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]})
  })
  const ai = new Workspace(db,'demo')
  await ai.initialize()
  await ai.tick()
  assert.equal(ai.state().schedule.enabled,false)
  assert.equal(model.mock.callCount(),0)
  const r = await ai.generate()
  assert.equal(model.mock.callCount(),10)
  assert.equal(r.messages.length,8)
  assert.equal(r.engine,'llm')
  assert.equal(ai.report(r.id).headline,'测试日报')
  assert.ok(ai.state().sources.every(s=>s.reason.includes('样例源')))
})

test('首启、重复生成、撤订与归档，按 owner 和 mode 隔离',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws = new Workspace(db,'demo')
  await ws.initialize()
  const state = ws.state()
  assert.equal(state.holdings.length,3)
  assert.equal(state.sources.length,12)
  assert.equal(state.reports.length,1)
  const r = state.latest!
  assert.equal(r.engine,'rules')
  assert.equal(r.sections.length,4)
  assert.equal(r.messages.filter(m=>m.stage==='independent').length,4)
  assert.ok(r.messages.some(m=>m.role==='search'))
  assert.ok(r.messages.every(m=>m.evidenceIds.every(id=>r.evidence.some(e=>e.id===id))))
  assert.match(markdown(r), /演示数据/)
  assert.ok(markdown(r).includes('企业基本面'))
  await ws.changeHolding('002594.SZ',false)
  assert.equal(ws.state().holdings.length,2)
  assert.equal(ws.report(r.id).holdings.length,3)
  const next = await ws.generate()
  assert.equal(next.id,r.id)
  assert.equal(ws.state().reports.length,1)
  assert.equal(next.holdings.length,2)
  assert.ok(next.evidence.every(e=>!e.symbols.includes('002594.SZ')))
  const second = new Workspace(db,'demo',{owner:'second',seed:false})
  assert.equal(second.state().holdings.length,0)
  assert.throws(()=>second.report(r.id),denied(404))
  const live = new Workspace(db,'live')
  assert.equal(live.state().reports.length,0)
  assert.throws(()=>live.report(r.id),denied(404))
  const restored = new Workspace(db,'demo')
  assert.equal(restored.state().holdings.length,2)
  assert.deepEqual(restored.report(r.id),next)
})

test('北京时间到点只生成一次，停用后不补发，次日保留历史',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let now = new Date()
  now.setUTCDate(now.getUTCDate()+2)
  now.setUTCHours(10,59,59,0)
  const ws = new Workspace(db,'demo',{clock:()=>now})
  ws.setSchedule(true,'19:00')
  assert.equal(cnTime(now).time,'18:59')
  await ws.tick()
  assert.equal(ws.state().reports.length,0)
  now = new Date(now.getTime()+1000)
  await Promise.all([ws.tick(),ws.tick(),ws.tick()])
  assert.equal(ws.state().reports.length,1)
  const id = ws.state().latest!.id
  await ws.tick()
  now = new Date(now.getTime()+86_400_000)
  ws.setSchedule(false,'19:00')
  await ws.tick()
  assert.equal(ws.state().reports.length,1)
  ws.setSchedule(true,'19:00')
  await ws.tick()
  assert.equal(ws.state().reports.length,2)
  assert.notEqual(ws.state().latest!.id,id)
  assert.equal(ws.report(id).id,id)
  assert.throws(()=>ws.setSchedule(true,'24:00'),denied(400))
})

test('无持仓拒绝空报告，不自动恢复默认持仓；生成期间拒绝并发改写',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws = new Workspace(db,'demo')
  const current = ws.generate()
  await assert.rejects(ws.generate(),denied(409))
  await assert.rejects(ws.changeHolding('600104.SH',true),denied(409))
  await current
  for (const h of ws.state().holdings) await ws.changeHolding(h.symbol,false)
  await assert.rejects(ws.generate(),denied(400))
  await assert.rejects(ws.changeHolding('XXX',true),denied(400))
  const reopened = new Workspace(db,'demo')
  assert.equal(reopened.state().holdings.length,0)
  await reopened.changeHolding('600104.SH',true)
  assert.equal(reopened.state().sources.length,6)
})

test('同日重生成失败时原有日报不被破坏', async t=>{
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let fail = false
  const ws = new Workspace(db,'demo',{research:async input=>{
    if (fail) throw new Error('编辑阶段失败')
    return runResearch(input,{complete:null,search:null})
  }})
  const snapshot = await ws.generate()
  fail = true
  await assert.rejects(ws.generate(),/编辑阶段失败/)
  assert.deepEqual(ws.state().latest,snapshot)
  assert.equal(ws.state().busy,false)
})

test('AI 周期按来源分组，同一任务只请求一次，异常响应不接管计划',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws = new Workspace(db,'demo')
  const sources = ws.state().sources
  const calls:string[] = []
  const complete = async (_system:string, user:string) => {
    calls.push(user)
    const names = JSON.parse(user)
    assert.equal(names.length,6)
    assert.ok(!user.includes('002594'))
    return {items:[{index:0,minutes:500,reason:'示例'},{index:1,minutes:-1,reason:'不合法'}]}
  }
  const values:number[] = []
  for (let i=0;i<2;i++) await planIntervals(db,sources,(_id,min)=>values.push(min),complete)
  assert.equal(calls.length,1)
  assert.deepEqual(values,[500,500,500])
})
