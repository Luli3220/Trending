import assert from 'node:assert/strict'
import test from 'node:test'
import type { Evidence, Report } from '../src/contracts.ts'
import { runResearch, askAnalyst } from '../src/research/index.ts'
import { completeJSON } from '../src/server/model.ts'
import { measure } from '../src/server/usage.ts'
import { markdown } from '../src/server/export.ts'

const now='2026-12-01T00:00:00Z'
const h={symbol:'002594.SZ',name:'演示车企',issuerId:'demo'}
const filing:Evidence={id:'doc',mode:'live',kind:'filing',symbols:[h.symbol],source:'合成样本',title:'经营报告',text:'公司披露',publishedAt:now,fetchedAt:now}
const input={date:'2026-12-02',mode:'live' as const,holdings:[h],evidence:[filing]}

test('修订更新标题与引用，作废观点仅保留在回放中',async()=>{
  const report=await runResearch({...input,evidence:[filing,{...filing,kind:'news',id:'n'}]},{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='editor')return {headline:'核查',brief:'核查',leadEvidenceIds:['E1'],paragraphs:[{chapter:'business',text:'证据不足',evidenceIds:['E1']}]}
    if(p.stage==='independent')return {title:'全国降价',summary:'全国降价',full:'全国降价',evidenceIds:['E1']}
    return p.role==='fundamental'?{action:'REVISE',title:'证据不足',summary:'证据不足，无法确认。',full:'缺少官方通知。',evidenceIds:['E1']}:
      {action:'PASS',summary:'无',full:'无',evidenceIds:[]}
  }})
  const section=report.sections.find(s=>s.role==='fundamental')!
  assert.equal(section.title,'证据不足')
  assert.ok(!section.full.includes('全国降价'))
  assert.ok(report.messages.some(m=>m.full==='全国降价'))
})

test('单段追问只使用本期材料，忽略虚假引用，原日报不改变',async()=>{
  const report:Report={...input,sections:[],messages:[],warnings:[],headline:'标题',brief:'导语',engine:'llm',insights:[{title:'调研',fact:'核对销量',reading:'',caveat:'',evidenceIds:['doc']}],id:'r',createdAt:now}
  const before=structuredClone(report)
  const answer=await askAnalyst(report,0,'fundamental','核对销量',async()=>({summary:'只核对本期',full:'销量口径',evidenceIds:['E1']}))
  assert.deepEqual(answer.evidenceIds,['doc'])
  await assert.rejects(askAnalyst(report,0,'market','测试',async()=>({summary:'无',full:'无',evidenceIds:['E99']})))
  assert.deepEqual(report,before)
})

test('官方模型使用高强度思考，记录用量但不存思考内容，可显式关闭',async t=>{
  const env={...process.env}
  t.after(()=>{process.env=env})
  process.env.WC_LLM='1'
  process.env.DEEPSEEK_API_KEY='test-only'
  delete process.env.WC_LLM_URL
  delete process.env.WC_THINKING
  t.mock.method(globalThis,'fetch',async (_url:string,opts:RequestInit)=>{
    const body=JSON.parse(String(opts.body))
    const enabled=process.env.WC_THINKING!=='0'
    assert.equal(body.thinking.type,enabled?'enabled':'disabled')
    assert.equal(body.reasoning_effort,enabled?'max':undefined)
    assert.equal(body.max_tokens,393216)
    return Response.json({choices:[{message:{content:'{"ok":true}',reasoning_content:enabled?'private-marker':''}}],
      usage:{prompt_tokens:20,completion_tokens:15,completion_tokens_details:{reasoning_tokens:enabled?9:0}}})
  })
  const receipt=await measure(async usage=>({answer:await completeJSON('测试','{}'),usage}))
  assert.equal(receipt.usage.thinkingConfirmed,1)
  assert.equal(receipt.usage.reasoningTokens,9)
  assert.equal(receipt.usage.output,15)
  assert.ok(!JSON.stringify(receipt).includes('private-marker'))
  process.env.WC_THINKING='0'
  await completeJSON('测试','{}')
})

test('摘要、章节、编号及折叠来源在导出中保持阅读顺序',async()=>{
  const evidence=['行业','企业','宏观','未引用'].map((name,i)=>({...filing,id:name,title:name,url:'https://example.org/'+i}))
  const result=await runResearch({...input,evidence},{search:null,complete:async(system,body)=>{
    const p=JSON.parse(body)
    if(p.stage==='independent')return {title:'研究',summary:'摘要',full:'原稿',evidenceIds:['E1']}
    if(p.stage==='discussion')return {action:'PASS'}
    assert.ok(system.includes('今日摘要')&&system.includes('3–5 分钟'))
    return {headline:'样例',brief:'导语',leadEvidenceIds:['E2'],paragraphs:[
      {chapter:'03',text:'同行增速 9%。',evidenceIds:['E1']},
      {chapter:'business',title:'交付变化',text:'企业动态[2]',evidenceIds:['E2']},
      {chapter:'macro',text:'政策影响',evidenceIds:['E3']}]}
  }})
  assert.deepEqual(result.insights?.map(p=>p.chapter),['business','macro','fundamental'])
  assert.deepEqual(result.evidence.map(e=>e.id),['企业','宏观','行业','未引用'])
  assert.equal(result.insights?.[0].fact,'企业动态')
  assert.ok(result.warnings.some(w=>w.includes('9%')))
  const exported=markdown({...input,...result,id:'run',createdAt:now})
  assert.match(exported,/今日摘要[\s\S]*01 企业与产业动态[\s\S]*02 宏观环境与政策影响[\s\S]*03 基本面与全球竞争格局/)
  assert.ok(exported.includes('企业动态 [1](<https://example.org/1>)'))
  assert.ok(exported.includes('<details><summary>消息来源与引用 · 3'))
  assert.doesNotMatch(exported,/未引用|下期|跟踪/)
})

test('同篇长文不同站点按主编首选来源去重，搜索记录保留，数值误判不退稿',async()=>{
  const body='公开披露的原文段落。'.repeat(30)
  const rows=['转载','原件'].map((name,i)=>({...filing,id:name,title:name,url:'https://example.org/'+i,text:body}))
  let edits=0
  const result=await runResearch({...input,evidence:rows},{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='independent')return {title:'独立分析',summary:'内容',full:'增长约 12%',evidenceIds:['E2']}
    if(p.stage==='discussion')return {action:'PASS'}
    edits++
    return {headline:'经营变化',brief:'最新披露',leadEvidenceIds:['E2','E1'],
      paragraphs:[{chapter:'fundamental',title:'经营表现',text:'增长约 12%',evidenceIds:['E1','E2']}]}
  }})
  assert.equal(edits,1)
  assert.equal(result.sections.length,3)
  assert.equal(result.evidence.length,2)
  assert.deepEqual(result.leadEvidenceIds,['原件'])
  assert.deepEqual(result.insights![0].evidenceIds,['原件'])
  assert.match(result.warnings.join(''),/12%/)
})

test('没有要闻的板块保留标题和简短提示，历史稿维持原有顺序',async()=>{
  const result=await runResearch(input,{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='independent')return {title:'调查',summary:'摘要',full:'独立原稿',evidenceIds:['E1']}
    if(p.stage==='discussion')return {action:'PASS'}
    return {headline:'仅一条发现',brief:'摘要',leadEvidenceIds:['E1'],paragraphs:[{chapter:'01',text:'供应商停产',evidenceIds:['E1']}]}
  }})
  const report={...input,...result,id:'one',createdAt:now}
  const md=markdown(report)
  assert.equal(md.match(/本期暂无可核实的重要更新。/g)?.length,2)
  assert.match(md,/01 企业与产业动态\s+供应商停产/)
  const legacy=markdown({...report,insights:result.insights!.map(({chapter,...rest})=>rest)})
  assert.ok(legacy.includes('供应商停产'))
  assert.doesNotMatch(legacy,/01 企业与产业动态|本期暂无/)
})
