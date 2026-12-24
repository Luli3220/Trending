import {createServer} from 'node:http'
import {once} from 'node:events'
import {handler} from '../src/server/http.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import type {Evidence,ResearchInput} from '../src/contracts.ts'
import {Workspace} from '../src/server/service.ts'
import {markdown} from '../src/server/export.ts'
import {runResearch} from '../src/research/index.ts'
import {Harness,Session} from '../src/research/harness.ts'
import {review} from '../src/research/check.ts'
import {ContextLimitError,type Turn} from '../src/server/model.ts'

const input:ResearchInput={date:'2026-09-12',mode:'live',holdings:[{symbol:'X',name:'示例公司',group:'watch',issuerId:'X'}],evidence:[]}
const row=(id:string,body:string):Evidence=>({id,kind:'news',text:body,title:id,source:'本地测试',symbols:[],
  url:'https://example.org/'+id,mode:'live',publishedAt:input.date,fetchedAt:input.date})
const call=(name:string,args:object):Turn=>({role:'assistant',content:null,reasoning_content:'hidden-marker',
  tool_calls:[{type:'function',id:'call1',function:{name,arguments:JSON.stringify(args)}}]})
const answer=(value:object):Turn=>({role:'assistant',content:JSON.stringify(value)})
const report={title:'独立调查',summary:'已核实',full:'供应商交期延长 [E1]',evidenceIds:['E1']}

test('跨行业工具循环从上一轮线索检索，独立阶段隔离，晨会、主编均可补证',async()=>{
  const queries:string[]=[]
  const r=await runResearch(input,{
    search:async q=>{
      queries.push(q)
      return [row(q,q==='共同线索'?'供应商代码 ABC':'本季增速 10%，全球市场增长 20%。')]
    },
    chat:async messages=>{
      const p=JSON.parse(messages[1].content!)
      const last=messages.at(-1)!
      const results=last.role==='tool'?JSON.parse(last.content!).results:undefined
      if(p.stage==='independent'){
        assert.equal(p.holdings[0].group,'watch')
        assert.deepEqual(p.evidence,[])
        if(!results)return call('search',{query:'共同线索'})
        assert.equal(last.tool_call_id,'call1')
        assert.equal(messages.at(-2)?.reasoning_content,'hidden-marker')
        if(messages.length===4)return call('search',{query:p.role+' '+results[0].text.slice(-3)})
        assert.equal(results[0].id,'E2')
        return answer({...report,evidenceIds:['E1','E2']})
      }
      if(p.stage==='discussion'){
        if(p.role!=='macro')return answer({action:'PASS'})
        if(!results)return call('search',{query:'地区豁免'})
        return answer({...report,action:'REVISE',target:'business',full:'地区豁免',evidenceIds:[results[0].id]})
      }
      if(!results)return call('search',{query:'全球增速'})
      const id=results[0].id
      return answer({headline:'增长对比',brief:'全球市场增长更快',leadEvidenceIds:[id],paragraphs:[
        {chapter:'fundamental',text:'企业增长 10%，行业增长 20%。',evidenceIds:[id],messageIds:['m4'],rates:[
          {label:'公司',percent:10,evidenceIds:[id]},{label:'行业',percent:20,evidenceIds:[id]}]},
        {chapter:'fundamental',text:'公司与行业差距扩大。',evidenceIds:[id],rates:[
          {label:'无依据',percent:72,evidenceIds:[id]},{label:'行业',percent:20,evidenceIds:[id]}]}]})
    },
  })
  assert.equal(queries.length,6)
  assert.equal(queries.filter(q=>q.endsWith('ABC')).length,3)
  assert.equal(r.originals?.length,3)
  for(const s of r.originals!)assert.deepEqual(s.evidenceIds,['共同线索',s.role+' ABC'])
  assert.equal(r.insights?.[0].rates?.[1].percent,20)
  assert.equal(r.insights?.[1].rates,undefined)
  assert.equal(r.meeting?.decisions.length,3)
  assert.equal(r.sections[1].evidenceIds[0],'地区豁免')
  assert.equal(r.evidence[0].id,'全球增速')
  assert.equal(r.researchLog?.length,8)
  const followup=r.researchLog!.find(l=>l.stage==='discussion')!
  assert.ok(followup.sequence!>r.messages[2].sequence!)
  assert.ok(followup.sequence!<r.messages[3].sequence!)
  assert.equal(r.messages[3].action,'REVISE')
  assert.equal(new Set([...r.messages,...r.researchLog!].map(event=>event.sequence)).size,12)
  assert.doesNotMatch(JSON.stringify(r),/hidden-marker/)
})

test('来源摘要必须先取正文，禁止向工具传任意地址，预算耗尽后只接收成稿',async()=>{
  let count=0
  const h=new Harness(input,{search:async()=>[{...row('one','索引'),excerptOnly:true}],
    read:async e=>({...e,excerptOnly:false,text:'已取得第一个正文'}),limits:{independent:2},
    chat:async(messages,tools)=>{
      count++
      const p=JSON.parse(messages[1].content!)
      if(count===1)return call('search',{query:'地区'})
      if(count===2)return answer(report)
      if(count===3)return call('read',{id:'E1'})
      assert.equal(tools.length,0)
      assert.equal(p.results[1].content,'已取得第一个正文')
      assert.doesNotMatch(JSON.stringify(p),/hidden-marker/)
      return answer(report)
    }})
  await assert.rejects(h.lookup('https://127.0.0.1'))
  const session=new Session(h,'business','independent',[])
  const draft=await session.run({},v=>session.copy(v))
  assert.equal(count,4)
  assert.equal(draft.full,'供应商交期延长')
  assert.match(h.warnings[0],/只有摘要/)
  assert.throws(()=>session.prose('无效标记[E80]',draft.evidenceIds))
})

test('美元换算、币种隔离、百分数方向和正则特殊字符',()=>{
  const rows=[row('sample','Sales $42.4 billion, $2.3 million, USD 243.37. Sales fell by 12 percent.')]
  const stocks=[{...input.holdings[0],name:'A (B)'}]
  assert.deepEqual(review('424亿美元，230万美元，243.37美元，下降12%',rows,input.date,stocks),[])
  assert.ok(review('424亿元，增长12%',rows,input.date,stocks).length>=2)
})

test('仅关注也能按期生成，无跨期跟踪，失败留存用量与旧稿',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let now=new Date('2026-06-01T01:00:00Z'),fail=false
  const ws=new Workspace(db,'live',{clock:()=>now,research:async (request,options)=>{
    assert.equal(request.evidence.length,0)
    assert.ok(!('memory' in request))
    if(fail)throw Error('test failure')
    return runResearch({...request,evidence:[{...row('r','材料'),publishedAt:request.date}]},{...options,search:null,complete:async(_,raw)=>{
      const p=JSON.parse(raw)
      return p.stage==='independent'?report:p.stage==='discussion'?{action:'PASS'}:{
        headline:'观察',brief:'进展',leadEvidenceIds:['E1'],paragraphs:[{chapter:'fundamental',text:'已核查',evidenceIds:['E1']}],watch:['下期变化']}
    }})
  }})
  await ws.changeHolding('',true,'watch','样本医药 (研究)')
  const id=ws.state().holdings[0].symbol
  await ws.changeHolding(id,true,'held')
  await ws.changeHolding(id,true,'watch')
  assert.equal(ws.state().holdings.length,1)
  assert.equal(new Workspace(db,'demo',{seed:false}).state().holdings.length,0)
  ws.setSchedule(true,'08:00')
  await ws.tick()
  const first=ws.state().latest!
  assert.equal(first.holdings[0].group,'watch')
  assert.match(markdown(first),/关注 · 样本医药/)
  await ws.changeHolding('nvda',true,'held')
  now=new Date(+now+86400000)
  const next=await ws.generate()
  assert.ok(!('memory' in next)&&!('watch' in next))
  assert.equal(ws.report(first.id).holdings.length,1)
  await ws.changeHolding(id,false)
  now=new Date(+now+86400000)
  const latest=await ws.generate()
  assert.ok(!('memory' in latest))
  fail=true
  await assert.rejects(ws.generate(),/test failure/)
  assert.equal(ws.state().latest?.id,latest.id)
  const rows=db.prepare("SELECT status,detail FROM daily_runs ORDER BY rowid").all()
  assert.equal(rows.length,4)
  assert.equal(rows[3].status,'failed')
  assert.equal(JSON.parse(String(rows[3].detail)).usage.modelCalls,0)
  assert.equal(JSON.parse(String(rows[1].detail)).meeting.strategy,'dynamic')
})

test('HTTP 后台生成、刷新、并发保护、历史归档与导出',{timeout:8000},async t=>{
  const db=new DatabaseSync(':memory:')
  const original={...process.env}
  const transport=globalThis.fetch
  Object.assign(process.env,{WC_DATA:'live',WC_LLM:'1',WC_SEARCH:'1',DEEPSEEK_API_KEY:'test-only',WC_STRATEGY:'dynamic'})
  delete process.env.WC_LLM_URL
  const ws=new Workspace(db,'live')
  const server=createServer(handler(ws,'.'))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr=server.address()
  if(!addr||typeof addr==='string')throw Error('no port')
  const base='http://127.0.0.1:'+addr.port+'/api/'
  const post=(path:string,payload:object)=>transport(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
  let resume!:()=>void
  const wait=new Promise<void>(resolve=>{resume=resolve})
  const release={promise:wait,resolve:resume}
  let ready!:()=>void,finish!:()=>void
  const editing=new Promise<void>(resolve=>{ready=resolve})
  const pause=new Promise<void>(resolve=>{finish=resolve})
  t.after(()=>{release.resolve();server.close();db.close();process.env=original})
  let privateTurns=0
  t.mock.method(globalThis,'fetch',async(url:string|URL,opts:RequestInit)=>{
    await release.promise
    if(String(url).endsWith('/tools/search'))return Response.json({results:[{title:'样本资料',content:'经营报告',date:'2025-02-03',url:'https://example.org/source'}]})
    const data=JSON.parse(String(opts.body))
    const packet=JSON.parse(data.messages[1].content)
    const result=(message:Turn)=>Response.json({usage:{prompt_tokens:20,completion_tokens:10},choices:[{message}]})
    if(packet.stage==='independent'){
      if(data.messages.length===2){
        assert.equal(data.tools[0].function.name,'search')
        return result(call('search',{query:'共同搜索'}))
      }
      if(data.messages[2].reasoning_content==='hidden-marker'&&data.messages[3].tool_call_id==='call1')privateTurns++
      return result(answer(report))
    }
    if(packet.stage==='discussion')return result(answer({action:'PASS'}))
    ready();await pause
    return result(answer({headline:'样例',brief:'导语',leadEvidenceIds:['E1'],paragraphs:[{chapter:'fundamental',text:'正文',evidenceIds:['E1'],messageIds:['m1']}]}))
  })
  assert.equal((await post('holdings',{symbol:'AAPL',group:'watch'})).status,200)
  assert.equal((await post('reports',{background:true})).status,202)
  assert.equal((await (await transport(base+'progress')).json()).busy,true)
  assert.equal((await post('reports',{background:true})).status,409)
  assert.equal((await post('holdings',{symbol:'NVDA'})).status,409)
  release.resolve()
  await editing
  const live=await (await transport(base+'progress')).json()
  assert.equal(live.trace.sections.length,3)
  assert.equal(live.trace.researchLog.length,3)
  assert.equal(live.trace.messages.length,3)
  assert.doesNotMatch(JSON.stringify(live),/hidden-marker|test-only|reasoning_content/)
  finish()
  for(let i=0;i<100&&ws.state().busy;i++)await new Promise(resolve=>setImmediate(resolve))
  const state=await (await transport(base+'state')).json()
  assert.equal(state.latest.usage.modelCalls,10)
  assert.equal(state.latest.usage.searchCalls,1)
  assert.equal(privateTurns,3)
  assert.equal(state.latest.sections.length,3)
  assert.doesNotMatch(JSON.stringify(state),/hidden-marker/)
  const output=await (await transport(base+'reports/'+state.latest.id+'/export')).text()
  assert.match(output,/关注 · 苹果/)
  assert.match(output,/https:\/\/example.org\/source/)
  for(const record of db.prepare('SELECT detail FROM daily_runs').all())assert.doesNotMatch(String(record.detail),/hidden-marker/)
})

test('仅同表继承十亿或百万美元单位，排除每股数据和跨表串用',()=>{
  for(const head of ['($ in billions, except earnings per share)','数据单位均为十亿美元']){
    const rows=[row('财报',head+'\nOperating income | $77.5 | 22 | %\nDiluted earnings per share\n | $2.70 | 10 | %\n* 说明\n价格 | $3.50 |')]
    assert.deepEqual(review('775亿美元，增长22%，每股2.70美元',rows,input.date,[]),[])
    assert.ok(review('27亿美元，35亿美元',rows,input.date,[]).length===2)
    assert.ok(review('99亿美元',[...rows,row('其他','价格 | $9.9 |')],input.date,[]).length)
  }
})

test('主编超出容量只重试主编，三至五分钟稿件不因字数退修',async()=>{
  const efforts:string[]=[]
  const r=await runResearch({...input,evidence:[row('source','季度报告')]},{search:null,chat:async (messages,tools,effort)=>{
    const p=JSON.parse(messages[1].content!)
    if(p.stage==='independent')return answer(report)
    if(p.stage==='discussion')return answer({action:'PASS'})
    efforts.push(effort)
    if(efforts.length===1)throw new ContextLimitError('输出达到模型容量，未采用截断稿')
    const body='长'.repeat(1700)
    return answer({headline:'本期',brief:'观察',leadEvidenceIds:['E1'],paragraphs:[{chapter:'fundamental',text:body,evidenceIds:['E1']}]})
  }})
  assert.deepEqual(efforts,['max','off'])
  assert.equal(r.insights?.[0].fact.length,1700)
  assert.deepEqual(r.insights?.[0].evidenceIds,['source'])
  assert.ok(!r.warnings.some(x=>x.includes('1702字')))
})

test('不响应的质疑作为待核实交给主编，禁止引用被替代的发言',async()=>{
  const r=await runResearch({...input,evidence:[row('x','报告')]},{complete:async(_,raw)=>{
    const p=JSON.parse(raw)
    if(p.stage==='independent')return report
    if(p.stage==='discussion'){
      if(p.role==='macro')return {...report,action:'CHALLENGE',target:'business'}
      if(p.role==='fundamental')return {...report,action:'REVISE'}
      return {action:'PASS'}
    }
    return {headline:'标题',brief:'导语',leadEvidenceIds:['E1'],
      paragraphs:[{chapter:'fundamental',text:'判断',evidenceIds:['E1'],messageIds:p.correction?['m5']:['m3']}]}
  }})
  assert.deepEqual(r.meeting?.pending,['m4'])
  assert.ok(r.warnings.some(s=>s.includes('失效')))
  assert.deepEqual(r.insights?.[0].messageIds,[])
})
