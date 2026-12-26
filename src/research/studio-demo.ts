import {setTimeout as wait} from 'node:timers/promises'
import type {Session} from './harness.ts'
import type {Room} from './studio.ts'

// 演示通过相同的分派、引用、修订与持久化路径，不调用外部模型。
export async function demoTurn(room:Room,s:Session,phase:string,signal:AbortSignal){
  await wait(phase==='audit'?160:620,undefined,{signal})
  const questions=room.entries.filter(e=>e.author==='user').map(e=>e.text)
  const input=questions.join(' ')
  const rate=Number([...input.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)].at(-1)?.[1]??15)
  const lastAssumption=questions.findLast(q=>/固定预算|预算不变|预算固定|总额不变|数量不变|采购量不变/.test(q))??''
  const budget=/固定预算|预算不变|预算固定|总额不变/.test(lastAssumption)
  const price=/涨价|价格上涨|成本测算|采购|预算/.test(input)
  const amount=Number([...input.matchAll(/(\d+(?:\.\d+)?)\s*亿/g)].at(-1)?.[1]??100)
  const delta=Number((100/(1+rate/100)-100).toFixed(1))
  const extra=Number((amount*rate/100).toFixed(2))
  const state={
    goal:price?'采购价格变化如何影响开支和交付？':'远帆科技的交付与市场份额',
    constraints:price?['假设设备单价上涨 '+rate+'%', '原采购额 '+amount+' 亿元',budget?'预算不变':'采购量不变']:['仅使用远帆科技的虚构资料'],
    changes:price?[budget?'固定预算，改算可买到的设备数量':'固定采购量，测算追加预算']:['对照公司与行业口径'],
    open:[price?'还有多少订单采用固定价格？':'下季度库存能否覆盖延期？'],
  }
  if(phase==='audit')return {verdict:'pass',note:price?'对照固定预算和固定采购量两个条件。':'已区分增速差和份额变化。',issues:[],calculations:price?[
    {label:'保持数量的追加预算（亿元）',expression:amount+' × '+rate+'%',result:String(extra)},
    {label:'预算固定的采购量变化',expression:'1 / (1 + '+rate+'%) - 1',result:delta+'%'},
  ]:[{label:'本季落后行业的百分点',expression:'20 - 10',result:'10'}]}
  if(phase==='plan')return {...state,message:price?'这里有个关键区别，涨价以后是多花钱，还是少买设备？':'先检查份额变化，再核实供应商交期能否解释这个变化。',
    jobs:[{role:'fundamental',task:price?'把假设和计算过程列出来。':'请对照两季度的公司和行业增速。'}]}
  const invite=phase==='work'&&!price?[{role:'business',task:'这次延期波及已签订单了吗？如果只影响新订单，就解释不了本季度的变化。'}]:[]
  const ref=(id:string)=>'['+s.code(id)+']'
  const delivery='新订单交期从四周延至六周'+ref('supplier')+'。现有库存可以覆盖本季度已确认的订单'+ref('inventory')+'。'
  const heading='> 离线示例 · 使用虚构资料演示协作，不代表实际公司情况。\n\n'
  if(s.role==='business')return {...state,title:'交期变化的影响范围',message:'现有订单有库存缓冲，下一季的备货量仍未知。',revision:'区分新订单和已签订单。',markdown:heading+delivery}
  if(s.role==='macro')return {...state,title:'进口审查适用范围',message:'办法还在征求意见，暂不能把通关成本计入本季。',revision:'区分草案和已实施规则。',markdown:heading+'拟增加原产地证明，实施时间待定'+ref('policy')+'。应先核对部件来源，再判断涉及多少订单。'}
  const summary=budget?'预算固定，可采购数量下降约 '+Math.abs(delta)+'%。':'要维持原采购量，需要追加 '+extra+' 亿元。'
  const result=price?summary:'远帆本季增速落后行业 10 个百分点。'
  const analysis=price?'| 假设 | 计算 | 变化 |\n|---|---|---:|\n| 数量不变 | '+amount+' 亿 × '+rate+'% | +'+extra+' 亿元 |\n| 预算不变 | 1 ÷ (1 + '+rate+'%) − 1 | '+delta+'% |\n\n以上仅为情景算例，未考虑长期合约和采购结构。':
    '| 同比出货量 | 上季度 | 本季度 |\n|---|---:|---:|\n| 远帆科技 '+ref('company')+' | 16% | 10% |\n| 全球行业 '+ref('industry')+' | 12% | 20% |\n\n上季度领先 4 个百分点，本季度落后 10 个百分点。增速差不能直接当作市场份额的降幅。'
  return {...state,title:price?'采购预算敏感性测算':'增长与份额对照',message:result,markdown:heading+'## '+result+'\n\n'+analysis+(s.role==='editor'&&!price?'\n\n## 交付风险\n\n'+delivery:''),
    invites:invite,revision:s.role==='editor'&&!price?'补充供货说明和库存依据，将交付风险与当季增速分开。':state.changes[0],chart:price?[]:[{label:'远帆',percent:10},{label:'行业',percent:20}]}
}
