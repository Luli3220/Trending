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

test('实时规则分开标明旧公告与当日报价日期，跨市场行情保留完整涨跌幅', async () => {
  const input = sample()
  input.mode = 'live'
  input.holdings.push({symbol:'02015.HK', name:'港股样本', issuerId:'TEST'})
  const filing: Evidence = {
    ...record('filing', '测试企业披露《投资者关系活动记录表》。仅获取公告索引，具体金额与条款需核对附件。'),
    title:'投资者关系活动记录表', symbols:['002594.SZ'], publishedAt:'2026-12-21T16:00:00Z', mode:'live',
  }
  input.evidence = [
    filing,
    { ...record('quote','测试企业（002594.SZ）快照为 74.95 元，较前收盘变动 0.39%。'),
      title:'测试企业 · +0.39%', symbols:['002594.SZ'], mode:'live' },
    { ...record('quote','港股样本（02015.HK）快照为 48.28 港元，较前收盘变动 -1.26%。','hk'),
      title:'港股样本 · -1.26%', symbols:['02015.HK'], mode:'live' },
    { ...record('news','车企全国降价传言待核实。'), mode:'live' },
  ]
  const report = await runResearch(input, {complete:null, search:null})
  assert.match(report.headline,/12月23日.*测试企业.*行情/)
  assert.match(report.brief,/2026-12-22，测试企业披露/)
  assert.match(report.brief,/\+0\.39%.*-1\.26%/)
  assert.doesNotMatch(report.brief + report.sections.map(s => s.summary).join(''), /…|今日披露/)
  assert.match(report.sections[3]!.summary, /仅媒体/)

  input.evidence = [filing, { ...record('community','测试企业在该市场人气榜排序为第 5 位。排名仅反映关注度。'), mode:'live' }]
  const old = await runResearch(input, {complete:null, search:null})
  assert.match(old.headline, /12月22日.*测试企业.*投资者关系/)
  assert.match(old.sections[3]!.summary, /仅反映关注度，无法判断观点方向/)
})

test('过滤未来、异源模式与非持仓材料，缺口不能被解释成负面信号', async () => {
  const input = sample()
  input.evidence = [
    { ...input.evidence[0]!, mode:'live' },
    { ...input.evidence[1]!, publishedAt: '2026-12-23T16:00:00Z' },
    { ...input.evidence[2]!, symbols:['OTHER'] },
  ]
  let requests = 0
  const result = await runResearch(input, { complete:async () => { requests++; return {} }, search:null })
  assert.equal(requests, 0, '缺少全部证据时不发起模型请求')
  assert.equal(result.evidence.length, 0)
  assert.equal(result.sections.length, 4)
  assert.equal(result.warnings.length, 4)
  assert.ok(result.messages.slice(4).every(m => m.action === 'PASS'))
})

interface Prompt {
  stage: 'independent'|'discussion'|'editor'
  role: Role
  messages: Message[]
  evidence: Evidence[]
  triggerId?: string
}
const intro = (p: Prompt) => ({
  title:'独立观察', summary: '待复核', full:'独立研究的完整部分 ' + p.role, evidenceIds:[p.evidence[0]!.id],
})
const editor = { headline:'今日观察', brief:'仅有样本信息', watch:['等待披露'] }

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

test('共享 Search 复用相同委托，每份日报的联网补查最多两次', async () => {
  const input = sample()
  input.mode = 'live'
  input.evidence.forEach(e => { e.mode = 'live' })
  const calls: string[] = []
  const result = await runResearch(input, {
    complete: async (_system,raw) => {
      const p = JSON.parse(raw) as Prompt
      if (p.stage === 'editor') return editor
      if (p.stage === 'independent') return intro(p)
      if (p.triggerId) return { ...intro(p), action:'PASS' }
      const q = p.role === 'macro' || p.role === 'fundamental' ? '补贴细则' : p.role + ' 查询'
      return { ...intro(p), action:'SEARCH', summary:q }
    },
    search: async q => {
      calls.push(q)
      return [{ ...record('news',q + ' 补查材料','external-' + calls.length), mode:'live' }]
    },
  })
  assert.deepEqual(calls,['补贴细则','market 查询'])
  assert.equal(result.evidence.filter(e=>e.id.startsWith('external')).length, 2)
  assert.equal(result.messages.filter(m=>m.role==='search').length, 4)
  assert.equal(result.messages.filter(m=>m.role==='search' && m.evidenceIds.includes('external-1')).length, 2)
})

test('错误引用或模型失败时回退，不泄露错误文本且不污染证据', async () => {
  const result = await runResearch(sample(), {search:null, complete:async (_system,raw) => {
    const p = JSON.parse(raw) as Prompt
    if (p.role === 'macro') return intro(p)
    if (p.role === 'market') throw Error('sensitive-internal-value')
    return { ...intro(p), evidenceIds:['bogus-id'] }
  }})
  assert.equal(result.engine, 'mixed')
  assert.ok(result.warnings.length)
  assert.doesNotMatch(JSON.stringify(result), /bogus-id|sensitive-internal-value/)
})
