import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import type {Evidence} from '../src/contracts.ts'
import {DataService} from '../src/data/index.ts'
import {listings} from '../src/data/model.ts'
import {buildDossier,extractFacts,identity,peers,Profiles} from '../src/search/profile.ts'
import {sales,screen} from '../src/search/audit.ts'
import {Workspace} from '../src/server/service.ts'
import {measure,modelReceipt,searchReceipt} from '../src/server/usage.ts'
import {verifyFigures} from '../src/research/check.ts'
import {runResearch} from '../src/research/index.ts'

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

test('同月 A/H 快报合并，更正独立；档案品牌、政策和同行有解释，其他主体与噪音不入选',async()=>{
  const d=await buildDossier('BYD','demo',now)
  d.group={name:'乘用车',method:'样本',url:'',peers:['长城汽车']}
  const news=(id:string,title:string,kind:Evidence['kind']='news'):Evidence=>({...filing(id,title),symbols:[],kind})
  const records=[filing('a','2026年11月产销快报'),filing('b','自愿公告2026年11月产销快报',h),
    filing('c','更正 2026年11月产销快报'),filing('d','2026年11月产销快报',listings[1]),
    news('e','腾势发布新车型'),news('f','长城汽车发布财报'),news('g','动力电池回收规范','policy'),
    news('i','仰望星空'),news('j','与持仓无关的天气简讯'),news('k','腾势发布新车型')]
  const {audit,evidence}=screen(records,d,[h],now)
  assert.deepEqual([audit.input,audit.discarded.length,audit.merged,audit.events.length],[9,2,2,5])
  assert.ok(audit.events[0].lead.title.startsWith('更正'))
  assert.equal(audit.events.filter(g=>g.lead.reason.startsWith('档案')).length,3)
  assert.ok(audit.events.at(-1)?.lead.reason.includes('仅供比较'))
  assert.ok(evidence.every(e=>e.kind!=='filing'||e.symbols[0]===h.symbol))
  assert.equal(screen(records,d,[h],now,audit.events.map(g=>g.key)).audit.events.filter(e=>e.fresh).length,0)
})

test('旧版产销口径回归，核对累计同比并拒绝错列或无表头材料',()=>{
  const row='产量 销量 累计同比 累计同比 合计 200 400 800 1000 -20% 300 250 900 1000 -10%'
  const result=sales(row)!
  assert.deepEqual([result.current,result.yoy,result.cumulative],[300,20,-10])
  assert.equal(sales(row.replace('-10%','-9%')),undefined)
  assert.equal(sales(row.slice(row.indexOf('合计'))),undefined)
  const header='本月 去年同期 本年累计 去年累计 累计同比'
  const raw='【第1页】\n产量 销量\n项目类别 '+header+' '+header+'\n合计 500,229 474,175 4,127,279 4,117,552 0.24% 500,170 480,186 4,121,914 4,182,038 -1.44%'
  assert.equal(sales(raw.replace('本月 去年同期','去年同期 本月')),undefined)
  const check=sales(raw)!
  const example=readFileSync(new URL('../examples/BYD-report.md',import.meta.url),'utf8')
  assert.ok(example.includes('同比增长 '+check.yoy+'%，累计同比 '+check.cumulative+'%'))
})

test('独立重检与建档不改写日报，移除后可回放；跨用户和模式不可见',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const ws=new Workspace(db,'demo',{seed:false})
  await ws.changeHolding(a.symbol,true)
  const report=await ws.generate()
  const found=ws.searchRun(report.searches![0].id)
  const other=await ws.search(a.symbol,true)
  assert.equal(other.fresh,0)
  assert.equal(other.status,'重建')
  assert.equal(ws.state().searches?.length,3)
  assert.deepEqual(ws.report(report.id),report)
  await ws.changeHolding(a.symbol,false)
  assert.deepEqual(ws.searchRun(found.id),found)
  await assert.rejects(ws.search(a.symbol,false))
  assert.throws(()=>new Workspace(db,'demo',{owner:'v'}).searchRun(found.id))
  assert.throws(()=>new Workspace(db,'live').searchRun(found.id))
})

test('不支持的金额、数量与跟踪问题回退，原发言保持不变',async()=>{
  const e={...filing('1','企业简报'),text:'月销量 500,170 辆，累计同比 -1.44%。'}
  const result=await runResearch({holdings:[a],mode:'live',date:at.slice(0,10),evidence:[e]},{complete:null,search:null})
  const before=structuredClone(result.messages)
  result.engine='llm'
  result.sections[1].summary='增长 888 万辆'
  result.headline='营收 1000 亿元'
  result.watch=['能突破 888 万辆吗？','累计同比下降 1.44% 吗？']
  verifyFigures(result)
  assert.equal(result.engine,'mixed')
  assert.doesNotMatch(result.headline,/1000/)
  assert.equal(result.sections[1].full,e.text)
  assert.deepEqual(result.watch,['累计同比下降 1.44% 吗？'])
  assert.deepEqual(result.messages,before)
})

test('用量按运行隔离，缺少服务商回执时不显示零元',async()=>{
  const [one,two]=await Promise.all([
    measure(async u=>{await Promise.resolve();modelReceipt({prompt_tokens:100,completion_tokens:10,prompt_cache_hit_tokens:50},true);searchReceipt(2);return u}),
    measure(async u=>{modelReceipt(undefined,false);return u}),
  ])
  assert.equal(one.input,100)
  assert.equal(one.estimate,.005182)
  assert.equal(two.searchCalls,0)
  assert.equal(two.estimate,null)
})

test('跨年比较要两份同口径正式原文，引用可回查，单一索引或草案不比较',async()=>{
  const policy=(id:string,title:string,text:string):Evidence=>({...filing(id,title),
    kind:'policy',symbols:[],topic:'汽车以旧换新',body:{kind:'policy',text,locator:'第一条',originalLength:text.length}})
  const old=policy('previous','2025年汽车以旧换新工作','对报废上述符合条件旧车并购买新能源乘用车的，补贴2万元；')
  old.publishedAt='2025-01-13T00:00:00Z'
  const next=policy('new','2026年汽车以旧换新补贴实施细则','对报废上述符合条件旧车并购买新能源乘用车的，按新车销售价格（价税合计，下同）的12%给予补贴，补贴金额最高2万元。')
  const d=await buildDossier('BYD','demo',now)
  const compare=(a:Evidence,b:Evidence)=>screen([a,b],d,[h],now).evidence.find(e=>e.id==='new')!
  assert.equal(compare(old,next).relatedId,old.id)
  assert.match(compare(old,next).text,/跨年对照/)
  assert.ok(!compare({...old,body:undefined},next).relatedId)
  assert.ok(!compare(old,{...next,title:next.title+'（草案）'}).relatedId)
  assert.ok(!compare(old,{...next,body:{...next.body!,text:next.body!.text.replace('报废','转让')}}).relatedId)
})
