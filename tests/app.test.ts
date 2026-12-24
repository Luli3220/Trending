import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Workspace, AppError, cnTime } from '../src/server/service.ts'
import { markdown } from '../src/server/export.ts'
import { runResearch } from '../src/research/index.ts'

// Node 为每个测试文件隔离进程。整个套件禁止意外触发外部模型和真实检索。
process.env.WC_LLM = '0'
process.env.WC_SEARCH = '0'
const denied = (status:number) => (err:unknown) => err instanceof AppError && err.status === status

test('即使配置了模型，演示也不会联网或继承真实定时',async t=>{
  const db=new DatabaseSync(':memory:')
  const saved={...process.env}
  t.after(()=>{db.close();process.env=saved})
  Object.assign(process.env,{WC_LLM:'1',DEEPSEEK_API_KEY:'fixture',WC_SEARCH:'1',WC_DATA:'live'})
  const fake=t.mock.method(globalThis,'fetch',async()=>{throw Error('禁止联网')})
  const demo=new Workspace(db,'demo')
  await demo.initialize()
  const live=new Workspace(db,'live')
  assert.equal(live.state().schedule.enabled,false)
  assert.equal(live.state().holdings.length,0)
  assert.equal(demo.state().latest?.author,'demo')
  assert.equal(demo.state().modelEnabled,false)
  assert.equal(fake.mock.callCount(),0)
})

test('首启、重复生成、撤订与归档，按 owner 和 mode 隔离',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws = new Workspace(db,'demo')
  await ws.initialize()
  const state = ws.state()
  assert.equal(state.holdings.length,3)
  assert.equal(state.reports.length,1)
  const r = state.latest!
  assert.equal(r.engine,'rules')
  assert.equal(r.sections.length,3)
  assert.equal(r.messages.filter(m=>m.stage==='independent').length,3)
  assert.ok(!r.messages.some(m=>m.role==='search'))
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
  assert.equal(reopened.state().holdings[0].symbol,'600104.SH')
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

test('旧版日报沿用设定时刻，升级后不擅自开启付费任务',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE app_schedule(owner TEXT,mode TEXT,enabled INTEGER,time TEXT,PRIMARY KEY(owner,mode)); INSERT INTO app_schedule VALUES ('local','live',1,'07:15')")
  assert.deepEqual(new Workspace(db,'live').state().schedule,{enabled:false,time:'07:15'})
})

test('旧持仓仅迁移一次，不为历史日报恢复行业采集任务',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE app_users(id TEXT PRIMARY KEY);
    INSERT INTO app_users VALUES ('local');
    CREATE TABLE data_holdings(owner TEXT,symbol TEXT);
    CREATE TABLE data_refs(owner TEXT,symbol TEXT,task TEXT);
    CREATE TABLE data_tasks(id TEXT,mode TEXT);
    INSERT INTO data_holdings VALUES('local','002594.SZ');
    INSERT INTO data_refs VALUES('local','002594.SZ','id');
    INSERT INTO data_tasks VALUES('id','live');`)
  const ws=new Workspace(db,'live')
  assert.equal(ws.state().holdings[0].name,'比亚迪')
  assert.equal(new Workspace(db,'demo').state().holdings.length,0)
  await ws.changeHolding('002594.SZ',false)
  assert.equal(new Workspace(db,'live').state().holdings.length,0)
  assert.equal(db.prepare('SELECT count(*) n FROM data_tasks').get()?.n,1)
})
