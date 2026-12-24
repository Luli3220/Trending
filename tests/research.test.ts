import test from 'node:test'
import assert from 'node:assert/strict'
import type { Evidence, ResearchInput } from '../src/contracts.ts'
import { runResearch } from '../src/research/index.ts'

const day = '2026-12-23'
const record = (kind: Evidence['kind'], text: string, id: string = kind): Evidence => ({
  id, kind, title: text.split('。')[0]!, text, source: '离线测试', mode: 'demo',
  publishedAt: day + 'T08:00:00+08:00', fetchedAt: day + 'T09:00:00+08:00', symbols: [],
})
function sample(): ResearchInput {
  return {
    mode: 'demo', date: day, holdings: [{ symbol: '002594.SZ', name: '测试企业', issuerId: 'EX' }],
    evidence: [
      record('policy', '置换支持草案拟提前核验补贴资格，正式文本和实施日期均未确定。'),
      record('filing', '企业批发量环比增长，缺少同口径的零售数据。'),
      record('quote', '样本 A 股收涨 2.4%，沪深 300 同期上涨 0.6%。'),
      record('community', '车主讨论将个别门店的优惠理解为全国降价。'),
      record('news', '走访仅发现部分门店库存车优惠。未发现全国调整指导价的通知。'),
    ],
  }
}

test('离线展示三份原稿和修订，绝不发出搜索请求', async () => {
  let searches=0
  const r=await runResearch(sample(),{complete:null,search:async()=>{searches++;return []}})
  assert.equal(searches,0)
  assert.deepEqual(r.sections.map(s=>s.role),['business','macro','fundamental'])
  assert.equal(r.author,'demo')
  assert.notEqual(r.originals?.[0].summary,r.sections[0].summary)
  assert.ok(r.messages.every(m=>m.evidenceIds.every(id=>r.evidence.some(e=>e.id===id))))
})

test('真实研究缺少模型时不自动转成演示稿',async()=>{
  const input=sample()
  input.mode='live'
  await assert.rejects(runResearch(input,{complete:null,search:null}),/启用模型/)
})

test('过滤未来、异源模式与非持仓材料，缺口不能被解释成负面信号', async () => {
  const input = sample()
  input.evidence = [
    { ...input.evidence[0]!, mode:'live' },
    { ...input.evidence[1]!, publishedAt: '2026-12-23T16:00:00Z' },
    { ...input.evidence[2]!, symbols:['OTHER'] },
  ]
  let requests = 0
  await assert.rejects(runResearch(input,{complete:async()=>{requests++;return {}},search:null}),/没有可供核验/)
  assert.equal(requests,0)
})

const draft={title:'独立发现',summary:'研究摘要',full:'完整的研究分析',evidenceIds:['E1']}
const editor={headline:'今日观察',brief:'导语',leadEvidenceIds:['E1'],paragraphs:[{chapter:'business',text:'正文',evidenceIds:['E1']}]}

test('并行独立研究，互读后由提问触发修订，保留修订前后稿件',async()=>{
  let active=0,max=0
  const replies:string[]=[]
  const result=await runResearch(sample(),{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='independent'){
      assert.equal(p.messages,undefined)
      active++
      await new Promise<void>(resolve=>setImmediate(resolve))
      max=Math.max(max,active--)
      return draft
    }
    if(p.stage==='editor'){
      assert.equal(p.sections[2].title,'修正')
      assert.equal(p.originals[2].title,'独立发现')
      return {...editor,paragraphs:[{chapter:'business',text:'正文',evidenceIds:['E1'],messageIds:['m5']}]}
    }
    if(!p.triggerIds.length){
      assert.equal(p.messages.length,3)
      return p.role==='macro'?{action:'CHALLENGE',target:'fundamental',summary:'需要查证',full:'请核对地区'}:{action:'PASS'}
    }
    replies.push(p.role)
    return p.role==='fundamental'?{...draft,action:'REVISE',title:'修正'}:{action:'PASS'}
  }})
  assert.equal(max,3)
  assert.deepEqual(replies,['fundamental','macro'])
  assert.equal(result.messages.length,5)
  assert.deepEqual(result.messages.at(-1)?.triggerIds,['m4'])
  assert.deepEqual(result.meeting?.pending,[])
  assert.deepEqual(result.insights?.[0].messageIds,['m5'])
})

test('错误引用和失败只影响当前专家，不生成规则替代稿',async()=>{
  const r=await runResearch(sample(),{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='editor')return editor
    if(p.role==='macro')return draft
    if(p.role==='business')throw Error('sensitive-internal-value')
    return {...draft,evidenceIds:['bogus-id']}
  }})
  assert.deepEqual(r.sections.map(s=>s.role),['macro'])
  assert.ok(r.warnings.length)
  assert.doesNotMatch(JSON.stringify(r),/bogus-id|sensitive-internal-value/)
})

test('动态静默退出，固定轮询执行六次，相同条件下保留调度记录',async()=>{
  for(const strategy of ['dynamic','round-robin'] as const){
    const r=await runResearch(sample(),{strategy,complete:async(_,raw)=>{
      const p=JSON.parse(raw)
      return p.stage==='editor'?editor:p.stage==='discussion'?{action:'PASS'}:draft
    }})
    assert.equal(r.messages.length,3)
    assert.equal(r.meeting?.decisions.length,strategy==='dynamic'?3:6)
  }
})

test('晨会以实际完成次序记录并行发言，转交后仍可追溯上一条发言',async()=>{
  const r=await runResearch(sample(),{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='independent')return draft
    if(p.stage==='editor')return editor
    if(p.triggerIds.length)return {...draft,action:'REVISE'}
    if(p.role==='business'){
      await new Promise<void>(resolve=>setImmediate(resolve))
      return {...draft,action:'SUPPORT'}
    }
    if(p.role==='macro')return {...draft,action:'ASK',target:'business'}
    return {action:'PASS'}
  }})
  const discussion=r.messages.filter(m=>m.stage==='discussion')
  assert.deepEqual(discussion.slice(0,3).map(m=>m.role),['macro','business','business'])
  assert.deepEqual(discussion[2].triggerIds,[discussion[0].id])
  assert.ok(discussion.every((m,i)=>!i||m.sequence!>discussion[i-1].sequence!))
})
