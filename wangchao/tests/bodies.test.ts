import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { DataService } from '../src/data/index.ts'
import { selectFilings } from '../src/data/live.ts'
import { filingMaterial } from '../src/data/pdf.ts'
import type { DataProvider,Material } from '../src/data/model.ts'
import { EvidenceDesk } from '../src/research/evidence.ts'
import { runResearch } from '../src/research/index.ts'
import { checkReport } from '../src/research/check.ts'
import type {Evidence,ResearchInput} from '../src/contracts.ts'

const at='2026-12-23T08:08:00Z'
const row:Material={title:'以旧换新补贴细则',url:'https://www.gov.cn/zhengce/zhengceku/202512/content_123.htm',
  text:'自2026年1月1日起执行。',publishedAt:at,
  body:{kind:'policy',locator:'第十条',text:'自2026年1月1日起执行。'+'申请人。'.repeat(150)+'报废车辆申请渠道需核对平台。',originalLength:630}}
const policy:Evidence={...row,kind:'policy',fetchedAt:at,id:'policy-fixture',symbols:[],source:'示例',mode:'live'}
const input:ResearchInput={date:'2026-12-23',evidence:[policy],mode:'live',holdings:[{name:'比亚迪',symbol:'002594.SZ',issuerId:'BYD'}]}

test('最近的股本变动不能挤掉季报和产销公告，防止重复加入',()=>{
  const rows=['翌日披露','股本','股份变动','股本','11月交付更新','季度财务业绩','10月交付更新'].map((title,i)=>({...row,title,url:'https://example.com/'+i}))
  assert.deepEqual(selectFilings(rows).map(r=>r.title),['翌日披露','股本','股份变动','季度财务业绩','11月交付更新'])
  assert.equal(selectFilings([rows[4],rows[5]]).length,2)
})

test('逐字绘制两次的财务字段能够匹配，重复数字不被误删',()=>{
  const page='• 第三季度的收收入入總總額額為人民幣288億元。\n• 本期的毛毛利利率率為16.7%。\n'+'其他资料'.repeat(19)
  const r=filingMaterial({...row,body:undefined,title:'未经审计财务业绩'},{pages:[page],total:1})
  assert.match(r.text,/收入總額為人民幣288億元/)
  assert.match(r.text,/毛利率為16.7%/)
})

test('跨轮询复用同一正文，缓存过期且提取失败时只能看到索引',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let now=Date.parse(at), hits=0
  const provider:DataProvider={name:'样例',supports:n=>n.dataset==='policy',fetch:async()=>{
    hits++
    return hits===1?[row]:[{...row,body:undefined,title:'背景文件 · '+row.title,text:'仅索引'}]
  }}
  const svc=new DataService(db,'live',{providers:[provider],now:()=>now})
  svc.add('local','002594.SZ')
  const fake=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}))
  await svc.collectDue()
  now+=12*3600_000
  await svc.collectDue()
  assert.equal(svc.evidence('local')[0].body?.text,row.body!.text)
  assert.equal(fake.mock.callCount(),0)
  now+=12*3600_000
  await svc.collectDue()
  assert.equal(svc.evidence('local')[0].body,undefined)
  assert.equal(fake.mock.callCount(),1)
})

test('仅本地检索也能找到摘录以外的段落，联网结果按网址去重',async()=>{
  const desk=new EvidenceDesk(input,async()=>[{...policy,id:'same'}])
  const a=await desk.investigate('报废车辆申请渠道','macro','m7',new Set())
  assert.match(a.full,/需核对平台/)
  assert.deepEqual(a.evidenceIds,[policy.id])
})

test('正文不整篇发送，模型编号可回查，统一北京时间，冲突日期被校验且原发言不变',async()=>{
  let received:any
  const r=await runResearch(input,{complete:async (_sys,body)=>{
    const p=JSON.parse(body)
    if(p.stage==='editor')return {headline:'细则明年生效',brief:'1月1日才生效',watch:['待核实']}
    if(p.stage==='independent') received=p
    return {action:'PASS',title:'补贴细则',summary:'细则尚未生效',full:'当前尚未生效。',evidenceIds:['E1']}
  },search:null})
  assert.ok(!JSON.stringify(received).includes('需核对平台'))
  assert.equal(received.evidence[0].publishedAt,'2026-12-23 16:08:00')
  assert.equal(received.effectiveDates[0].status,'已到执行日期')
  assert.deepEqual(r.sections[0].evidenceIds,[policy.id])
  const future=structuredClone(r)
  checkReport(future,'2025-12-30',input.holdings)
  assert.match(future.headline,/明年生效/)
  checkReport(r,input.date,input.holdings)
  assert.doesNotMatch(r.headline,/明年/)
  assert.match(r.brief,/2026-01-01/)
  assert.equal(r.messages[0].full,'当前尚未生效。')
})
