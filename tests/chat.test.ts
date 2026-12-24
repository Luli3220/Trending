import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Workspace} from '../src/server/service.ts'
import {discussInRoom,eligible} from '../src/research/chat.ts'
import type {ChatRecord} from '../src/contracts.ts'

process.env.WC_LLM='0'
process.env.WC_SEARCH='0'
const start={participants:['fundamental','macro','sentiment'],scope:'all',question:'降价传闻可信吗？'}
const settle=()=>new Promise<void>(resolve=>setImmediate(resolve))

test('从日报发起群聊，材料和历史按用户及模式隔离，追问不会修改日报',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws=new Workspace(db,'demo')
  await ws.initialize()
  const report=ws.state().latest!
  const body={...start,reportId:report.id,createdAt:report.createdAt,index:0}
  assert.throws(()=>ws.sendChat(undefined,{...body,createdAt:'stale'}))
  assert.throws(()=>ws.sendChat(undefined,{...body,participants:['macro','macro']}))
  assert.throws(()=>ws.sendChat(undefined,{...body,index:999}))
  const {id}=ws.sendChat(undefined,body)
  await settle()
  const r=ws.chat(id)
  assert.equal(r.status,'done')
  assert.equal(r.source?.point,report.insights![0].title)
  assert.equal(r.posts[1].speaker,'sentiment')
  assert.equal(r.posts.at(-1)?.speaker,'group')
  assert.throws(()=>new Workspace(db,'demo',{owner:'other'}).chat(id))
  assert.throws(()=>new Workspace(db,'live').chat(id))
  assert.throws(()=>ws.sendChat(id,{...start,round:0}))
  ws.sendChat(id,{...start,round:1,question:'只看公司公告，确认公司销量。'})
  await settle()
  const next=ws.chat(id)
  assert.equal(next.scope,'filings')
  assert.equal(next.round,2)
  const allowed=eligible(next)
  assert.ok(allowed.length&&allowed.every(x=>x.kind==='filing'))
  const posts=next.posts.filter(p=>p.round===2)
  assert.ok(posts.some(p=>p.refs.length))
  assert.ok(posts.every(p=>p.refs.every(ref=>allowed.some(e=>e.id===ref))))
  assert.deepEqual(ws.report(report.id),report)
  assert.equal(new Workspace(db,'demo').chats()[0]?.id,id)
})

test('模型可指定下一位复核者，复核读取前文，越界引用降级',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws=new Workspace(db,'demo')
  await ws.initialize()
  const {id}=ws.sendChat(undefined,{...start,question:'销量与交付有什么区别？'})
  const r=ws.chat(id)
  ws.stopChat(id)
  await settle()
  assert.equal(ws.chat(id).status,'stopped')
  const calls:string[]=[]
  const prompts:any[]=[]
  await discussInRoom(r,{active:()=>true,publish:()=>{},complete:async(_,json)=>{
    const p=JSON.parse(json)
    calls.push(p.role);prompts.push(p)
    return {summary:'需要核实销量范围',full:'仅有批发数据，需对照零售。',evidenceIds:[p.role==='macro'?'E999':'E1'],
      next:'sentiment',request:'检查降价的证据'}
  }})
  assert.deepEqual(calls,['fundamental','sentiment','macro','group'])
  assert.match(prompts[1].task,/检查降价/)
  assert.match(prompts[1].discussion[0].text,/对照零售/)
  assert.ok(r.posts.find(p=>p.speaker==='macro')?.rules)
  assert.ok(!JSON.stringify(r.posts).includes('E999'))
})

test('补充条件替代未完成轮次，迟到的答复无法写入新一轮',async t=>{
  const db=new DatabaseSync(':memory:')
  const env={...process.env}
  t.after(()=>{db.close();process.env=env})
  const ws=new Workspace(db,'demo')
  await ws.initialize()
  process.env.WC_LLM='1'
  process.env.WC_LLM_URL='http://localhost:4321/test'
  process.env.WC_LLM_KEY='mock'
  let release!:()=>void
  const gate=new Promise<void>(r=>{release=r})
  let n=0
  t.mock.method(globalThis,'fetch',async()=>{
    const first=n++===0
    if(first)await gate
    const answer={summary:first?'过期答复':'已调整',full:'按有效材料核对',evidenceIds:['E1']}
    return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]})
  })
  const {id}=ws.sendChat(undefined,start)
  await settle()
  assert.equal(n,1)
  ws.sendChat(id,{...start,round:1,scope:'filings',question:'只考虑公告。'})
  release()
  await settle()
  const room=ws.chat(id)
  assert.equal(room.round,2)
  assert.equal(room.status,'done')
  assert.ok(room.posts.some(p=>p.text.includes('已调整')))
  assert.ok(!room.posts.some(p=>p.text.includes('过期答复')))
})

test('仅用原文时排除索引、网页摘要和未授权的联网',async()=>{
  const r:ChatRecord={id:'test',title:'查证',updated:'',status:'active',round:1,participants:['macro','market'],
    scope:'official',web:false,mode:'live',holdings:[],
    posts:[{speaker:'user',id:1,at:'',round:1,refs:[],text:'需要原件'}],
    evidence:[{kind:'policy',source:'示例',title:'只有标题',id:'p1',publishedAt:'2025-01-01',text:'',symbols:[],fetchedAt:'2025-01-01',mode:'live'}]}
  assert.equal(eligible(r).length,0)
  let calls=0
  await discussInRoom(r,{complete:null,active:()=>true,publish:()=>{},search:async()=>{calls++;return []}})
  assert.equal(calls,0)
  assert.match(r.posts.at(-1)!.text,/没有可用材料/)
})
