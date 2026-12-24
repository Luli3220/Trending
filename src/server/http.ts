import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { markdown } from './export.ts'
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
    if (raw.length > 8192) throw new AppError(413,'请求过长')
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
        if (path === '/api/state' && method === 'GET') return send(200,ws.state())
        if(path==='/api/chats'&&method==='GET')return send(200,ws.chats())
        if(path==='/api/chats'&&method==='POST')return send(202,ws.sendChat(undefined,await body(req)))
        const chat=/^\/api\/chats\/([a-f\d-]+)(?:\/(messages|stop|evidence))?$/.exec(path)
        if(chat){
          const [,id,action]=chat
          if(method==='GET'&&!action){
            const {evidence,holdings,mode,...room}=ws.chat(id)
            return send(200,room)
          }
          if(method==='GET'&&action==='evidence')return send(200,ws.chat(id).evidence)
          if(method==='POST'&&action==='messages')return send(202,ws.sendChat(id,await body(req)))
          if(method==='POST'&&action==='stop'){ws.stopChat(id);return send(200,{ok:true})}
        }
        if (path === '/api/search' && method === 'POST') {
          const input=await body(req)
          return send(200,await ws.search(input.symbol,input.rebuild??false))
        }
        const runMatch=/^\/api\/runs\/([\da-f-]+)$/.exec(path)
        if (runMatch && method==='GET') return send(200,ws.searchRun(runMatch[1]))
        const question=/^\/api\/reports\/([\da-f-]+)\/ask$/.exec(path)
        if(question && method==='POST')return send(200,await ws.ask(question[1],await body(req)))
        const reportMatch = /^\/api\/reports\/([\da-f-]+)(\/export)?$/.exec(path)
        if (reportMatch && method === 'GET') {
          const r = ws.report(reportMatch[1])
          if (!reportMatch[2]) return send(200,r)
          res.writeHead(200, {
            'Content-Type':'text/markdown; charset=utf-8', 'Cache-Control':'no-store',
            'Content-Disposition': 'attachment; filename="wangchao-'+r.date+'.md"',
          })
          res.end(markdown(r))
          return
        }
        if (path === '/api/reports' && method === 'POST') {
          await body(req)
          await ws.generate()
        } else if (path === '/api/holdings' && method === 'POST') {
          await ws.changeHolding((await body(req)).symbol,true)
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
