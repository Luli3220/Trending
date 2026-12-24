import test from 'node:test'
import assert from 'node:assert/strict'
import {runResearch,askAnalyst} from '../src/research/index.ts'
import type {ResearchInput,Evidence,Report} from '../src/contracts.ts'
import {review} from '../src/research/check.ts'
import {manuscript} from '../src/server/export.ts'
import {marketContext} from '../src/data/live.ts'

const now='2026-12-23T04:12:00Z'
const stock={name:'示例公司',symbol:'002594.SZ',issuerId:'BYD'}
const filing:Evidence={kind:'filing',title:'经营报告',mode:'live',text:'经营报告',id:'original',symbols:[stock.symbol],
  source:'交易所',publishedAt:now,fetchedAt:now,body:{kind:'pdf',locator:'第1页',originalLength:4009,text:'正文'.repeat(2000)+'末尾的经营数据'}}
const input:ResearchInput={date:'2026-12-23',mode:'live',holdings:[stock],evidence:[filing],
  dossiers:[{issuerId:'BYD',name:'示例公司',listings:[stock.symbol],gaps:[],facts:[],topic:'电池',built:now}],
  changes:[{issuer:stock.name,count:1,freshTitles:['经营报告']}],
  previous:{date:'2026-12-22',headline:'此前问题',brief:'上期导语',watch:['核对业务范围']}}
const section={title:'研究'.repeat(50),summary:'摘要'.repeat(90),full:'专业分析'.repeat(500),evidenceIds:['E1']}
const authored={headline:'编辑写下的标题'.repeat(8),brief:'导语'.repeat(140),leadEvidenceIds:['E1'],
  paragraphs:Array.from({length:7},(_,n)=>({text:'第'+n+'段'+('分析'.repeat(230)),evidenceIds:['E1']})),watch:[]}

test('不裁剪模型输入、标题、段落、专家全文，不强制更换标题',async()=>{
  let seen=false
  const result=await runResearch(input,{search:null,complete:async(_,data)=>{
    const p=JSON.parse(data)
    if(p.stage==='editor')return authored
    seen=p.evidence[0].document.endsWith('末尾的经营数据') && p.profiles[0].topic==='电池'
      && p.previous.brief==='上期导语' && p.changes[0].count===1
    return section
  }})
  assert.ok(seen)
  assert.equal(result.author,'model')
  assert.equal(result.sections[0].full,section.full)
  assert.equal(result.headline,authored.headline)
  assert.equal(result.brief,authored.brief)
  const raw=manuscript({...input,...result,createdAt:now,id:'report'})
  const edited={...input,...result,createdAt:now,id:'report',originalHeadline:result.headline,headline:'编辑重新拟定的标题'}
  assert.equal(manuscript(edited),raw)
  assert.equal(raw,[authored.headline,authored.brief,...authored.paragraphs.map(p=>p.text)].join('\n\n')+'\n')
  assert.deepEqual(result.insights?.map(x=>x.fact),authored.paragraphs.map(x=>x.text))
})

test('主编错误引用仅退修主编；复核失败不发布旧式模板',async()=>{
  const stages:string[]=[]
  const result=await runResearch(input,{search:null,complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    stages.push(p.stage)
    if(p.stage==='independent')return section
    return p.correction?authored:{...authored,leadEvidenceIds:['E99999']}
  }})
  assert.equal(result.headline,authored.headline)
  assert.deepEqual(stages,['independent','editor','editor'])
  await assert.rejects(runResearch(input,{search:null,complete:async(_,raw)=>
    JSON.parse(raw).stage==='editor'?{...authored,brief:'销量 99999 辆'}:section}),/主编未返回通过核验/)
})

test('单独追问主动补证，按本次编号回查新证据，不污染归档',async()=>{
  const r:Report={...input,id:'1',createdAt:now,headline:'原文',brief:'导读',watch:[],sections:[],
    insights:[{title:'问题',fact:'哪份文件',reading:'',caveat:'',evidenceIds:[filing.id]}],warnings:[],engine:'llm',messages:[]}
  const a=await askAnalyst(r,0,'fundamental','进一步核查'.repeat(100),async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='discovery')return {query:'具体文件',purpose:'核对'}
    return {...section,evidenceIds:[p.evidence.find((row:Evidence)=>row.title==='补查文件').id]}
  },async()=>[{...filing,id:'extra',title:'补查文件'}])
  assert.equal(r.evidence.length,1)
  assert.equal(a.extra[0].title,'补查文件')
  assert.deepEqual(a.evidenceIds,['extra'])
})

test('能核验表头声明单位的原始数值和两个涨幅的差，区分增减与下降',()=>{
  const rows=[{...filing,text:'同比增减 13.59%，指数涨0.86%，个股跌0.95%。',
    body:{...filing.body!,text:'单位：元\\n营业收入 221,488,251,000.00'}}]
  assert.deepEqual(review('收入 2214.88亿元，增减 13.59%，相差1.81个百分点',rows,input.date,[stock]),[])
  assert.ok(review('收入 888亿元',rows,input.date,[stock]).length)
})

test('行情参照过滤未来报价、错误名称和无关代码',async t=>{
  const q=(symbol:string,name:string,stamp:string)=>{
    const fields=Array(33).fill('')
    fields[1]=name;fields[2]=symbol.slice(2);fields[3]='4500';fields[30]=stamp;fields[32]='0.89'
    return 'v_'+symbol+'="'+fields.join('~')+'";'
  }
  // The CS instrument uses a provider abbreviation. Other names must match the directory.
  const data=q('sz399976','CS','20261223110000')+q('sh000300','wrong','20261223110000')+
    q('sz399976','CS','20261226110000')+q('sh123456','other','20261223110000')
  t.mock.method(globalThis,'fetch',async()=>new Response(data))
  const rows=await marketContext([stock],Date.parse(now))
  assert.equal(rows.length,1)
  assert.match(rows[0].title,/399976/)
})
