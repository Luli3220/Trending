import { dateCN, resolve } from './model.ts'
import type { DataProvider, Kind, Material } from './model.ts'

// 虚构专题。每条内容都标识演示来源，不给虚构信息拼接看似真实的外链。
const labels: Record<Kind, string> = {
  policy: '政策征求意见稿', filing: '企业经营简报', quote: '收盘行情',
  community: '车主讨论', news: '渠道走访', industry: '乘用车零售月报',
}
type Note = [string, string]
const shared: Partial<Record<Kind, Note>> = {
  policy: ['乘用车置换支持方案仍在征求意见',
    '置换支持草案拟将补贴资格核验提前至下单环节，正式文本和实施日期均未确定。草案没有明确已下订车辆能否追溯适用，不能据此把意向订单计入当期销量。'],
  industry: ['国内狭义乘用车零售环比增长 3.1%',
    '上月国内狭义乘用车终端零售环比增长 3.1%，新能源车型零售占比为 54%。统计排除出口和经销商进货，不能直接与车企全球批发或交付增速相减。'],
  news: ['经销商走访显示，门店优惠集中在库存车型',
    '样本中的 12 家门店有 5 家对指定库存车型提供限时权益，其余 7 家维持原方案。走访只覆盖两座城市，没有发现全国统一调整指导价的通知。'],
}
const business: Record<string, Note> = {
  BYD: ['上月批发量环比增长 8.2%',
    '比亚迪上月整车批发量环比增长 8.2%，海外销量占比为 26%。简报没有拆分国内终端零售与渠道库存，海外批发增长能否转化为回款仍需核对。'],
  SAIC: ['自主品牌占比升至 61%',
    '上汽集团上月整车批发量环比增长 1.7%，自主品牌占比升至 61%。集团口径同时覆盖合资及自主品牌，单一品牌的门店折扣无法外推至集团毛利。'],
  LI: ['上月交付环比增长 4.6%',
    '理想汽车上月交付量环比增长 4.6%，新增 8 个交付中心。简报没有披露新增订单和取消率，提车加快也可能来自消化积压订单。'],
  NIO: ['上月交付环比下降 2.3%',
    '蔚来上月交付量环比下降 2.3%，其中一个车型系列处于新老款切换期。简报未分拆产能调整与订单变化，需继续观察换款后的交付恢复速度。'],
}
const sentiment: Record<string, Note> = {
  BYD: ['限时优惠引起全国降价猜测',
    '比亚迪车主讨论中出现门店限时优惠截图，部分转发将其解读为全国降价。截图没有完整标明适用城市、车型或有效期，尚无独立确认。'],
  SAIC: ['旧款清库讨论升温',
    '部分车主转发上汽旗下品牌的库存车优惠信息，涉及不同配置和车龄。讨论没有给出成交单，无法判断是否影响当期新车售价。'],
  LI: ['提车等待时间变短的说法待核实',
    '有理想车主分享提车时间提前的经历，评论对需求走弱还是交付提速存在分歧。样本只涉及个别城市，未披露下单日期和车型分布。'],
  NIO: ['换款前的观望情绪受到关注',
    '一些蔚来准车主讨论是否等新款再下单，转发中出现退订猜测。公开样本无法核对真实订单与退款记录，评论量不等于取消量。'],
}
const quotes: Record<string, Note> = {
  '002594.SZ': ['收涨 2.4%，强于沪深 300', '比亚迪 A 股收涨 2.4%，沪深 300 同期上涨 0.6%，个股成交量较前一交易日增加 18%。'],
  '01211.HK': ['收涨 1.9%，强于恒指', '比亚迪 H 股收涨 1.9%，恒生指数同期上涨 0.4%，成交量较前一交易日增加 12%。'],
  '02015.HK': ['收涨 1.2%，成交量放大', '理想汽车港股收涨 1.2%，恒生指数同期上涨 0.4%，成交量较前一交易日增加 9%。'],
  '09866.HK': ['收跌 0.8%，与恒指走势分化', '蔚来港股收跌 0.8%，恒生指数同期上涨 0.4%，成交量较前一交易日减少 6%。'],
  '600104.SH': ['收涨 0.3%，落后沪深 300', '上汽集团收涨 0.3%，沪深 300 同期上涨 0.6%，成交量较前一交易日减少 4%。'],
}

export function demoSource(kind: Kind) {
  return '演示·' + labels[kind]
}

export const demo: DataProvider = {
  name: '演示',
  supports: n => n.mode === 'demo',
  async fetch(need, now): Promise<Material[]> {
    const symbol = need.subject
    let note = shared[need.dataset]
    let prefix = ''
    if (need.scope === 'security') {
      const { issuerId, name } = resolve(symbol)
      prefix = name + ' · '
      if (need.dataset === 'filing') note = business[issuerId]
      if (need.dataset === 'quote') note = quotes[symbol]
      if (need.dataset === 'community') note = sentiment[issuerId]
    }
    if (!note) throw new Error('没有对应的演示档案')
    const hours = { filing: 8, quote: 16, policy: 9, community: 13, news: 14, industry: 11 }
    const slot = Date.parse(dateCN(now) + 'T00:00:00+08:00') + hours[need.dataset] * 3600_000
    const at = slot > now ? slot - 86400_000 : slot
    return [{ title: prefix + note[0], text: note[1], publishedAt: new Date(at).toISOString() }]
  },
}
