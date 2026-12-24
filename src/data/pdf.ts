import { Worker } from 'node:worker_threads'
import { dateCN, type Material } from './model.ts'

type Document = { pages:string[]; total:number }
const limit = 12 * 1024 * 1024

async function download(url:string, signal:AbortSignal) {
  const res = await fetch(url,{ signal, redirect:'error', headers:{ Accept:'application/pdf' } })
  if (!res.ok || !res.body || Number(res.headers.get('content-length'))>limit) {
    await res.body?.cancel()
    return
  }
  const stream=res.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  for (;;) {
    const part=await stream.read()
    if (part.done) break
    size+=part.value.length
    if (size>limit) { await stream.cancel(); return }
    chunks.push(part.value)
  }
  const bytes=Buffer.concat(chunks)
  if (bytes.toString('ascii',0,5)==='%PDF-') return bytes
}

function parse(bytes: Uint8Array,signal:AbortSignal) {
  signal.throwIfAborted()
  return new Promise<Document|null>(resolve=>{
    const worker=new Worker(new URL('./pdf-reader.ts',import.meta.url),{
      workerData:bytes,env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:192},
    })
    const stop=()=>finish(null)
    function finish(doc:Document|null) {
      signal.removeEventListener('abort',stop)
      void worker.terminate()
      resolve(doc)
    }
    worker.once('message',finish)
    worker.once('error',stop)
    worker.once('exit',()=>resolve(null))
    signal.addEventListener('abort',stop,{once:true})
  })
}

// 只在列头与各项均能匹配时标记产销表。累计同比不能用作本月同比。
function production(page:string) {
  const header='本月 去年同期 本年累计 去年累计 累计同比'
  if (!/单位[:：] *辆/.test(page) || !page.includes('产量 销量') ||
    !page.includes(header+' '+header)) return
  const rows:string[]=[]
  for(const line of page.split('\n')){
    const m=/^(新能源汽车|-?乘用车|-?纯电动|-?插电式混合动力|合计) ((?:[-+%,.\d]+ ){9}[-+%,.\d]+)$/.exec(line)
    if(!m)continue
    const values=m[2].split(' ')
    if(![4,9].every(i=>values[i].endsWith('%')))continue
    rows.push(m[1]+'｜产量 '+values.slice(0,5).join(' ')+'｜销量 '+values.slice(5).join(' '))
  }
  if(!rows.length)return
  const note=page.match(/注[:：].{1,130}出口.{1,100}辆。/)?.[0]
  return ['单位：辆。产量、销量各列依次为 '+header,...rows.slice(0,2),note,...rows.slice(2),
    page.match(/上述产、销量数字未经审核[^。]*。/)?.[0]?.replace(/\n/g,'')].filter(Boolean).join('\n')
}

function capital(pages:string[]) {
  const rows:string[]=[]
  let current=''
  for(const [p,page] of pages.entries()) {
    let active=false
    for(const line of page.split('\n')){
      const type=line.match(/(?:股份類別 |普通股 )([AHBC])(?:類| 於)/)?.[1]
      if(type) current=type
      if(/已發行股份.*庫存股份數目.*已發行股份總數/.test(line))active=true
      if(!active)continue
      if(/^(?:上月底結存|期初結存|本月底結存|期末結存) [,\d]+ [,\d]+ [,\d]+$/.test(line)
        || /^其他 [+-][,\d]+/.test(line) || /轉換.+普通股/.test(line)||/^\d{4}年\d+月\d+日$/.test(line)){
        rows.push('第'+(p+1)+'页 '+(current?current+'類 ':'')+line)
      }
      if(/^(?:期末結存|本月底結存)/.test(line))active=false
    }
  }
  return rows.length?['单位：股。各列依次为已發行股份（不包括庫存股份）數目、庫存股份數目、已發行股份總數。',...rows].join('\n'):''
}

const oneLine=(s:string)=>s.replace(/\n/g,'').replace(/[ \t]+/g,' ').trim()

// 从业务披露中选原句。保留币种、同比、期间和页码，始终回链至交易所附件。
function passages(title:string,pages:string[]) {
  if(/产销/.test(title)){
    for(const [p,page] of pages.entries()){
      const table=production(page)
      if(table)return '第'+(p+1)+'页\n'+table
    }
  }
  if(/披露报表|月报表|证券变动/.test(title)){
    const rows=capital(pages)
    if(rows)return rows
  }
  const matches:{s:string;rank:number}[]=[]
  for(const [p,page] of pages.entries()) {
    const add=(text:string,rank:number)=>{
      if(text.length>5 && text.length<390)matches.push({s:'第'+(p+1)+'页 '+text,rank})
    }
    const lines=page.replace(/^(?:[ivx]{1,4}|\d{1,3}|投资者关系|活动主要内|容介绍)$/gm,'')
    if(/交付/.test(title)) {
      for(const m of lines.matchAll(/^• *(.+?交付.+)$/gm))add(m[1],0)
      const brands=oneLine(lines).match(/有關交付包括[^。]{5,190}。/)
      if(brands)add(brands[0],1)
    } else if(/业绩|季度报告|年度报告|年报|中报/.test(title)) {
      for(const m of lines.matchAll(/^• *([^•]+?。)/gm)){
        const sentence=oneLine(m[1])
        // 排除期后展望，避免把下一季度指引混入本期业绩。每个口径仅留一处。
        if (/介乎|預[測計]|预[测计]|展望|指引|可能|每股/.test(sentence)) continue
        const topics=[/收入總額|营业收入/,/淨虧損|淨利潤|净亏损|净利润/,/汽車毛利率/,/毛利率/,/交付量/,/經營虧損|經營利潤/,/現金及現金等價物/,/汽車銷售額/]
        const index=topics.findIndex(t=>t.test(sentence))
        if(index>=0 && /\d/.test(sentence) && !matches.some(m=>m.rank===index))add(sentence,index)
      }
    } else if(/投资者/.test(title)) {
      for(const q of lines.split(/(?=问题[一二三四五六七八九十\d]+[：:])/)){
        if(q.startsWith('问题')&&q.includes('答：'))add(oneLine(q).split('。')[0]+'。',0)
      }
    } else if(/授出|股权激励/.test(title)){
      for(const m of oneLine(lines).matchAll(/於\d{4}年\d+月\d+日，本公司[^。]{1,330}授出合共[^。]{1,180}。/g))add(m[0],m[0].includes('%')?0:1)
    }
  }
  if(!matches.length){
    for(const [p,page] of pages.slice(0,5).entries()){
      const parts=page.split(/(?<=。)\n?|(?<=%)\n/)
      for(const part of parts){
        const s=oneLine(part)
        if(s.length>10&&s.length<350&&/\d/.test(s)&&!/不負責|概不|风险提示/.test(s))
          matches.push({s:'第'+(p+1)+'页 '+s,rank:/收入|利润|銷售|增長|增长|同比/.test(s)?0:1})
      }
    }
  }
  return matches.sort((a,b)=>a.rank-b.rank).slice(0,9).map(m=>m.s).join('\n') || '第1页 '+pages[0]
}

// 部分港股 PDF 为了加粗，把连续汉字逐字绘制两次。仅压缩三个以上成对的汉字，
// 不触碰数字、英文及正常的“人人”等叠词。
function dedouble(text:string) {
  return text.replace(/(?:([\p{Script=Han}])\1){3,}/gu, run =>
    run.replace(/([\p{Script=Han}])\1/gu,'$1'))
}

export function filingMaterial(item:Material,doc:Document):Material {
  const pages=doc.pages.map(dedouble)
  const {total}=doc
  if(!pages.length||pages.join('').replace(/\s/g,'').length<80)return item
  const text=pages.map((s,p)=>'【第'+(p+1)+'页】\n'+s).join('\n\n')
  const truncated=pages.length<total||text.length>80_000
  const publisher=item.text.match(/^(.{1,45})披露《/)?.[1]
  const prefix=(publisher??'发行人')+' · '+dateCN(Date.parse(item.publishedAt))+'披露《'+item.title+'》PDF 摘录\n'
  const copy=prefix+passages(item.title,pages)
  const end=copy.length>1000?copy.slice(0,999).replace(/\n[^\n]*$/,''):copy
  return {...item, text:end.length>prefix.length?end:copy.slice(0,999)+'…',
    body:{kind:'pdf',publisher,originalLength:text.length,text:text.slice(0,80_000),
      locator:'PDF 共 '+total+' 页'+(truncated?'，截取前 '+pages.length+' 页内文本，最多 8 万字符':'，已提取全部页面的文本层')}}
}

export async function extractFiling(item:Material,signal:AbortSignal,timeout=12_000):Promise<Material> {
  if(item.body||signal.aborted||!item.url||!/^https:\/\/static\.cninfo\.com\.cn\/finalpage\/\d{4}-\d\d-\d\d\/[\w-]+\.pdf$/i.test(item.url))return item
  try{
    const timer=AbortSignal.any([signal,AbortSignal.timeout(timeout)])
    const bytes=await download(item.url,timer)
    if(!bytes)return item
    const doc=await parse(bytes,timer)
    return doc?filingMaterial(item,doc):item
  } catch {return item}
}
