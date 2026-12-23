import test from 'node:test'
import assert from 'node:assert/strict'
import { extractFiling, filingMaterial } from '../src/data/pdf.ts'
import type { Material } from '../src/data/model.ts'

const item:Material={
  publishedAt:'2026-10-31T16:00:00.000Z',title:'产销快报',
  url:'https://static.cninfo.com.cn/finalpage/2026-11-01/123456.PDF',
  text:'示例车企披露《产销快报》。仅获取公告索引。',
}

test('核对表头及列数后才标注产量和销量，保留期间、单位、页码及原文',()=>{
  const h='本月 去年同期 本年累计 去年累计 累计同比'
  const table='单位：辆\n产量 销量\n项目类别 '+h+' '+h+'\n新能源汽车 120 110 1,000 1,100 -9.09% 100 90 800 810 -1.23%'
  const r=filingMaterial(item,{pages:[table],total:1})
  assert.match(r.text,/示例车企 · 2026-11-01披露/)
  assert.match(r.text,/产量 120 110 1,000 1,100 -9.09%｜销量 100 90 800 810 -1.23%/)
  assert.ok(r.body?.text.includes(table))
  assert.match(r.body!.text,/【第1页】/)
  const changed=filingMaterial(item,{pages:[table.replace('累计同比','本月同比')],total:1})
  assert.doesNotMatch(changed.text,/｜销量/)
})

test('季报摘录排除指引，正文与缩略文本分别限长，失败保留索引',()=>{
  const quarterly={...item,title:'第三季度业绩公告'}
  const page='• 第三季度收入總額為人民幣10億元，同比增長10%。\n• 本期淨虧損為人民幣2億元。\n• 明年收入總額介乎11億元至13億元。'
  const r=filingMaterial(quarterly,{pages:[page,page,'其他'.repeat(40_000)],total:8})
  assert.equal(r.text.split('收入總額').length,2)
  assert.match(r.text,/第1页 本期淨虧損為人民幣2億元/)
  assert.doesNotMatch(r.text,/介乎/)
  assert.equal(r.body?.text.length,80_000)
  assert.ok(r.body!.originalLength>80_000 && r.body!.text.includes('介乎'))
  assert.match(r.body!.locator,/截取/)
  assert.ok(r.text.length<=1000)
  assert.equal(filingMaterial(quarterly,{pages:['','2'],total:2}),quarterly)
})

test('股本变动保留 A/B 两端记录及相反符号，不从单侧增加推断总增发',()=>{
  const page=(k:string,delta:string)=>'股份類別 '+k+'類\n已發行股份（不包括庫存股份）數目 庫存股份數目 已發行股份總數\n其他 '+delta+' 0 '+delta+' 新增\n轉換B類普通股至A類普通股'
  const r=filingMaterial({...item,title:'翌日披露报表'},{pages:[page('A','+25'),page('B','-25')],total:2})
  assert.match(r.text,/第1页 A類 其他 \+25/)
  assert.match(r.text,/第2页 B類 其他 -25/)
})

test('仅下载巨潮 PDF，禁止外站或重定向，响应超限、内容非 PDF 和取消均回退索引',async t=>{
  const signal=new AbortController()
  const mock=t.mock.method(globalThis,'fetch',async (_url:string,options:RequestInit)=>{
    assert.equal(options.redirect,'error')
    return new Response('not PDF')
  })
  const other={...item,url:'https://static.cninfo.com.cn.other.invalid/finalpage/2026-11-01/1.pdf'}
  assert.equal(await extractFiling(other,signal.signal),other)
  assert.equal(mock.mock.callCount(),0)
  assert.equal(await extractFiling(item,signal.signal),item)
  mock.mock.mockImplementation(async()=>new Response('test',{headers:{'content-length':String(13*1024*1024)}}))
  assert.equal(await extractFiling(item,signal.signal),item)
  signal.abort()
  assert.equal(await extractFiling(item,signal.signal),item)
  assert.equal(mock.mock.callCount(),2)
})

// 完全本地构造一页可搜索的最小 PDF，无网络，无发行人真实数据。
function samplePDF() {
  const stream='BT /F1 10 Tf 15 500 Td (A sample filing with one page of text. Earnings in Q3 reached CNY 100 million with a gross margin of 10 percent.) Tj ET'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 600] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
  ]
  let text='%PDF-1.4\n',index='xref\n0 6\n0000000000 65535 f \n'
  for (const [i,obj] of objects.entries()){
    index+=String(text.length).padStart(10,'0')+' 00000 n \n'
    text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  }
  return text+index+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+text.length+'\n%%EOF'
}

test('实际解析线程读取独立生成的 PDF 文本层',async t=>{
  try {import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')}
  catch {return t.skip('安装依赖后运行 PDF.js 集成测试')}
  t.mock.method(globalThis,'fetch',async()=>new Response(samplePDF()))
  const result=await extractFiling(item,AbortSignal.timeout(6000))
  assert.equal(result.body?.kind,'pdf')
  assert.match(result.body!.text,/Earnings in Q3 reached CNY 100 million/)
})
