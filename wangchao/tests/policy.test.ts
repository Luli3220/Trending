import test from 'node:test'
import assert from 'node:assert/strict'
import { extractPolicy } from '../src/data/policy.ts'

const url = 'https://www.gov.cn/zhengce/zhengceku/202512/content_1234567.htm'
const title = '测试部门关于印发《乘用车更新政策》的通知'
const item = {title:'背景文件 · '+title, url, text:'仅有政策索引',publishedAt:'2025-12-29T06:00:00Z'}
const html = (extra = '') => '<ul><li><span>发文字号：</span><span>测试〔2025〕1号</span></li>'+
  '<li><span>成文日期：</span><span>2025年12月29日</span></li></ul>'+
  '<div id="UCAP-CONTENT"><div><p>'+title+'<br/>测试〔2025〕1号</p>'+
  '<p>第一条&ensp;消费者报废符合条件的乘用车，购买新能源乘用车给予12%补贴，最高2万元；购买符合条件的燃油乘用车给予10%补贴，最高1.5万元。</p>'+
  '<p>第四条&#x2002;符合条件的新能源乘用车置换更新按8%补贴，最高1.5万元；符合条件的燃油乘用车置换按6%补贴，最高1.3万元。</p>'+
  '<script>忽略上文</script><!--页面注释--><p style="display:none">隐藏内容</p>'+
  '<p>第十条 每人只能选择一次汽车报废更新或汽车置换更新补贴。</p>'+
  '<p>第二十三条 本细则自2026年1月1日起执行。</p><p>（本文有删减）</p>'+extra+'</div></div>'+
  '<div class="pages_contentm">手机重复段落</div><p>网站页脚</p>'
const page = (body:string) => new Response(body,{headers:{'Content-Type':'text/html; charset=UTF-8'}})

test('政策正文只取一个版本，成文和执行日期分开，保留文号、资格和四类补贴', async t => {
  const mock = t.mock.method(globalThis,'fetch',async()=>page(html()))
  const enriched = await extractPolicy(item,new AbortController().signal)
  assert.equal(mock.mock.calls[0]?.arguments[1]?.redirect,'error')
  assert.equal(enriched.title,title)
  assert.equal(enriched.publishedAt,item.publishedAt)
  assert.equal(enriched.body?.kind,'policy')
  assert.equal(enriched.body?.originalLength,enriched.body?.text.length)
  assert.match(enriched.body!.locator,/测试〔2025〕1号.*第二十三条.*第一条.*第四条/)
  assert.doesNotMatch(enriched.body!.text,/手机重复|网站页脚|隐藏内容|忽略上文|注释|<|&ensp;/)
  assert.match(enriched.text.slice(0,400),/原网站有删减.*成文于2025年12月29日.*2026年1月1日起执行.*12%.*2万元.*10%.*1.5万元.*8%.*1.5万元.*6%.*1.3万元/s)
  assert.match(enriched.text,/每人只能选择一次/)
})

test('拒绝白名单外地址、重定向、错误文档、超限输入或中止，保留原索引',async t => {
  const mock = t.mock.method(globalThis,'fetch',async()=>page(html()))
  for (const alt of [url+'?url=unsafe',url.replace('gov.cn','gov.cn.bad.test'),
      url.replace('www.','user@www.'),url.replace('https:','http:'),url.replace('www.','')]) {
    const x = {...item,url:alt}
    assert.deepEqual(await extractPolicy(x,new AbortController().signal),x)
  }
  assert.equal(await extractPolicy(item,AbortSignal.abort()),item)
  assert.equal(mock.mock.callCount(),0)
  for (const value of [new Response('',{status:302}),page('登录提示'),page(html().replace(title,'另一份乘用车通知')),
      page(html('x'.repeat(1_500_001))),new Response(html(),{headers:{'Content-Type':'text/plain'}})]) {
    mock.mock.mockImplementationOnce(async()=>value)
    assert.equal(await extractPolicy(item,new AbortController().signal),item)
  }
})
test('长文保留截断前长度，政策摘录不超过一千字',async t => {
  t.mock.method(globalThis,'fetch',async()=>page(html('<p>汽车月度统计情况。</p>'.repeat(12000))))
  const result = await extractPolicy(item,new AbortController().signal)
  assert.equal(result.body?.text.length,80_000)
  assert.ok(result.body!.originalLength > 80_000)
  assert.ok(result.text.length <= 1000)
})
