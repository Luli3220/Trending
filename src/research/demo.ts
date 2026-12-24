import type {Chapter,Evidence,Message,ResearchInput,ResearchResult,ReportSection} from '../contracts.ts'

// 纯离线阅读样例。所有情境与公司均为虚构，用户添加真实公司也不会替换案例主体。
export async function demoResearch(input:ResearchInput):Promise<ResearchResult>{
  if(input.mode!=='demo')throw Error('仅用于离线演示')
  const at=input.asOf??input.date+'T00:00:00+08:00'
  function sample(id:string,kind:Evidence['kind'],title:string,text:string):Evidence{
    return {id,kind,title,text,publishedAt:at,fetchedAt:at,mode:'demo',source:'虚构案例',symbols:[]}
  }
  const evidence=[
    sample('company','filing','远帆科技季度经营简报','本季度全球出货量同比增长 10%，上季度同比增长 16%。海外收入占比过半。'),
    sample('industry','industry','全球同类产品出货量调查','本季度全球同类产品出货量同比增长 20%，上季度同比增长 12%。'),
    sample('supplier','news','青屿电子供货说明','一条部件产线停工。复产前，新订单的交期由四周延长至六周。远帆科技为其客户之一。'),
    sample('inventory','filing','远帆科技说明库存安排','公司表示现有库存可覆盖本季度已确认的交付计划。没有公布下季度备货量。'),
    sample('policy','policy','进口审查办法征求意见稿','拟增加进口部件的原产地证明。实施时间未定。'),
  ]
  const originals:ReportSection[]=[
    {role:'business',title:'供应商延迟交货',summary:'交期延长可能拖慢本季交付。',full:'新增订单需要多等两周。能否按时交货，还要看远帆手上的库存。',evidenceIds:['supplier']},
    {role:'macro',title:'进口审查仍在征求意见',summary:'原产地证明可能增加通关时间。',full:'需要先核实远帆的进口路线与规则适用范围，草案还不能用来解释当季表现。',evidenceIds:['policy']},
    {role:'fundamental',title:'增长从领先转为落后',summary:'公司增速放慢，同行业却在加速。',full:'上季度出货量增速领先行业 4 个百分点，本季度落后 10 个百分点。',evidenceIds:['company','industry']},
  ]
  originals.forEach((draft,i)=>{draft.messageId='m'+(i+1)})
  const messages:Message[]=originals.map((s,i)=>({...s,id:'m'+(i+1),stage:'independent'}))
  const revised:ReportSection={role:'business',messageId:'m5',title:'交付风险更可能出现在下一季',
    summary:'库存覆盖本季已确认订单，后续新订单仍有风险。',full:'供应商的延迟只涉及新增订单，现有库存能缓冲近期冲击。需核实下季备货量和第二供应商能否补位。',evidenceIds:['supplier','inventory']}
  messages.push({id:'m4',sequence:4,stage:'discussion',role:'fundamental',action:'CHALLENGE',target:'business',triggerIds:['m1'],
    summary:'现有库存能否覆盖已签订单？',full:'供应商只说新订单延期，不能据此推断本季交付受影响。',evidenceIds:['supplier']},
    {...revised,id:'m5',sequence:6,stage:'discussion',action:'REVISE',triggerIds:['m4']})
  const paragraph=(chapter:Chapter,title:string,fact:string,evidenceIds:string[],messageIds:string[])=>({chapter,title,fact,evidenceIds,messageIds,reading:'',caveat:''})
  return {headline:'远帆科技多卖了 10%，为什么份额反而在缩小？',
    brief:'远帆的出货量增长了 10%，全球市场却增长了 20%。供应商交货延迟可能影响下季接单，但公司现有库存足以覆盖本季已确认的订单。',
    leadEvidenceIds:['company','industry','supplier','inventory'],insights:[
      paragraph('business','库存能争取多少时间？','供应商青屿电子停了一条产线，新订单要多等两周。远帆随后披露，现有库存足够交付本季已确认的订单。这条消息更可能影响下季接单，暂时无法解释已经发生的份额下滑。',['supplier','inventory'],['m4','m5']),
      paragraph('macro','进口审查可能拉长备货时间','远帆过半收入来自海外。如果进口审查新规落地，额外证明可能拖长备货时间。草案仍在征求意见，哪些供货路线会受影响还不清楚。',['policy','company'],['m2']),
      {...paragraph('fundamental','从领先行业到落后十个百分点','上季度，全球同类产品的出货量增长 12%，远帆增长 16%。这一季，市场增速升到 20%，远帆却降到 10%。这意味着每卖出同样多的产品，属于远帆的那一份变小了。',['company','industry'],['m3']),rates:[
        {label:'上季度 · 远帆',percent:16,evidenceIds:['company']},
        {label:'上季度 · 全球市场',percent:12,evidenceIds:['industry']},
        {label:'本季度 · 远帆',percent:10,evidenceIds:['company']},
        {label:'本季度 · 全球市场',percent:20,evidenceIds:['industry']},
      ]},
    ],
    researchLog:[
      {role:'business',stage:'independent',tool:'read',query:'',purpose:'查阅模拟供货说明',ids:['supplier'],status:'离线示例'},
      {role:'fundamental',stage:'independent',tool:'read',query:'',purpose:'对照两季公司和市场增速',ids:['company','industry'],status:'离线示例'},
      {role:'macro',stage:'independent',tool:'read',query:'',purpose:'核对草案的适用范围',ids:['policy'],status:'离线示例'},
      {sequence:5,role:'business',stage:'discussion',tool:'read',query:'',purpose:'根据基本面专家的质疑核对库存',ids:['inventory'],status:'离线示例'},
    ],
    sections:[revised,...originals.slice(1)],originals,messages,evidence,
    warnings:[],engine:'rules',author:'demo'}
}
