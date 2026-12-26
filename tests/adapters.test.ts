import test from 'node:test'
import assert from 'node:assert/strict'
import { chat, completeJSON, modelEnabled, modelLabel } from '../src/server/model.ts'
import { searchEnabled, webSearch, readWeb } from '../src/server/search.ts'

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

test('学校模型、DeepSeek 搜索和原文读取互不转发密钥，缺少模型配置时不回退',async t=>{
  const prior={...process.env}
  t.after(()=>{process.env=prior})
  Object.assign(process.env,{WC_DATA:'live',WC_LLM:'1',WC_SEARCH:'1',WC_THINKING:'1',
    WC_LLM_MODEL:'ecnu-max',WC_LLM_KEY:'campus-test',DEEPSEEK_API_KEY:'web-test',
    WC_LLM_URL:'https://chat.ecnu.edu.cn/open/api/v1/chat/completions'})
  assert.equal(modelLabel(),'华东师大 · ecnu-max')
  let active=0
  const mock=t.mock.method(globalThis,'fetch',async (url:URL|string,init:RequestInit)=>{
    const token=new Headers(init.headers).get('Authorization')
    assert.equal(init.redirect,'error')
    if(String(url)===process.env.WC_LLM_URL){
      assert.equal(token,'Bearer campus-test')
      const body=JSON.parse(String(init.body))
      assert.equal(body.model,'ecnu-max')
      assert.equal(body.thinking.type,'enabled')
      assert.equal(body.reasoning_effort,'high')
      assert.equal(++active,1)
      await new Promise(r=>setTimeout(r,10))
      active--
      return Response.json({choices:[{message:{role:'assistant',content:'已收到'}}]})
    }
    assert.equal(token,'Bearer web-test')
    assert.equal(new URL(url).hostname,'api.deepseek.com')
    return String(url).endsWith('/search')?Response.json({results:[{url:'https://example.org/a',date:'2026-01-01',title:'报表',snippet:'摘要'}]}):Response.json({content:'完整报表'})
  })
  await Promise.all([chat([],[],'high'),chat([],[],'high')])
  const rows=await webSearch('季度报表')
  assert.equal((await readWeb(rows[0])).body?.text,'完整报表')
  delete process.env.WC_LLM_KEY
  await assert.rejects(chat([],[],'high'),/尚未配置/)
  delete process.env.WC_LLM_URL
  assert.equal(modelEnabled(),false)
  assert.equal(mock.mock.callCount(),4)
})

test('学校模型服务拥塞时可中断排队和重试，不会改用搜索密钥',async t=>{
  const prior={...process.env}
  t.after(()=>{process.env=prior})
  Object.assign(process.env,{WC_LLM:'1',WC_LLM_MODEL:'ecnu-max',WC_LLM_KEY:'campus-test',DEEPSEEK_API_KEY:'web-test',
    WC_LLM_URL:'https://chat.ecnu.edu.cn/open/api/v1/chat/completions'})
  const controller=new AbortController()
  const mock=t.mock.method(globalThis,'fetch',async (url:URL|string)=>{
    assert.equal(new URL(url).hostname,'chat.ecnu.edu.cn')
    setTimeout(()=>controller.abort(),10)
    return new Response(null,{status:503})
  })
  await assert.rejects(chat([],[],'high',controller.signal),{name:'AbortError'})
  assert.equal(mock.mock.callCount(),1)
})
