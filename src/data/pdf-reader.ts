// PDF.js 在独立线程中运行。仅处理调用者传入的字节，使用本机字库和 CMap。
import { parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

type Span = { x:number; y:number; width:number; text:string }

// 有些交易所表格先写一列再写下一列。按基线和横坐标复原各行，保留单元格间距。
function layout(items: Span[]) {
  const lines: Span[][] = []
  for (const t of items.sort((a,b) => b.y - a.y)) {
    const prev = lines.at(-1)
    if (prev && prev[0].y - t.y < 3) prev.push(t)
    else lines.push([t])
  }
  return lines.map(line => line.sort((a,b)=>a.x-b.x).map((t,i) => {
    const prev = line[i-1]
    const gap = prev && t.x-prev.x-prev.width > 4 ? ' ' : ''
    return gap + t.text
  }).join('').replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')
}

async function read(bytes: Uint8Array) {
  const task = getDocument({
    // PDF.js checks the final '/' even when loading CMaps from a Windows path.
    data:bytes, cMapUrl:fileURLToPath(import.meta.resolve('pdfjs-dist/cmaps/')).replaceAll('\\','/'),
    cMapPacked:true, disableFontFace:true, useSystemFonts:false, verbosity:0,
    enableXfa:false, disableAutoFetch:true, stopAtErrors:true,
  })
  const pages:string[] = []
  try {
    const doc = await task.promise
    let used = 0
    for (let i=1; i<=Math.min(doc.numPages,48) && used<80_000; i++) {
      const page = await doc.getPage(i)
      const spans:Span[] = []
      for (const part of (await page.getTextContent()).items) {
        if (!('str' in part) || !part.str.trim()) continue
        const text = part.str.replace(/[\u0000-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069]/g,'')
        spans.push({ x:part.transform[4], y:part.transform[5], width:part.width, text })
      }
      const content = layout(spans)
      pages.push(content)
      used += content.length
      page.cleanup()
    }
    return { pages,total:doc.numPages }
  } finally {
    await task.destroy()
  }
}

read(workerData).then(result=>parentPort!.postMessage(result),()=>parentPort!.postMessage(null))
