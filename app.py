"""Single-user, single-process local server. Run via python app.py."""
import json
import sqlite3
import threading
import uuid
from contextlib import asynccontextmanager,contextmanager
from pathlib import Path
from time import perf_counter

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

import agent
import sources as src

ROOT=Path(__file__).resolve().parent
DB=ROOT/"private"/"search.sqlite3"
PORT=8077
gate=threading.Lock()
@contextmanager
def db():
    conn=sqlite3.connect(DB,timeout=10)
    try:
        with conn:yield conn
    finally:conn.close()

def initialize():
    DB.parent.mkdir(exist_ok=True)
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS holding (code TEXT PRIMARY KEY, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS run (id TEXT PRIMARY KEY, code TEXT, status TEXT, data TEXT);
        """)
        for rid,body in c.execute("SELECT id,data FROM run WHERE status='running'").fetchall():
            a=json.loads(body)
            a.update(status="failed",phase="中断")
            a["warnings"].append("上一次运行在服务停止时中断，请重新搜索")
            put(c,a)

def put(c,run):
    c.execute("INSERT INTO run VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data",
              (run["id"],run["code"],run["status"],json.dumps(run,ensure_ascii=False)))

def work(run,prior):
    start=perf_counter()
    def publish():
        run["seconds"]=round(perf_counter()-start,1)
        with db() as c:put(c,run)
    try:
        agent.run_search(run,publish,prior)
        run['phase']='完成' if run['evidence'] else '资料不足'
        run['status']='done' if run['evidence'] else 'failed'
    except Exception as e:
        run["status"]="failed";run["phase"]="中断"
        run["warnings"].append(f"任务未完成 · {agent.issue(e)}")
    run["finished"]=src.stamp()
    agent.log(run,run["phase"],f"取得 {len(run['evidence'])} 份正文，保留 {len(run['warnings'])} 条提示")
    publish()

def begin(code,add):
    if code not in src.PROFILES:raise HTTPException(400,"请选择可用证券")
    with gate:
        with db() as c:
            holder=c.execute("SELECT code FROM holding WHERE code=?",(code,)).fetchone()
            if not holder and not add:raise HTTPException(404,"请先添加持仓")
            if add and holder:raise HTTPException(409,"该证券已在列表中")
            if c.execute("SELECT 1 FROM run WHERE status='running'").fetchone():
                raise HTTPException(409,"当前已有任务运行，请稍后再试")
            if add:c.execute("INSERT INTO holding VALUES(?,?)",(code,src.stamp()))
            row=c.execute("SELECT data FROM run WHERE code=? AND status='done' ORDER BY rowid DESC LIMIT 1",(code,)).fetchone()
            prior=json.loads(row[0]) if row else None
            name,symbol,*_=src.PROFILES[code]
            run=dict(id=uuid.uuid4().hex,code=code,name=name,symbol=symbol,started=src.stamp(),
                     phase="准备",status="running",mode="等待成稿",feeds=[],steps=[],calls=[],warnings=[],
                     raw=[],events=[],skipped=[],duplicates=0,picks=[],links=[],notes=[],evidence=[],
                     gap="后续关注新一期销量、企业正式说明与政策适用条件。",seconds=0)
            put(c,run)
        threading.Thread(target=work,args=(run,prior),daemon=True).start()
    return {"id":run["id"]}

@asynccontextmanager
async def life(app):
    initialize()
    yield
app=FastAPI(lifespan=life,docs_url=None,redoc_url=None,openapi_url=None)
@app.middleware("http")
async def local(request:Request,call_next):
    host=request.headers.get("host","")
    if host not in {f"127.0.0.1:{PORT}",f"localhost:{PORT}"}:
        return PlainTextResponse("Local only",status_code=403)
    if request.method!="GET":
        origin=request.headers.get("origin")
        if (origin and origin!="http://"+host) or request.headers.get("x-wangchao")!="1":
            return PlainTextResponse("Local only",status_code=403)
    r=await call_next(request)
    r.headers.update({"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff",
        "Content-Security-Policy":"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"})
    return r

@app.get("/")
def index():return FileResponse(ROOT/'index.html')
@app.get("/ui.js")
def js():return FileResponse(ROOT/'ui.js',media_type='application/javascript')
@app.get("/style.css")
def css():return FileResponse(ROOT/'style.css',media_type='text/css')
@app.get("/api/state")
def state():
    with db() as c:
        holds=[r[0]for r in c.execute('SELECT code FROM holding ORDER BY rowid DESC')]
        history=[]
        for (body,) in c.execute("SELECT data FROM run ORDER BY rowid DESC LIMIT 100"):
            a=json.loads(body)
            history.append({k:a.get(k)for k in ['id','code','name','symbol','started','phase','mode','status','seconds']}|{"count":len(a['evidence'])})
    return dict(catalog={k:v[:2] for k,v in src.PROFILES.items()},holds=holds,history=history,model=agent.MODEL,configured=bool(agent.credential()))

@app.get("/api/runs/{rid}")
def get_run(rid:str):
    with db()as c:r=c.execute("SELECT data FROM run WHERE id=?",(rid,)).fetchone()
    if not r:raise HTTPException(404,"记录不存在")
    data=json.loads(r[0])
    return {**data,"stories":agent.stories(data)}
@app.get("/api/runs/{rid}/report")
def report(rid:str):
    r=get_run(rid)
    if r['status']!='done':raise HTTPException(409,'尚未完成')
    return PlainTextResponse(agent.render_report(r),media_type='text/markdown',
             headers={'Content-Disposition':f'attachment; filename="WangChao-{r["code"]}-{rid[:8]}.md"'})
class Holding(BaseModel):
    code:str=Field(min_length=5,max_length=6)
@app.post("/api/holdings")
def add(h:Holding):return begin(h.code,True)
@app.post("/api/search")
def search(h:Holding):return begin(h.code,False)
@app.delete("/api/holdings/{code}")
def drop(code:str):
    with gate,db() as c:
        if c.execute("SELECT id FROM run WHERE code=? AND status='running'",(code,)).fetchone():
            raise HTTPException(409,'请等待研究结束')
        c.execute('DELETE FROM holding WHERE code=?',(code,))
    return {"ok":True}
if __name__=='__main__':uvicorn.run(app,host="127.0.0.1",port=PORT,access_log=False)
