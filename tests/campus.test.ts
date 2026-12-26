import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {CampusPool,CapacityError} from '../src/server/campus.ts'
import {chat,modelLabel,modelEnabled} from '../src/server/model.ts'

function gate(){
  let release!:()=>void
  const promise=new Promise<void>(r=>{release=r})
  return {promise,release}
}

test('同一账号串行，两账号可以并行，后续请求优先复用空闲账号',async()=>{
  const pool=new CampusPool(2)
  const active=new Set<number>()
  const hold=gate()
  const order:number[]=[]
  const jobs=[0,1,2,3].map(n=>pool.run(async i=>{
    assert.ok(!active.has(i))
    active.add(i)
    order.push(i)
    if(n===0)await hold.promise
    active.delete(i)
    return n
  }))
  await tick()
  assert.deepEqual(order,[0,1,1,1])
  hold.release()
  assert.deepEqual(await Promise.all(jobs),[0,1,2,3])
  assert.equal(await pool.run(async i=>i),0)
})

test('429 遵守单账号 Retry-After，第二账号继续工作，冷却结束后恢复轮流调度',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000})
  const pool=new CampusPool(2)
  const order:number[]=[]
  const job=async (i:number)=>{
    order.push(i)
    if(order.length===1)throw new CapacityError(429,'15')
    return i
  }
  assert.equal(await pool.run(job),1)
  t.mock.timers.tick(14900)
  assert.equal(await pool.run(job),1)
  t.mock.timers.tick(100)
  assert.equal(await pool.run(job),0)
  assert.deepEqual(order,[0,1,1,0])
})

test('503 后禁止切号抢跑，退避后先探测再恢复并发',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000})
  const pool=new CampusPool(2)
  const hold=gate()
  const order:number[]=[]
  const job=async (i:number)=>{
    order.push(i)
    if(order.length===1)throw new CapacityError(503,new Date(Date.now()+10000).toUTCString())
    if(order.length===2)await hold.promise
  }
  const first=pool.run(job)
  await tick()
  const second=pool.run(job)
  t.mock.timers.tick(9900)
  await tick()
  assert.equal(order.length,1)
  t.mock.timers.tick(100)
  await tick()
  assert.equal(order.length,2)
  hold.release()
  await Promise.all([first,second])
  assert.equal(order.length,3)
})

test('排队时取消立即结束，不发出已取消的请求，持续拥塞也会退出',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000})
  const pool=new CampusPool(1)
  const hold=gate()
  const first=pool.run(()=>hold.promise)
  const ac=new AbortController()
  const next=pool.run(async()=>assert.fail('不应发出请求'),ac.signal)
  ac.abort()
  await assert.rejects(next,{name:'AbortError'})
  hold.release()
  await first
  let count=0
  const failed=assert.rejects(pool.run(async()=>{count++;throw new CapacityError(503)}),CapacityError)
  for(let i=0;i<6;i++){await tick();t.mock.timers.tick(40000)}
  await failed
  assert.equal(count,6)
})

test('模型适配层轮换两把学校凭证，不把第二把发给其他服务，重复凭证自动去重',async t=>{
  const saved={...process.env}
  t.after(()=>{process.env=saved})
  Object.assign(process.env,{WC_LLM:'1',WC_LLM_MODEL:'ecnu-max',WC_LLM_KEY:'primary',WC_ECNU_KEY_2:'secondary',
    WC_LLM_URL:'https://chat.ecnu.edu.cn/open/api/v1/chat/completions',DEEPSEEK_API_KEY:'search-only'})
  const sent:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:URL,init:RequestInit)=>{
    const key=new Headers(init.headers).get('Authorization')
    sent.push(url.hostname+' '+key)
    if(sent.length===3)return new Response(null,{status:429,headers:{'Retry-After':'75'}})
    return Response.json({choices:[{message:{role:'assistant',content:'ok'}}]})
  })
  assert.match(modelLabel()!,/双账号/)
  for(let n=0;n<3;n++)await chat([],[],'high')
  assert.deepEqual(sent,['primary','secondary','primary','secondary'].map(k=>'chat.ecnu.edu.cn Bearer '+k))
  process.env.WC_LLM_URL='https://example.org/v1/chat/completions'
  await chat([],[],'high')
  assert.equal(sent.at(-1),'example.org Bearer primary')
  process.env.WC_LLM_URL='https://chat.ecnu.edu.cn/open/api/v1/chat/completions'
  process.env.WC_ECNU_KEY_2=' primary '
  assert.doesNotMatch(modelLabel()!,/双账号/)
  delete process.env.WC_LLM_KEY
  delete process.env.WC_LLM_URL
  delete process.env.WC_LLM_MODEL
  assert.equal(modelEnabled(),false)
})
