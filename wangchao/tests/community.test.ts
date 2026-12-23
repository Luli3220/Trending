import test from 'node:test'
import assert from 'node:assert/strict'
import { collectPosts } from '../src/data/community.ts'
import { TooManyRequests } from '../src/data/model.ts'

const now = Date.parse('2026-12-23T20:00:00+08:00')
const listing = {
  post_id: 12345678, stockbar_code: 'hk09866', post_type: 0, post_state: 0,
  post_title: '蔚来换电体验和服务的个人观察', post_publish_time: '2026-12-23 13:22:10',
  user_nickname: '个人名称', user_id: '不采集的个人信息',
}
const content = '<p>蔚来换电体验有改善，晚高峰服务区的换电排队时间仍然较长。</p>' +
  '<p>@某某同学 分享了个人看法。<script>untrusted()</script><img src="//example.invalid"></p>'
const article = { ...listing, post_guba: {stockbar_code:listing.stockbar_code}, post_content:content }
const list = (rows: unknown[]) =>
  new Response('<script>var article_list='+JSON.stringify({re:rows})+';var intelligenceList=[];</script>')
const detail = (record: unknown) =>
  new Response('<script>var post_article='+JSON.stringify(record).replaceAll('</script>','<\\/script>')+'</script>')

test('公开股吧只读取对应公司原帖，剔除旧帖、广告、转帖和自动快讯，同时清理用户信息',async t=>{
  const records = [
    {...listing, post_id: 12345679, post_publish_time:'2026-12-16 19:59:59',post_last_time:'2026-12-23 19:59:59'},
    {...listing, post_id: 12345680, post_publish_time:'2026-12-24 10:00:00'},
    {...listing, post_id: 12345681, post_type:1},
    {...listing, post_id: 12345682, stockbar_code:'hk02015'},
    {...listing, post_id: 12345683, post_title:'蔚来换电体验领福利，请扫码私信'},
    {...listing, post_id: 12345684, source_post_id:1234},
    {...listing, post_id: 12345685, post_title:'下午到海边看看风景安排旅行'},
    {...listing, post_id:'../invalid'},
    listing, listing,
  ]
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    calls.push(url)
    assert.equal(init.redirect,'error')
    return url.includes('/list,') ? list(records) : detail(article)
  })
  const rows = await collectPosts('09866.HK',now,AbortSignal.timeout(5000))
  assert.deepEqual(calls,['https://guba.eastmoney.com/list,hk09866.html','https://guba.eastmoney.com/news,hk09866,12345678.html'])
  assert.equal(rows.length,1)
  assert.equal(rows[0].url,calls[1])
  assert.equal(rows[0].body?.kind,'post')
  assert.equal(rows[0].publishedAt,'2026-12-23T05:22:10.000Z')
  assert.match(rows[0].body!.text,/晚高峰服务区/)
  assert.match(rows[0].text,/个人观点/)
  assert.doesNotMatch(JSON.stringify(rows),/同学|<script|untrusted|example\.invalid|个人名称|不采集的个人信息/)
})

test('帖子详情与列表证券不一致时，不拿标题充当正文',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>url.includes('/list,')
    ? list([listing]) : detail({...article,post_guba:{stockbar_code:'hk02015'}}))
  assert.deepEqual(await collectPosts('09866.HK',now,AbortSignal.timeout(5000)),[])
})

test('陌生证券与已撤销任务不请求，上游限流交回共享调度器',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:429,headers:{'retry-after':'900'}}))
  await assert.rejects(collectPosts('bad',now,AbortSignal.timeout(5000)),RangeError)
  await assert.rejects(collectPosts('002594.SZ',now,AbortSignal.abort()))
  assert.equal(mock.mock.callCount(),0)
  await assert.rejects(collectPosts('002594.SZ',now,AbortSignal.timeout(5000)),
    e=>e instanceof TooManyRequests && e.waitMs===900_000)
  assert.equal(mock.mock.callCount(),1)
})
