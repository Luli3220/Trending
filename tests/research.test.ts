import test from 'node:test'
import assert from 'node:assert/strict'
import type { Action, Evidence, Message, ResearchInput, Role } from '../src/contracts.ts'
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

test('规则模式完成四份独立研究并交叉讨论，补查与修订可追溯', async () => {
  let searches = 0
  const input = sample()
  const report = await runResearch(input, {complete: null, search: async () => { searches++; return [] }})
  assert.equal(searches, 0, '演示模式不使用联网补查')
  assert.equal(report.engine, 'rules')
  assert.deepEqual(report.messages.slice(0,4).map(m => m.stage), Array(4).fill('independent'))
  assert.deepEqual(report.sections.map(s => s.role), ['macro','fundamental','market','sentiment'])
  assert.match(report.sections[2]!.summary, /1\.8 个百分点/)
  assert.ok(report.messages.some(m => m.role === 'search' && m.evidenceIds.includes('policy')))
  const revision = report.messages.find(m => m.action === 'REVISE' && m.role === 'sentiment')
  assert.ok(revision)
  assert.equal(report.sections[3]!.summary, revision.summary)
  for (const item of [...report.sections, ...report.messages]) {
    assert.ok(item.full && item.summary)
    assert.ok(item.evidenceIds.every(id => report.evidence.some(e => e.id === id)))
  }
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

interface Prompt {
  stage: 'discovery'|'independent'|'discussion'|'editor'
  role: Role
  messages: Message[]
  evidence: Evidence[]
  triggerId?: string
}
const intro = (p: Prompt) => ({
  title:'独立观察', summary: '待复核', full:'独立研究的完整部分 ' + p.role, evidenceIds:[p.evidence[0]!.id],
})
const editor = { headline:'今日观察', brief:'仅有样本信息',leadEvidenceIds:['E1'],paragraphs:[{text:'实际模型撰写的自然段',evidenceIds:['E1']}], watch:['等待披露'] }

test('四名专家并行独立取证，串行收到他人全文，邀请和提问进入队列', async () => {
  const waiting: (()=>void)[] = []
  const replies: Role[] = []
  const lengths: number[] = []
  let hadAllFull = true, leakedOtherResearch = false, active = 0, maximum = 0
  const result = await runResearch(sample(), {search:null, complete:async (_system,raw) => {
    const p = JSON.parse(raw) as Prompt
    if (p.stage === 'editor') return editor
    if (p.stage === 'independent') {
      if (p.messages) leakedOtherResearch = true
      await new Promise<void>(resolve => {
        waiting.push(resolve)
        if (waiting.length === 4) waiting.forEach(done => done())
      })
      return intro(p)
    }
    active++
    await new Promise<void>(done => setImmediate(done))
    maximum = Math.max(maximum, active)
    active--
    lengths.push(p.messages.length)
    hadAllFull &&= p.messages.slice(0,4).every(m => m.full.includes('完整部分'))
    if (p.triggerId) replies.push(p.role)
    const decisions: Record<Role,[Action,Role?]> = {
      macro:['ASK','fundamental'], fundamental:['INVITE','market'],
      market:['SUPPORT','fundamental'], sentiment:['PASS'],
    }
    const [action, target] = decisions[p.role]
    return { ...intro(p), action, target }
  }})
  assert.equal(result.engine, 'llm')
  assert.equal(maximum, 1)
  assert.equal(leakedOtherResearch, false)
  assert.equal(hadAllFull, true)
  assert.deepEqual(lengths, [4,5,6,7])
  assert.deepEqual(replies,['fundamental','market'])
})

test('每位专家都能主动检索，重复委托复用结果', async () => {
  const input = sample()
  input.mode = 'live'
  input.evidence.forEach(e => { e.mode = 'live' })
  const calls: string[] = []
  const result = await runResearch(input, {
    complete: async (_system,raw) => {
      const p = JSON.parse(raw) as Prompt
      if (p.stage === 'editor') return editor
      if (p.stage === 'independent') return intro(p)
      if(p.stage==='discovery')return {query:p.role==='macro'||p.role==='fundamental'?'补贴细则':p.role+' 查询',purpose:'复核'}
      if (p.triggerId) return { ...intro(p), action:'PASS' }
      const q = p.role === 'macro' || p.role === 'fundamental' ? '补贴细则' : p.role + ' 查询'
      return { ...intro(p), action:'SEARCH', summary:q }
    },
    search: async q => {
      calls.push(q)
      return [{ ...record('news',q + ' 补查材料','external-' + calls.length), mode:'live' }]
    },
  })
  assert.deepEqual(calls,['补贴细则','market 查询','sentiment 查询'])
  assert.equal(new Set(result.researchLog?.map(x=>x.role)).size,4)
  assert.equal(result.evidence.filter(e=>e.id.startsWith('external')).length, 3)
  assert.equal(result.messages.filter(m=>m.role==='search').length, 4)
  assert.equal(result.messages.filter(m=>m.role==='search' && m.evidenceIds.includes('external-1')).length, 2)
})

test('错误引用和失败只影响当前专家，不停掉其他角色，不生成规则替代稿', async () => {
  const result = await runResearch(sample(), {search:null, complete:async (_system,raw) => {
    const p = JSON.parse(raw) as Prompt
    if(p.stage==='editor')return editor
    if (p.role === 'macro') return intro(p)
    if (p.role === 'market') throw Error('sensitive-internal-value')
    return { ...intro(p), evidenceIds:['bogus-id'] }
  }})
  assert.equal(result.engine, 'llm')
  assert.deepEqual(result.sections.map(s=>s.role),['macro'])
  assert.equal(result.headline,editor.headline)
  assert.ok(result.warnings.length)
  assert.doesNotMatch(JSON.stringify(result), /bogus-id|sensitive-internal-value/)
})
