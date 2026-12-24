import test from 'node:test'
import assert from 'node:assert/strict'
import { extractFiling, filingMaterial } from '../src/data/pdf.ts'
import type { Material } from '../src/data/pdf.ts'

const item:Material={
  publishedAt:'2026-10-31T16:00:00.000Z',title:'产销快报',
  url:'https://static.cninfo.com.cn/finalpage/2026-11-01/123456.PDF',
  text:'示例车企披露《产销快报》。仅获取公告索引。',
}

test('通用摘录不依赖行业，保留页码、原文及篇幅限制',()=>{
  const material=filingMaterial({...item,title:'Quarterly results'},{pages:['Products '.repeat(200),'Operating income 123'],total:2})
  assert.ok(material.text.length<=1000)
  assert.match(material.body!.text,/【第2页】\nOperating income/)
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
