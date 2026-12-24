import assert from 'node:assert/strict'
import test from 'node:test'
import type { Evidence, Report, ResearchResult } from '../src/contracts.ts'
import {addComparisons} from '../src/research/comparisons.ts'
import { salesBridge, prepare } from '../src/research/briefing.ts'
import { checkReport } from '../src/research/check.ts'
import { runResearch, askAnalyst } from '../src/research/index.ts'
import { completeJSON } from '../src/server/model.ts'
import { measure } from '../src/server/usage.ts'
import { markdown } from '../src/server/export.ts'

const now='2026-12-01T00:00:00Z'
const h={symbol:'002594.SZ',name:'演示车企',issuerId:'demo'}
const text=['【第1页】','单位：辆','产量 销量', '本月 去年同期 本年累计 去年累计 累计同比 '.repeat(2),
'-乘用车 1 2 3 4 5% 90 80 800 900 -11.11%',
'-纯电动 1 2 3 4 5% 60 40 450 400 12.50%',
'-插电式混合动力 1 2 3 4 5% 30 40 350 500 -30%',
'-商用车 1 2 3 4 5% 10 10 100 100 0%',
'合计 3 6 9 12 5% 100 90 900 1000 -10%'].join('\n')
const filing:Evidence={id:'doc',mode:'live',kind:'filing',symbols:[h.symbol],source:'合成样本',
  title:'2026年11月产销快报',text,body:{text,kind:'pdf',locator:'第1页',originalLength:text.length},publishedAt:now,fetchedAt:now}
const input={date:'2026-12-02',mode:'live' as const,holdings:[h],evidence:[filing]}

test('销量拆解同时核对两期分项、合计和累计缺口，不误用产量',()=>{
  const b=salesBridge(filing)!
  assert.deepEqual(b.rows.map(x=>x.delta),[20,-10,0,10])
  assert.equal(b.priorCumulativeUnits-b.cumulativeUnits,100)
  for(const wrong of [text.replace('60 40','61 40'),text.replace('800 900','800 901'),text.replace('单位：辆','单位：万元')]){
    assert.equal(salesBridge({...filing,body:{...filing.body!,text:wrong}}),undefined)
  }
  assert.equal(salesBridge({...filing,title:'2026年11月产销快报（更正）'}),undefined)
})

test('没有模型时拒绝伪造真实日报，仍能独立复算并导出',async()=>{
  await assert.rejects(runResearch(input,{complete:null,search:null}),/需要启用模型/)
  const {bridges}=prepare(input)
  const md=markdown({...input,bridges,sections:[],messages:[],warnings:[],engine:'llm',
    headline:'报告',brief:'导语',watch:['关注数据'],id:'r',createdAt:now})
  assert.match(md,/纯电动乘用车 \| 40 \| 60 \| \+20/)
  assert.match(md,/下一步验证/)
})

test('不让批发量冒充零售，不让错误段落进入正式解读',()=>{
  const result:ResearchResult={headline:'示例',brief:'本期',engine:'llm',watch:[],messages:[],warnings:[],
    evidence:[{...filing,body:undefined,text:'全球批发量环比增长 8.2%。'}],
    sections:[{role:'fundamental',title:'零售增长',summary:'国内终端零售环比增长 8.2%。',full:'',evidenceIds:['doc']}],
    insights:[{title:'数据',fact:'零售环比增长8.2%',reading:'摘要',caveat:'边界',evidenceIds:['doc']}]}
  const original=structuredClone(result)
  assert.match(checkReport(result,input.date,input.holdings).join(''),/口径/)
  assert.deepEqual(result,original)
})

test('修订更新标题与引用，作废观点仅保留在回放中',async()=>{
  const report=await runResearch({...input,evidence:[filing,{...filing,kind:'news',id:'n'}]},{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='editor')return {headline:'核查',brief:'核查',leadEvidenceIds:['E1'],paragraphs:[{text:'证据不足',evidenceIds:['E1']}],watch:['下一期']}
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
  const report:Report={...input,sections:[],messages:[],warnings:[],headline:'标题',brief:'导语',engine:'llm',watch:[],insights:[{title:'调研',fact:'核对销量',reading:'',caveat:'',evidenceIds:['doc']}],id:'r',createdAt:now}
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

test('历史公告只用于同期对比，检查出口基数、全年追平门槛和引用',async()=>{
  const make=(period:string,quantity:string,exported:number):Evidence=>{
    const body='证券代码：002594\n'+period+'产销快报\n'+text.replace('100 90 900 1000 -10%',quantity)+
      '\n本公司'+period+'出口新能源汽车合计'+exported+'辆。'
    return {...filing,id:period,title:period+'产销快报',publishedAt:period.startsWith('2025')?'2026-01-05':now,
      body:{...filing.body!,text:body},baseline:period.startsWith('2025')}
  }
  const current=make('2026年11月','100 90 900 1000 -10%',40)
  const prior=make('2025年11月','90 80 1000 800 25%',25)
  const year=make('2025年12月','50 40 1050 1000 5%',20)
  const rows=[current]
  await addComparisons(rows,async (_symbol,_year,m)=>m===11?prior:year)
  const r=prepare({...input,evidence:rows})
  assert.equal(r.bridges?.length,1)
  const b=r.bridges![0]
  assert.equal(b.context?.exports?.delta,15)
  assert.equal(b.context?.exports?.residualDelta,-5)
  assert.equal(b.context?.december?.required,150)
  assert.equal(b.context?.exports?.id,prior.id)
  assert.equal(b.context?.december?.id,year.id)
  const mismatch=[make('2026年11月','100 90 900 1000 -10%',40)]
  await addComparisons(mismatch,async()=>make('2025年11月','91 80 1000 800 25%',25))
  assert.equal(mismatch.length,1)
  assert.equal(mismatch[0].salesContext,undefined)
})

test('自然段日报保留引用，导出不强制写分点和判断边界',async()=>{
  const r=await runResearch(input,{search:null,complete:async(_,body)=>{
    const p=JSON.parse(body)
    if(p.stage==='editor')return {headline:'示例标题',brief:'本期导语',leadEvidenceIds:['E1'],paragraphs:[
      {text:'经营表现出现变化。',evidenceIds:['E1']},{text:'关键看交付节奏。',evidenceIds:['E1']}],watch:['核对下一期交付']}
    return {action:'PASS',title:'经营',summary:'核对销量',full:'根据企业披露核对销量',evidenceIds:['E1']}
  }})
  checkReport(r,input.date,input.holdings)
  const output=markdown({...input,...r,id:'s',createdAt:now})
  assert.match(output,/经营表现出现变化。 〔1〕/)
  assert.doesNotMatch(output,/判断边界|### 关键看/)
})
