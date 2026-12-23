import test from 'node:test'
import assert from 'node:assert/strict'
import { completeJSON, modelEnabled } from '../src/server/model.ts'
import { searchEnabled, webSearch } from '../src/server/search.ts'

test('兼容模型须显式配置，JSON 回复只抽取可公开 content', async (t) => {
  process.env.WC_LLM='1'
  process.env.WC_LLM_URL='http://127.0.0.1:1234/v1/chat/completions'
  process.env.DEEPSEEK_API_KEY='fixture-only'
  delete process.env.WC_LLM_KEY
  assert.equal(modelEnabled(),false)
  process.env.WC_LLM_KEY='local-test'
  assert.equal(modelEnabled(),true)
  const mock = t.mock.method(globalThis,'fetch',async (_url: string,init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('Authorization'),'Bearer local-test')
    assert.equal(JSON.parse(String(init.body)).response_format.type,'json_object')
    return Response.json({choices:[{message:{content:'{"summary":"摘要"}',reasoning_content:'private'}}]})
  })
  assert.deepEqual(await completeJSON('系统约束','输入'),{summary:'摘要'})
  process.env.WC_LLM_URL='http://external.invalid'
  await assert.rejects(completeJSON('',''))
  assert.equal(mock.mock.callCount(),1)
})

test('开启真实模式与搜索后才允许检索，跳过无日期、未来、重复和不安全链接',async t => {
  process.env.WC_SEARCH='1'
  process.env.WC_DATA='demo'
  process.env.DEEPSEEK_API_KEY='fixture-only'
  const item = {url:'https://example.com/news',date:'2025-10-10',title:'新闻',snippet:'线索'}
  const mocked = t.mock.method(globalThis,'fetch',async () => Response.json({results:[
    item,{...item,url:item.url+'#abc'},{...item,date:null},{...item,date:'2999-01-01',url:item.url+'2'},
    {...item,url:'javascript:void(0)'},
  ]}))
  assert.equal(searchEnabled(),false)
  assert.deepEqual(await webSearch('关键词'),[])
  assert.equal(mocked.mock.callCount(),0)
  process.env.WC_DATA='live'
  const res = await webSearch('关键词')
  assert.equal(res.length,1)
  assert.match(res[0].text,/摘要/)
  assert.equal(res[0].url,item.url)
})
