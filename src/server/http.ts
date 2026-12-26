import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import {extract} from './extract.ts'
import { markdown,manuscript } from './export.ts'
import { AppError, type Workspace } from './service.ts'

type DevServer = (req: IncomingMessage,res: ServerResponse,next: () => void) => void
const mimes: Record<string,string> = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml', '.ico':'image/x-icon',
  '.woff2':'font/woff2','.png':'image/png',
}
async function body(req: IncomingMessage): Promise<Record<string,unknown>> {
  let raw = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    raw += part
    if (raw.length > 4*1024*1024) throw new AppError(413,'请求过长')
  }
  if (!raw) return {}
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new AppError(415,'需要 JSON 请求')
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch { /* 统一告知格式错误 */ }
  throw new AppError(400, '无效的 JSON 请求')
}

export function handler(ws: Workspace, staticRoot: string, dev?: DevServer) {
  return async (req: IncomingMessage,res: ServerResponse) => {
    function send(status: number,data: unknown) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify(data))
    }

    try {
      const host = req.headers.host ?? ''
      if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) throw new AppError(403,'仅限本机访问')
      const method = req.method ?? 'GET'
      const path = new URL(req.url ?? '/', 'http://localhost').pathname
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('X-Frame-Options','DENY')
      res.setHeader('Referrer-Policy','no-referrer')
      if (path.startsWith('/api/')) {
        if (req.headers.origin && req.headers.origin !== 'http://'+host) throw new AppError(403,'不允许跨站访问')
        if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError(403,'不允许跨站访问')
        if (path === '/api/progress' && method==='GET') return send(200,ws.progressState())
        if (path === '/api/state' && method === 'GET') return send(200,ws.state())
        if(path==='/api/extract'&&method==='POST')return send(200,await extract(await body(req)))
        if(path==='/api/topics'){
          if(method==='GET')return send(200,ws.studio.list())
          if(method==='POST')return send(202,ws.studio.send(await body(req)))
        }
        const topic=/^\/api\/topics\/([\da-f-]+)(?:\/(messages|stop|sources\/[^/]+))?$/.exec(path)
        if(topic){
          const [,id,action]=topic
          if(!action&&method==='GET')return send(200,ws.studio.get(id,Number(new URL(req.url!,'http://localhost').searchParams.get('since'))))
          if(action?.startsWith('sources/')&&method==='GET')return send(200,ws.studio.source(id,decodeURIComponent(action.slice(8))))
          if(action==='messages'&&method==='POST')return send(202,ws.studio.send(await body(req),id))
          if(action==='stop'&&method==='POST')return send(200,ws.studio.stop(id))
        }
        const question=/^\/api\/reports\/([\da-f-]+)\/ask$/.exec(path)
        if(question && method==='POST')return send(200,await ws.ask(question[1],await body(req)))
        const reportMatch = /^\/api\/reports\/([\da-f-]+)(\/export|\/original)?$/.exec(path)
        if (reportMatch && method === 'GET') {
          const r = ws.report(reportMatch[1])
          if (!reportMatch[2]) return send(200,r)
          if(reportMatch[2]==='/original'){
            if(r.author!=='model')throw new AppError(404,'该期没有模型原稿')
            res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
              'Content-Disposition':'attachment; filename="wangchao-original-'+r.date+'.txt"'})
            return res.end(manuscript(r))
          }
          res.writeHead(200, {
            'Content-Type':'text/markdown; charset=utf-8', 'Cache-Control':'no-store',
            'Content-Disposition': 'attachment; filename="wangchao-'+r.date+'.md"',
          })
          res.end(markdown(r))
          return
        }
        if (path === '/api/reports' && method === 'POST') {
          const input=await body(req)
          if(input.background===true){
            ws.startGeneration()
            return send(202,ws.state())
          }
          await ws.generate()
        } else if (path === '/api/holdings' && method === 'POST') {
          const input=await body(req)
          await ws.changeHolding(input.symbol,true,input.group,input.name)
        } else if (/^\/api\/holdings\/[^/]+$/.test(path) && method === 'DELETE') {
          await ws.changeHolding(decodeURIComponent(path.substring('/api/holdings/'.length)),false)
        } else if (path === '/api/schedule' && method === 'PUT') {
          const input = await body(req)
          ws.setSchedule(input.enabled,input.time)
        } else throw new AppError(404,'未找到该操作')
        return send(200,ws.state())
      }

      if (dev) {
        dev(req,res,() => send(404,{error:'页面不存在'}))
        return
      }
      if (method !== 'GET' && method !== 'HEAD') throw new AppError(405,'操作不支持')
      const file = resolve(staticRoot,path === '/' ? 'index.html' : '.' + decodeURIComponent(path))
      const contentType = mimes[extname(file)]
      if (!file.startsWith(resolve(staticRoot) + sep) || !contentType) throw new AppError(404,'页面不存在')
      const buf = await readFile(file).catch(() => { throw new AppError(404,'文件未找到') })
      res.writeHead(200,{
        'Content-Type':contentType,
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        'Cache-Control':path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      })
      res.end(method === 'HEAD' ? undefined : buf)
    } catch (e) {
      if (e instanceof AppError) return send(e.status,{error:e.message})
      if (e instanceof URIError) return send(400,{error:'无效的路径'})
      console.error('请求失败', e instanceof Error ? e.name : '服务错误')
      send(500,{error:'服务暂时不可用，已生成的日报仍可查阅。'})
    }
  }
}
