import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { DataService } from '../src/data/index.ts'
import { demo } from '../src/data/demo.ts'
import { key, listings, requirements } from '../src/data/model.ts'
import { industryHeadline, liveProviders, TooManyRequests } from '../src/data/live.ts'
import type { DataProvider } from '../src/data/index.ts'

const a = '002594.SZ', h = '01211.HK'
const start = Date.parse('2026-12-23T19:00:00+08:00')
const minute = 60_000

test('启用可选来源时无需等待一小时，关闭后不混入上一次的材料', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const service = (providers: DataProvider[]) => new DataService(db,'live',{now:()=>start,providers})
  const offline = service([])
  offline.add('a',a)
  await offline.collectDue()
  assert.equal(offline.evidence('a').length,0)
  const enabled = service([{
    name:'样例热度', supports: need => need.dataset === 'community' && need.variant === 'attention',
    fetch: async () => [{title:'热度',text:'测试',publishedAt:new Date(start).toISOString()}],
  }])
  await enabled.collectDue()
  assert.equal(enabled.evidence('a').length,1)
  const disabled = service([])
  assert.equal(disabled.evidence('a').length,0)
})

test('按证券、行业与主题去重。持仓重复添加、移除和重订不产生额外请求', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const service = new DataService(db,'demo', { now: () => start })
  assert.equal(service.catalog().length,5)
  assert.throws(() => service.add('a','missing'))
  service.add('a',a)
  service.add('a',h)
  service.add('a',h)
  service.add('b',h)
  assert.equal(service.holdings('a').length,2)
  assert.equal(service.sources('a').length,9)
  await service.collectDue()
  assert.equal(service.evidence('a').length,9)
  assert.equal(service.evidence('b').length,6)
  assert.equal(service.evidence('unknown').length,0)
  assert.ok(service.evidence('a').every(e => e.mode === 'demo' && !e.url && e.source.startsWith('演示·')))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM data_items').get()?.n,9)
  service.remove('a',h)
  service.remove('a',a)
  assert.equal(service.evidence('a').length,0)
  assert.equal(service.evidence('b').length,6)
  assert.equal(service.sources('a').length,0)
  service.add('a',a)
  assert.equal(service.evidence('a').length,6)
})

test('离线与联网的素材、任务、失败状态完全隔离，切换后保持持仓', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const offline = new DataService(db,'demo')
  offline.add('a',a)
  await offline.collectDue()
  const live = new DataService(db, 'live', { providers: [] })
  await live.collectDue()
  assert.equal(live.evidence('a').length,0)
  assert.equal(live.holdings('a')[0]?.symbol,a)
  assert.ok(live.sources('a').every(s => s.state === 'unsupported'))
  assert.equal(offline.evidence('a').length,6)
  assert.notEqual(key(requirements(listings[0]!, 'live')[0]!),key(requirements(listings[0]!, 'demo')[0]!))
})

test('并发认领和采集中新增持仓。并发调用不会重复抓取同一来源', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const calls: string[] = []
  const slow: DataProvider = { ...demo, async fetch(n,now,signal) {
    calls.push(key(n))
    await new Promise<void>(done => setImmediate(done))
    return demo.fetch(n,now,signal)
  } }
  const s = new DataService(db,'demo',{ providers:[slow] })
  s.add('a',a)
  const second = new DataService(db,'demo',{ providers:[slow] })
  const job = s.collectDue()
  s.add('a',h)
  await Promise.all([job,s.collectDue(),second.collectDue(),s.collectDue()])
  assert.equal(calls.length,9)
  assert.equal(new Set(calls).size,9)
  assert.equal(s.evidence('a').length,9)
})

test('模型建议有上下限，实测内容变化会修正频率，相同数据不算新变化', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let now = start, id = 1
  const p: DataProvider = { name:'测试', supports: n => n.dataset === 'quote',
    async fetch() { return [{ title:'快照', text:'价格 '+id, publishedAt:new Date(start).toISOString() }] } }
  const s = new DataService(db,'live',{ providers:[p],now:()=>now })
  s.add('a',a)
  const quote = () => s.sources('a').find(r => r.name==='测试')!
  await s.collectDue()
  s.applyCadence(quote().id,1,'按日内变化采集')
  assert.equal(quote().intervalMinutes,60)
  s.applyCadence(quote().id,120,'每两小时采集')
  assert.match(quote().reason,/AI 建议/)
  for (let i=0; i<3; i++) {
    now += 120*minute
    await s.collectDue()
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM data_items').get()?.n,1)
  assert.equal(quote().intervalMinutes,120)
  for (let i=0; i<3; i++) {
    id += 1
    now += 120*minute
    await s.collectDue()
  }
  assert.match(quote().reason,/加权平均/)
  assert.equal(quote().intervalMinutes,148)
  assert.equal(s.evidence('a').length,1)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM data_items').get()?.n,4)
})

test('上游限流暂缓再试，失败保留已核实材料并区分未更新和空列表', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let now=start, calls=0
  const p: DataProvider = { name:'测试',supports:n=>n.dataset==='quote', async fetch() {
    calls++
    if (calls === 1) return [{title:'已确认',text:'旧快照',publishedAt:new Date(now).toISOString()}]
    if (calls === 2) throw new TooManyRequests(3600)
    return []
  } }
  const s = new DataService(db,'live',{ providers:[p],now:()=>now })
  s.add('a',a)
  const status = () => s.sources('a').find(r=>r.name==='测试')!
  await s.collectDue()
  now+=360*minute
  await s.collectDue()
  assert.equal(status().state,'stale')
  assert.equal(s.evidence('a')[0]?.title,'已确认')
  now+=30*minute
  await s.collectDue()
  assert.equal(calls,2)
  now+=30*minute
  await s.collectDue()
  assert.equal(status().state,'ok')
  assert.equal(s.evidence('a').length,0)
})

test('日报复用 24 小时内已滚出首页的快讯，月度表没有修订时保留首次采集日期', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let now = start
  const p: DataProvider = { name:'测试', supports:n=>n.dataset==='industry' || n.dataset==='news',
    async fetch(n) {
      if (n.dataset==='news' && now!==start) return []
      return [{ title:'动态',text:'示例记录',publishedAt:new Date(now).toISOString() }]
    } }
  const s = new DataService(db,'live',{ providers:[p],now:()=>now })
  s.add('a',a)
  await s.collectDue()
  now+=180*minute
  await s.collectDue()
  assert.equal(s.evidence('a').length,2)
  now+=1440*minute
  await s.collectDue()
  const [single] = s.evidence('a')
  assert.equal(s.evidence('a').length,1)
  assert.equal(single?.kind,'industry')
  assert.equal(single?.publishedAt,new Date(start).toISOString())
  assert.equal(single?.fetchedAt,new Date(now).toISOString())
})

test('公开接口字段与来源限定，政策背景、公告代码、收盘时间及快讯正文', async t => {
  const scoped = liveProviders()
  const original = globalThis.fetch
  t.after(()=>{ globalThis.fetch = original })
  globalThis.fetch = async (src, init) => {
    const u = new URL(String(src))
    assert.equal(init?.redirect,'error')
    if (u.hostname==='www.cninfo.com.cn') {
      const row = { secCode:(init?.body as URLSearchParams).get('stock')!.split(',')[0],orgId:'gshk0001211',announcementTitle:'<b>经营</b>公告',
        announcementTime:start,adjunctUrl:'finalpage/2026-12-23/1234.PDF' }
      return Response.json({ announcements:[{ ...row,secCode:'600104' },{ ...row,adjunctUrl:'https://fake' },row] })
    }
    if (u.hostname==='np-anotice-stock.eastmoney.com') {
      const stock_code=u.searchParams.get('stock_list')
      return Response.json({data:{list:[{codes:[{stock_code}],art_code:'AN123',notice_date:'2026-12-23',title:'企业公告'}]}})
    }
    if (u.hostname==='np-weblist.eastmoney.com') {
      return Response.json({data:{fastNewsList:[{title:'乘用车零售更新',summary:'行业动态',showTime:'2026-12-23 15:00:00',code:12345}]}})
    }
    if (u.hostname==='sousuo.www.gov.cn') {
      const row = { title:'<em>汽车</em>置换政策',url:'http://www.gov.cn/a',ptime:start-86400_000*90 }
      return Response.json({ searchVO:{ catMap:{ bumenfile:{ listVO:[{...row,url:'https://fake.gov.cn.attacker.net/x'},row] } } } })
    }
    if (u.hostname==='qt.gtimg.cn') {
      const fields = Array(33).fill('')
      fields[2]='002594'; fields[3]='100'; fields[30]='20261223150000'; fields[32]='1.23'
      return new Response('v_sz002594="'+fields.join('~')+'";')
    }
    if (u.hostname==='zhibo.sina.com.cn') {
      const row = { id:1, rich_text:'【乘用车零售更新】汽车行业动态', create_time:'2026-12-23 15:00:00' }
      const entries = [
        { ...row,id:2,rich_text:'【金旺达目前人形机器人相关配件的收入占比是多少？粤宏远A回应】子公司同时生产汽车部件。' },
        { ...row,id:3,rich_text:'受访者提到其他业务。另有乘用车行业客户。' },
        { ...row,id:4,rich_text:'汽车企业转产人形机器人配件。' },
        { ...row,id:5,create_time:'2026-12-18 15:00:00' }, row,
      ]
      return Response.json({ result:{ data:{ feed:{ list:entries } } } })
    }
    throw Error('未允许的测试调用')
  }
  for (const n of requirements(listings[0]!, 'live')) {
    if (n.dataset==='industry' || n.dataset==='community') continue
    const rows = await scoped.find(p=>p.supports(n))!.fetch(n,start,new AbortController().signal)
    if(n.variant==='stream'){
      assert.equal(rows.length,4)
      const filtered=rows.filter(row=>industryHeadline(row.title))
      assert.deepEqual(filtered.map(r=>r.title),['乘用车零售更新'])
      continue
    }
    assert.equal(rows.length,1)
    if (n.dataset==='quote') assert.equal(rows[0]?.publishedAt,'2026-12-23T07:00:00.000Z')
    if (n.dataset==='news') assert.equal(rows[0]?.title,'乘用车零售更新')
    if (n.dataset==='policy') assert.match(rows[0]!.title,/背景文件/)
    assert.ok(rows[0]?.url?.startsWith('https://'))
  }
})
