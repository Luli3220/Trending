import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import type {Evidence} from '../src/contracts.ts'
import {DataService} from '../src/data/index.ts'
import {listings} from '../src/data/model.ts'
import {buildDossier,extractFacts,identity,peers,Profiles} from '../src/search/profile.ts'

process.env.WC_SEARCH='0'
process.env.WC_LLM='0'
const now=Date.parse('2026-12-23T19:00:00+08:00')
const at=new Date(now).toISOString()
const a=listings[0],h=listings[2]
const filing=(id:string,title:string,stock=a):Evidence=>({id,title,text:title,kind:'filing',
  symbols:[stock.symbol],url:'https://static.cninfo.com.cn/'+id,mode:'live',
  publishedAt:at,fetchedAt:at,source:'巨潮资讯'})

test('同一发行人共享建档，强制失败保留旧档，资料不完整次日重试，完整档案七天后刷新',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let n=0
  const store=new Profiles(db,'demo',async (id,mode,at)=>{
    n++
    if(n===2) throw Error('断网')
    const d=await buildDossier(id,mode,at)
    if(n===3) d.gaps=['资料不完整']
    return d
  })
  const [first,second]=await Promise.all([store.get(a.issuerId,now),store.get(h.issuerId,now)])
  assert.deepEqual(first,second)
  assert.deepEqual(first.dossier.listings,[a.symbol,h.symbol])
  assert.equal((await store.get('BYD',now+6*86400_000)).status,'复用')
  const failed=await store.get('BYD',now+7*86400_000,true)
  assert.equal(failed.status,'沿用旧档')
  assert.deepEqual(failed.dossier,first.dossier)
  for(const day of [8,9])assert.equal((await store.get('BYD',now+day*86400_000)).status,'重建')
  assert.equal(n,4)
  assert.equal((await store.get('BYD',now+16*86400_000)).status,'重建')
})

test('代码不符时拒绝公司概况，板块失败仅接受同行业样本',async t=>{
  const responses=[
    {jbzl:{agdm:'600104',agjc:'比亚迪',gsmc:'错误公司'}},
    {data:{f57:'002594',f58:'比亚迪',f127:'乘用车'}},
    {data:{diff:{0:{f12:'BK1262',f14:'乘用车'}}}},
    {data:{diff:[]}},
    {data:{diff:[{f12:'002594',f14:'比亚迪',f100:'乘用车'},{f12:'600104',f14:'上汽集团',f100:'乘用车'},
      {f12:'300750',f14:'宁德时代',f100:'电池'}]}},
  ]
  t.mock.method(globalThis,'fetch',async()=>Response.json(responses.shift()))
  const signal=new AbortController().signal
  await assert.rejects(identity(a,signal))
  const group=await peers(a,signal)
  assert.match(group.method,/样本/)
  assert.deepEqual(group.peers,['上汽集团'])
})

test('原词与页码可定位，合作与本地生产需要明确表述，排除展望',()=>{
  const facts=extractFacts('BYD','【第9页】本集团业务覆盖消费类电池、动力电池和储能电池等领域。'+
    '【第11页】已在巴西、泰国等地投入本地生产。未来可能在欧洲探索。旗下方程豹品牌。公司与甲方科技签订协议。')
  assert.deepEqual(facts.map(f=>f.term),['动力电池','储能','巴西','泰国','方程豹','甲方科技'])
  assert.ok(facts.every(f=>f.quote.includes(f.term)))
  assert.equal(facts.at(-1)?.page,11)
  assert.deepEqual(facts.filter(f=>f.kind==='合作').map(f=>f.term),['甲方科技'])
})

test('A/H 持仓主动订阅两个上市地的披露和档案主题，其他市场的价格隔离，撤销旧主题不影响别人',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const s=new DataService(db,'live',{providers:[]})
  s.add('u',h.symbol,'动力电池')
  s.add('v',a.symbol,'动力电池')
  const ids=(u:string)=>s.sources(u).map(s=>s.id)
  assert.ok(ids('u').some(k=>k.includes('filing:security:002594.SZ:listing')))
  assert.ok(!ids('u').some(k=>k.includes('quote:security:002594.SZ')))
  assert.equal(db.prepare("SELECT COUNT(*) n FROM data_tasks WHERE id LIKE '%动力电池%'").get()?.n,1)
  s.add('u',h.symbol,'储能')
  assert.ok(ids('u').some(k=>k.includes('储能')))
  assert.ok(!ids('u').some(k=>k.includes('动力电池')))
  assert.ok(ids('v').some(k=>k.includes('动力电池')))
})
