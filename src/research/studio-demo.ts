import {setTimeout as wait} from 'node:timers/promises'
import type {Session} from './harness.ts'
import type {Room} from './studio.ts'

// 演示通过相同的分派、引用、修订与持久化路径，不调用外部模型。
export async function demoTurn(room:Room,s:Session,phase:string,signal:AbortSignal){
  await wait(phase==='audit'?160:Math.max(0,Math.min(8000,Number(process.env.WC_DEMO_DELAY_MS??620))),undefined,{signal})
  const questions=room.entries.filter(e=>e.author==='user').map(e=>e.text)
  const baseline=questions.findLastIndex(s=>/回到.*基准/.test(s))
  const applicable=questions.filter((s,i)=>i>=baseline||!/假如|如果|假设|若是/.test(s))
  const input=applicable.join(' ')
  const query=questions.at(-1)!
  if(/什么意思|解释一下|什么叫|怎么计算/.test(query)&&['plan','solo'].includes(phase))
    return {intent:'question',message:'同比增长是把本期和上年同期对比。增速相减得到百分点差，份额还要看公司出货量占市场总量的比例。'}
  if(/折旧|残值|汇率|分批投用|税率|阶梯价/.test(query)&&['plan','solo'].includes(phase))
    return {intent:'question',message:'离线案例只支持单价、采购额、锁价比例和数量或预算约束。这个新条件需要在线研究。'}
  const changes=[...input.matchAll(/(?:涨价|涨幅|上涨|涨|提价)[^\d%％]{0,8}(\d+(?:\.\d+)?)\s*[%％]/g)]
  const rate=Number(changes.at(-1)?.[1]??15)
  const lock=Number([...input.matchAll(/(\d+(?:\.\d+)?)\s*[%％]\s*(?:的订单|的采购额|已|已经|是|为|部分)*锁价|锁价(?:比例)?[^\d%％]{0,6}(\d+(?:\.\d+)?)\s*[%％]/g)].at(-1)?.slice(1).find(Boolean)??0)
  if(lock>100&&['plan','solo'].includes(phase))return {intent:'question',message:'锁价比例不能超过 100%，请确认这个数字。'}
  const lastAssumption=applicable.findLast(q=>/固定预算|预算不变|预算固定|总额不变|数量不变|采购量不变/.test(q))??''
  const budget=/固定预算|预算不变|预算固定|总额不变/.test(lastAssumption)
  const price=/涨价|价格上涨|成本测算|采购|预算/.test(input)
  const amount=Number([...input.matchAll(/(\d+(?:\.\d+)?)\s*亿/g)].at(-1)?.[1]??100)
  const delta=Number(((100/(1+rate/100)-100)*(1-lock/100)).toFixed(1))
  const extra=Number((amount*(1-lock/100)*rate/100).toFixed(2))
  const state={
    goal:price?'采购价格变化如何影响开支和交付？':'远帆科技的交付与市场份额',
    constraints:price?['假设设备单价上涨 '+rate+'%', '原采购额 '+amount+' 亿元','锁价 '+lock+'%',budget?'预算不变':'采购量不变']:['仅使用远帆科技的虚构资料'],
    changes:price?(lock?['锁价部分不受涨价影响，只对剩下的 '+(100-lock)+'% 测算。']:budget?['预算固定，改算可买到的设备数量。']:[]):['现有库存能覆盖已签订单，供货延迟还不能解释当季份额下降。'],
    open:price?(lock?[]:['还有多少订单采用固定价格？']):['新订单有没有流向竞争对手？'],
  }
  if(phase==='audit')return {facts:price?[]:[{claim:'公司本季增长10%',source:1},{claim:'行业本季增长20%',source:2}],verdict:'pass',note:price?'对照固定预算和固定采购量两个条件。':'已区分增速差和份额变化。',issues:[],calculations:price?[
    {label:'保持数量的追加预算（亿元）',expression:amount+' × (1 - '+lock+'%) × '+rate+'%',result:String(extra)},
    {label:'预算固定的采购量变化',expression:'(1 / (1 + '+rate+'%) - 1) * (1 - '+lock+'%)',result:delta+'%'},
  ]:[{label:'本季落后行业的百分点',expression:'20 - 10',result:'10'}]}
  if(phase==='plan')return {...state,message:price?'这里有个关键区别，涨价以后是多花钱，还是少买设备？':'先检查份额变化，再核实供应商交期能否解释这个变化。',
    jobs:[{role:'fundamental',task:price?'把假设和计算过程列出来。':'请对照两季度的公司和行业增速。'}]}
  const invite=phase==='work'&&!price?[{role:'business',task:'这次延期波及已签订单了吗？如果只影响新订单，就解释不了本季度的变化。'}]:[]
  const ref=(id:string)=>'['+s.code(id)+']'
  const delivery='新订单交期从四周延至六周'+ref('supplier')+'。现有库存可以覆盖本季度已确认的订单'+ref('inventory')+'。仅据交期不能把本季份额下降归因于供货延误，还需客户转单或竞争对手接单的证据。'
  const heading='> 离线示例 · 使用虚构资料演示协作，不代表实际公司情况。\n\n'
  if(s.role==='business'&&phase==='work'&&price)return {...state,message:'没有合同原文，锁价范围只能按你给的条件测算。'}
  if(s.role==='business')return {...state,title:'交期变化的影响范围',message:'现有订单有库存缓冲，下一季的备货量仍未知。',revision:'区分新订单和已签订单。',markdown:heading+delivery}
  if(s.role==='macro')return {...state,title:'进口审查适用范围',message:'办法还在征求意见，暂不能把通关成本计入本季。',revision:'区分草案和已实施规则。',markdown:heading+'拟增加原产地证明，实施时间待定'+ref('policy')+'。应先核对部件来源，再判断涉及多少订单。'}
  const summary=budget?'预算固定，可采购数量下降约 '+Math.abs(delta)+'%。':'要维持原采购量，需要追加 '+extra+' 亿元。'
  const result=price?summary:'远帆本季增速落后行业 10 个百分点。'
  const message=phase==='work'?(price?'涨幅还是 '+rate+'%。'+(lock?'已锁价的 '+lock+'% 要从受影响的部分扣掉。':'先按全部设备都要重新定价来算。'):'公司增长 10%，市场却增长了 20%。份额下滑可以算出来，但原因还要查。'):result
  const analysis=price?'| 假设 | 计算 | 变化 |\n|---|---|---:|\n| 数量不变 | '+amount+' 亿 × (1 − '+lock+'%) × '+rate+'% | +'+extra+' 亿元 |\n| 预算不变 | (1 ÷ (1 + '+rate+'%) − 1) × (1 − '+lock+'%) | '+delta+'% |\n\n以上仅为情景算例，假设锁价部分原价交付，其他设备配置不变。':
    '| 同比出货量 | 上季度 | 本季度 |\n|---|---:|---:|\n| 远帆科技 '+ref('company')+' | 16% | 10% |\n| 全球行业 '+ref('industry')+' | 12% | 20% |\n\n上季度领先 4 个百分点，本季度落后 10 个百分点。增速差不能直接当作市场份额的降幅。'
  return {...state,title:price?'采购预算敏感性测算':'增长与份额对照',message,markdown:heading+'## '+result+'\n\n'+analysis+(s.role==='editor'&&!price?'\n\n## 交付风险\n\n'+delivery:''),
    invites:invite,revision:s.role==='editor'&&!price?'补充供货说明和库存依据，将交付风险与当季增速分开。':state.changes[0]??result,chart:price?[]:[{label:'远帆',percent:10},{label:'行业',percent:20}]}
}
