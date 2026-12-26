import { Worker } from 'node:worker_threads'
import type {Evidence} from '../contracts.ts'
export type Material=Pick<Evidence,'title'|'text'|'publishedAt'|'url'|'body'>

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

export function parse(bytes: Uint8Array,signal:AbortSignal) {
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
  return {...item, text:text.slice(0,1000),
    body:{kind:'pdf',originalLength:text.length,text:text.slice(0,80_000),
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
