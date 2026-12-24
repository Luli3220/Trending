import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { Workspace } from './service.ts'
import { handler } from './http.ts'

const root = fileURLToPath(new URL('../../',import.meta.url))
const dist = resolve(root,'dist')
const dev = process.argv.includes('--dev')
const mode = process.env.WC_DATA === 'live' ? 'live' : 'demo'
const port = Number(process.env.PORT || 8078)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT 端口无效')
if (!dev && !existsSync(resolve(dist,'index.html'))) throw Error('请先执行 npm ci 和 npm run build')
const dbFile = resolve(root,process.env.WC_DB || 'private/briefs.sqlite')
mkdirSync(dirname(dbFile), { recursive: true, mode:0o700 })
const db = new DatabaseSync(dbFile)
const ws = new Workspace(db, mode)
await ws.initialize()

let vite: import('vite').ViteDevServer | undefined
const server = createServer()
if (dev) {
  vite = await (await import('vite')).createServer({
    root, server:{ middlewareMode:true, hmr:{ server }, cors:false,
      fs:{deny:['.env','.env.*','**/*.sqlite*','**/private/**','*.{crt,pem}','**/.git/**']} },
  })
}
server.on('request', handler(ws,dist,vite?.middlewares))
const tick = () => void ws.tick().catch(() => console.warn('自动任务没有完成，请检查研究设置或手动生成。'))
const timer = setInterval(tick,60_000)
server.once('error', (e: NodeJS.ErrnoException) => {
  clearInterval(timer)
  console.error(e.code === 'EADDRINUSE' ? '端口已占用，请在 .env 中调整 PORT' : '本地服务启动失败')
  process.exit(1)
})
server.listen(port,'127.0.0.1',() => {
  const url = 'http://127.0.0.1:'+port
  console.log('望潮 · '+ (mode === 'demo' ? '演示数据' : '真实数据') + '  '+url)
  if (process.argv.includes('--open')) {
    const open = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
    execFile(open,[url],error => { if (error) console.log('请在浏览器中打开 '+url) })
  }
  tick()
})
function shutdown() {
  clearInterval(timer)
  server.close(() => { db.close(); void vite?.close() })
  setTimeout(() => process.exit(0), 1500).unref()
}
process.once('SIGINT',shutdown)
process.once('SIGTERM',shutdown)
