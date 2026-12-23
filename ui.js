/* ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
 */
'use strict'
const icons={"Search":"<path d=\"m21 21-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/>","History":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/><path d=\"M12 7v5l4 2\"/>","Settings2":"<path d=\"M14 17H5\"/><path d=\"M19 7h-9\"/><circle cx=\"17\" cy=\"17\" r=\"3\"/><circle cx=\"7\" cy=\"7\" r=\"3\"/>","Sunrise":"<path d=\"M12 2v8\"/><path d=\"m4.93 10.93 1.41 1.41\"/><path d=\"M2 18h2\"/><path d=\"M20 18h2\"/><path d=\"m19.07 10.93-1.41 1.41\"/><path d=\"M22 22H2\"/><path d=\"m8 6 4-4 4 4\"/><path d=\"M16 18a4 4 0 0 0-8 0\"/>","Plus":"<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>","ScanSearch":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"m16 16-1.9-1.9\"/>","Landmark":"<path d=\"M10 18v-7\"/><path d=\"M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z\"/><path d=\"M14 18v-7\"/><path d=\"M18 18v-7\"/><path d=\"M3 22h18\"/><path d=\"M6 18v-7\"/>","Building2":"<path d=\"M10 12h4\"/><path d=\"M10 8h4\"/><path d=\"M14 21v-3a2 2 0 0 0-4 0v3\"/><path d=\"M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2\"/><path d=\"M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16\"/>","ShieldCheck":"<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"m9 12 2 2 4-4\"/>","ScanLine":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M7 12h10\"/>","FileText":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>","Globe2":"<path d=\"M21.54 15H17a2 2 0 0 0-2 2v4.54\"/><path d=\"M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17\"/><path d=\"M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>","RefreshCw":"<path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path d=\"M8 16H3v5\"/>","Link2":"<path d=\"M9 17H7A5 5 0 0 1 7 7h2\"/><path d=\"M15 7h2a5 5 0 1 1 0 10h-2\"/><line x1=\"8\" x2=\"16\" y1=\"12\" y2=\"12\"/>","ChevronRight":"<path d=\"m9 18 6-6-6-6\"/>","Bookmark":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/>","BookmarkCheck":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/><path d=\"m9 10 2 2 4-4\"/>","Coffee":"<path d=\"M10 2v2\"/><path d=\"M14 2v2\"/><path d=\"M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1\"/><path d=\"M6 2v2\"/>","Radar":"<path d=\"M19.07 4.93A10 10 0 0 0 6.99 3.34\"/><path d=\"M4 6h.01\"/><path d=\"M2.29 9.62A10 10 0 1 0 21.31 8.35\"/><path d=\"M16.24 7.76A6 6 0 1 0 8.23 16.67\"/><path d=\"M12 18h.01\"/><path d=\"M17.99 11.66A6 6 0 0 1 15.77 16.67\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"m13.41 10.59 5.66-5.66\"/>","X":"<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>","ExternalLink":"<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>","SlidersHorizontal":"<path d=\"M10 5H3\"/><path d=\"M12 19H3\"/><path d=\"M14 3v4\"/><path d=\"M16 17v4\"/><path d=\"M21 12h-9\"/><path d=\"M21 19h-5\"/><path d=\"M21 5h-7\"/><path d=\"M8 10v4\"/><path d=\"M8 12H3\"/>","CircleHelp":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"/><path d=\"M12 17h.01\"/>","Play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","Pause":"<rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/>","ChartNoAxesCombined":"<path d=\"M12 16v5\"/><path d=\"M16 14v7\"/><path d=\"M20 10v11\"/><path d=\"m22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15\"/><path d=\"M4 18v3\"/><path d=\"M8 14v7\"/>","Download":"<path d=\"M12 15V3\"/><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10 5 5 5-5\"/>","Check":"<path d=\"M20 6 9 17l-5-5\"/>","ChevronDown":"<path d=\"m6 9 6 6 6-6\"/>","Inbox":"<polyline points=\"22 12 16 12 14 15 10 15 8 12 2 12\"/><path d=\"M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/>","Files":"<path d=\"M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8\"/><path d=\"M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z\"/><path d=\"M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1\"/>","Layers3":"<path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"/><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"/><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"/>","ListFilter":"<path d=\"M2 5h20\"/><path d=\"M6 12h12\"/><path d=\"M9 19h6\"/>","Clock":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6l4 2\"/>","Users":"<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><path d=\"M16 3.128a4 4 0 0 1 0 7.744\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/>","CircleCheck":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m9 12 2 2 4-4\"/>","CircleAlert":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"12\" x2=\"12\" y1=\"8\" y2=\"12\"/><line x1=\"12\" x2=\"12.01\" y1=\"16\" y2=\"16\"/>","Trash2":"<path d=\"M10 11v6\"/><path d=\"M14 11v6\"/><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\"/><path d=\"M3 6h18\"/><path d=\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"/>","Database":"<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5V19A9 3 0 0 0 21 19V5\"/><path d=\"M3 12A9 3 0 0 0 21 12\"/>","Activity":"<path d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"/>","FileSearch":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><circle cx=\"11.5\" cy=\"14.5\" r=\"2.5\"/><path d=\"M13.3 16.3 15 18\"/>","Eye":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","PanelRightOpen":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/><path d=\"m10 15-3-3 3-3\"/>","Dot":"<circle cx=\"12.1\" cy=\"12.1\" r=\"1\"/>","ScanText":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M7 8h8\"/><path d=\"M7 12h10\"/><path d=\"M7 16h6\"/>","ArrowRight":"<path d=\"M5 12h14\"/><path d=\"m12 5 7 7-7 7\"/>"}

const $=s=>document.querySelector(s), dialog=$('dialog')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const ic=n=>`<svg class="svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[n]||''}</svg>`
const act=(cmd,body,cls='link',disable=false)=>`<button class="${cls}" data-do="${esc(cmd)}" ${disable?'disabled':''}>${body}</button>`
const pill=(s,cls='')=>`<span class="mini ${cls}">${esc(s)}</span>`
const line=(a,b)=>`<div class="line">${a}<small class="push">${b}</small></div>`
const head=(i,t,a='')=>`<div class="sheet"><h2>${ic(i)}${t}</h2>${a}</div>`
const panel=t=>`<section class="paper">${t}</section>`
const ts=d=>d?esc(d.replace('T',' ').slice(0,19)):'日期未标明'
const numeral=x=>Number(x).toLocaleString('zh-CN')
const mark=(x,d='')=>pill(x,d||({'公告':'','政策':'purple','快讯':'orange','补充':'green'}[x]||''))
const link=(url,t,sub='')=>/^https:\/\//i.test(url)?`<a class="source" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span>${esc(t)}<small>${esc(sub)}</small></span>${ic('ExternalLink')}</a>`:''
let state={holds:[],catalog:{},history:[]},r=null,page='home',scope='events',q='',timeout,busy=false,tick
const running=()=>state.history.some(x=>x.status==='running')
const stages=['建档','采集','筛选','规划','补证','成稿']
function toast(s){$('.toast').textContent=s;clearTimeout(timeout);timeout=setTimeout(()=>$('.toast').textContent='',3400)}
async function api(path,method='GET',body){
 const resp=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json','X-WangChao':'1'},body:body?JSON.stringify(body):undefined})
 if(!resp.ok){let error=await resp.json().catch(()=>({}));throw Error(typeof error.detail==='string'?error.detail:'请求未完成，请检查本地服务')}
 return resp.json()
}
async function refresh(id,initial=false){
 const s=await api('state')
 let active=s.history.find(x=>x.status==='running')
 if(initial)id=active?.id||s.history.find(h=>s.holds.includes(h.code))?.id
 state=s
 r=id?await api('runs/'+id):null
 draw()
 clearTimeout(tick)
 if(active)tick=setTimeout(()=>refresh(r?.id).catch(recover),1300)
}
function recover(err){toast(err.message);clearTimeout(tick);tick=setTimeout(()=>refresh(r?.id,!r).catch(recover),3500)}
async function start(code,add,rebuild=false){
 if(busy||running())return toast('请等待当前任务完成')
 busy=true
 try{
  const result=await api(add?'holdings':'search','POST',{code,rebuild})
  dialog.close();page=rebuild?'profile':'home';scope='events';q=''
  await refresh(result.id);window.scrollTo(0,0)
 }finally{busy=false}
}
function sheet(title,content,footer=''){
 $('#panel').innerHTML=`<div class="dtop sheet"><h2 id="paneltitle">${esc(title)}</h2><button aria-label="关闭" class="icon" data-do="close">${ic('X')}</button></div><div class="dbody">${content}</div>${footer?'<div class="foot flex">'+footer+'</div>':''}`
 if(!dialog.open)dialog.showModal()
 $('.dbody').scrollTop=0
}
function manage(){
 sheet('我的持仓',`<p>选一只股票，自动建档并查找公司公告、市场消息和相关政策。无需输入持仓金额或连接券商。</p>
 <input id="lookup" class="entry space" placeholder="输入公司名或证券代码" aria-label="搜索证券">
 <div id="choices"></div><p class="sideNote space">首版聚焦汽车行业。比亚迪会同时搜索 A 股和港股披露，按发行人合并相同事件。</p>
 <p class="sideNote space">每轮检索最多调用 2 次模型和 1 次网页搜索。首次建档或更新时另加最多 1 次模型和 1 次搜索，发送公开公司资料和查询词。删除持仓后保留历史报告。</p>`)
 const filter=()=>{
 let text=$('#lookup').value.trim().toLowerCase()
 $('#choices').innerHTML=Object.entries(state.catalog).sort(([a],[b])=>a.localeCompare(b)).filter(([k,v])=>v.join(' ').toLowerCase().includes(text)||('byd'.includes(text)&&v[0]==='比亚迪')).map(([k,[n,s]])=>{
 const on=state.holds.includes(k), run=state.history.find(x=>x.code===k)
 return `<div class="row"><span><strong>${esc(n)}</strong><small>${esc(s)}</small></span>${on?act('show:'+run?.id,'查看报告','plain')+act('remove:'+k,ic('Trash2')+'<span class="tiny">移除</span>','link',running()):act('create:'+k,ic('Plus')+'添加并搜索','btn secondary',running())}</div>`
 }).join('')||'<p class="space muted">暂未覆盖这个标的。可试试比亚迪或 002594。</p>'
 }
 $('#lookup').oninput=filter;filter()
}
function totals(){
 const calls=r?.calls||[]
 return {cost:calls.reduce((s,c)=>s+c.cost,0),tokens:calls.reduce((s,c)=>s+c.input+c.output,0),model:calls.filter(c=>c.input).length}
}
function engine(){
 const u=totals()
 sheet('模型与用量',`<div class="inset">${state.configured?'已检测到服务端密钥':'尚未配置密钥'} · ${esc(state.model)}<p class="sideNote">配置状态不代表请求成功。每次调用的实际结果列在下方。</p></div>
 <h3>本次研究</h3>
 ${line('归纳模型',esc(r?.mode||'尚未运行'))}
 ${line('总用量',numeral(u.tokens)+' tokens')}
 ${line('估算费用','¥ '+u.cost.toFixed(5))}
 ${(r?.calls||[]).map(c=>`<div class="space"><b>${esc(c.label)}</b>　${pill(c.status,c.status==='成功'?'green':'orange')}<p class="sideNote">${c.ms} ms　·　${c.input?'输入 '+c.input+' / 输出 '+c.output:'返回 '+c.hits+' 条'}　·　¥ ${c.cost.toFixed(5)}</p></div>`).join('')}
 <p class="sideNote space">按每百万 tokens 输入未命中 2 元、缓存命中 0.04 元、输出 8 元估算，网页搜索每次成功返回结果计 0.005 元，实际以账单为准。</p>
 ${link('https://api-docs.deepseek.com/zh-cn/quick_start/pricing/','查看 DeepSeek 计费说明')}
 <h3>本地配置</h3><p>在工作台目录的 .env 文件中配置 DEEPSEEK_API_KEY，重新检索时自动读取。密钥只在服务端使用。</p>`)
}
function header(){
 $('#nav').innerHTML=[['home','情报工作台'],['profile','企业档案'],['feed','消息筛选'],['history','运行记录']].map(([k,t])=>act(k,t,page===k?'current':'')).join('')
 $('#model').innerHTML=`<i class="signal ${state.configured?'':'warn'}"></i>${state.configured?'DeepSeek':'本地模式'} ${ic('Settings2')}`
 $('#add').innerHTML=ic('Plus')+'添加持仓'
 if(!r){
  $('#intro').innerHTML=`<div class="date flex">${ic('Sunrise')}望潮 · Search Agent</div><h1>从一只股票开始</h1><p>自动建立企业档案、过滤重复消息，回到原文核对。</p>`
  $('#numbers').innerHTML='';return
 }
 let ok=r.status==='done',live=r.status==='running',has=state.holds.includes(r.code)
 $('#intro').innerHTML=`<div class="date flex">${ic('Sunrise')}${ts(r.started)} <span class="dot"></span> ${live?'正在'+esc(r.phase):ok?'研究完成':'研究未完成'} · ${r.seconds} 秒</div>
 <div class="titleLine"><h1>${esc(r.name)}</h1><span>${esc(r.symbol)}</span>${act('add',(has?'我的持仓':'历史记录')+ic('ChevronDown'),'link accentText')}</div>
 <div class="flex actions">${act(has?'refresh':'add',ic(live?'RefreshCw':has?'Search':'Plus')+(live?'检索中…':has?'重新检索':'重新添加'),'btn'+(live?' spin':''),running())}
 ${ok?`<a class="btn secondary" href="/api/runs/${r.id}/report" download>${ic('Download')}导出报告</a>`:act('steps','查看过程','btn secondary')}</div>`
 $('#numbers').innerHTML='<div class="numrow">'+[['raw','Inbox','采集消息',r.raw.length],['skipped','ListFilter','已筛除',r.skipped.length],['merged','Layers3','合并重复',r.duplicates],['events','Files','保留事件',r.events.length]].map(([k,i,t,n],idx)=>act('filter:'+k,`<span class="plate x${idx}">${ic(i)}</span><div><span class="statlabel">${t}</span><span class="statno">${live&&r.phase==='采集'&&idx?'—':n}<small>条</small></span></div><span class="push">${ic('ChevronRight')}</span>`,'')).join('')+'</div>'
}
function steps(){
 const done=r.status==='done',n=stages.indexOf(r.phase)
 return '<div class="steps">'+['企业建档','多源采集','筛选与去重','确定检索问题','补充原文证据','生成情报报告'].map((t,i)=>{
 const ok=done||i<n,active=!done&&i===n
 const sub=[r.profileMode||"无档案",r.feeds.length+' 个入口',r.events.length+' 个事件',r.focus?'聚焦 '+r.focus:'按规则选取',r.evidence.length+' 份正文',r.notes.length?'模型归纳':'原文摘录'][i]
 return `<div class="step ${ok?'done':active?'doing':''}"><span class="stepmark">${ok?ic('Check'):active?ic('RefreshCw'):i+1}</span>${t}<small>${ok?esc(sub):active?'进行中':'—'}</small></div>`
 }).join('')+'</div>'
}
function feedinfo(){
 return r.feeds.map(s=>line(`<span class="signal ${s.status==='正常'?'':'warn'}"></span>${esc(s.name)}`,s.status==='正常'?s.count+' 条 · '+(s.ms/1000).toFixed(1)+'s':esc(s.status))).join('')
}
function rail(){
 if(!r)return panel(head('ScanSearch','检索范围')+'<p class="sideNote space">巨潮资讯与东方财富的公司披露、新浪与东财快讯、国务院政策文件库。需要时由 DeepSeek 补充检索。</p>')
 const u=totals()
 return panel(head('Activity','研究进度',act('steps','日志 '+ic('ChevronRight'),'link accentText'))+steps()+line('本次耗时',r.seconds+' 秒'))+
 panel(head('Globe2','消息源',act('sources','状态 '+ic('ChevronRight'),'link accentText'))+'<div class="space">'+(feedinfo()||'等待来源响应…')+'</div>')+
 panel(head('Database','模型用量',act('engine','明细 '+ic('ChevronRight'),'link accentText'))+line('调用',u.model+' 次模型 · '+r.calls.filter(c=>['检索补证','建档检索'].includes(c.label)).length+' 次搜索')+line('合计',numeral(u.tokens)+' tokens · 约 ¥'+u.cost.toFixed(4)))
}
function evidence(i){
 const e=r.evidence.find(x=>x.id===i),g=r.events.find(x=>x.id===i)
 if(!e)return
 let d=e.data
 sheet(i+' · 原文证据',`<div class="flex">${mark(e.kind)}<small>${esc(e.origin)} · ${ts(e.date)}</small></div><h3>${esc(e.title)}</h3>
 <div class="inset"><div class="smallheading">${esc(e.location)} · 原文摘录</div>${esc(e.quote)}</div>
 ${d?`<h3>数字核对</h3>${line('本月销量',numeral(d.current)+' 辆')}${line('去年同期销量',numeral(d.prior)+' 辆')}${line('本月同比（程序计算）',d.yoy.toFixed(2)+'%')}${line('累计同比（公告披露）',d.cumulative.toFixed(2)+'%')}<p class="sideNote">（本月销量 ÷ 去年同期销量 − 1）× 100%。另用累计销量与去年累计复核公告的累计同比。</p>`:''}
 ${link(e.url,'打开原始材料',e.location)}
 ${g&&g.members.length>1?'<h3>同一事件的其他来源</h3>'+g.members.filter(x=>x.url!==e.url).map(x=>link(x.url,x.title,x.source+' · '+x.market+' · '+ts(x.date))).join(''):''}
 `)
}

function profileView(){
 const p=r?.profile
 if(!p){
  const live=r?.status==='running'
  return panel(`<div class="empty"><div class="plate">${ic('Building2')}</div><h2>${live?'正在自动建档':r?'这次检索没有企业档案':'添加持仓，自动建立企业档案'}</h2><p>${live?esc(r.steps.at(-1)?.text):'自动核对公司与行业，查阅披露原文，找出值得跟踪的业务、品牌和合作。'}</p>${live?act('steps','查看进度','plain'):r&&state.holds.includes(r.code)?act('rebuild','建档并检索','btn',running()):act('add','添加持仓','btn',running())}</div>`)
 }
 const id=p.identity,group=p.group
 const categories=[['业务','主营与产品'],['品牌','旗下品牌'],['市场','业务地区'],['指标','经营指标'],['合作','合作披露']]
 const sections=categories.map(([kind,title])=>{
   const tags=p.facts.map((f,i)=>f.kind!==kind?'':act('fact:'+i,esc(f.term)+ic('Link2'),'fact')).join('')
   return `<div class="factrow"><span>${title}</span><div class="taglist">${tags||'<small>暂无可核对的摘录</small>'}</div></div>`
 }).join('')
 const company=panel(head('Building2',esc(id.legal||p.name),pill(p.researched?'DeepSeek 整理':'基础资料',p.researched?'green':''))+
 `<div class="companymeta">${[id.english,id.exchange,id.sector].filter(Boolean).map(esc).join('　·　')}</div>
 <div class="taglist">${p.listings.map(s=>pill(s,s===r.symbol?'':'purple')).join('')}</div>
 <div class="space">${sections}</div>
 <p class="sideNote space">点击词条查看原句。合作按披露时点记录，履约情况与当前关系仍需核实。</p>`)
 const peers=group.peers||[]
 return company+panel(head('Users','可比公司',group.name?pill('A 股 · '+group.name):'')+
 `<p class="sideNote space">${peers.length?'按东方财富行业分类选取，排除自身与 B 股。同行消息只作比较，不能证明存在业务往来。':'暂未取得可核对的板块成分。'}</p>
 <div class="taglist space">${peers.map(x=>`<span class="peer">${esc(x.name)} <small>${esc(x.code)}</small></span>`).join('')}</div>
 ${group.url?link(group.url,'核对同行数据 · '+group.board,group.method+' · 最多保留 12 家'):''}`)
}
function profileRail(){
 const p=r.profile,feed=r.feeds.find(f=>f.name.startsWith('档案政策'))
 const count=r.profileHits?.length||0
 return panel(head('Radar','档案如何参与检索')+
 line('公告范围',esc(p.listings.join(' / ')))+line('市场参照',r.symbol.endsWith('HK')?'恒生指数':'沪深 300')+
 line('扩展政策词',esc(p.policy||'暂无'))+
 `<p class="sideNote space">市场参照按上市地选取。品牌与同行用于快讯筛选，业务、地区与合作供 Agent 选择补查方向。</p>
 ${feed?`<p class="sideNote space">政策库按「${esc(p.policy)}」返回 ${feed.count} 条 · ${esc(feed.status)}</p>`:''}
 ${act('filter:hits','查看档案命中 · '+count+' 条 '+ic('ArrowRight'),'link accentText space',!count)}`)+
 panel(head('Files','资料与更新',pill(r.profileMode,r.profileMode==='沿用旧档'?'orange':''))+
 `<p class="sideNote space">${ts(p.built)} · 本轮快照</p>
 ${p.identity.url?link(p.identity.url,'东方财富 · 公司概况'):''}
 ${p.report.url?link(p.report.url,p.report.title,'巨潮资讯 · '+p.report.date):''}
 ${[...new Set(Object.values(p.refs).filter(x=>!x.page).map(x=>x.url))].map(url=>link(url,'企业官网 · 业务资料')).join('')}
 ${p.gaps.map(g=>`<p class="sideNote space">${esc(g)}</p>`).join('')}
 <p class="sideNote space">同一发行人共用资料，通常 7 天后随下次检索更新。手动更新会重新建档并生成新报告。</p>
 ${state.holds.includes(r.code)?act('rebuild',ic('RefreshCw')+'更新档案并检索','btn secondary space',running()):''}`)
}
function showFact(i){
 const p=r.profile,f=p.facts[i],ref=p.refs[f.ref]
 sheet(f.kind+' · '+f.term,`<div class="flex">${pill(f.ref)} ${esc(f.method||'DeepSeek 整理')} · ${esc(ref.source)} ${ref.page?'· 第 '+ref.page+' 页':''}</div>
 <h3>原文摘录</h3><p class="inset detail">${esc(ref.quote).split(esc(f.term)).join('<mark>'+esc(f.term)+'</mark>')}</p>
 <p class="sideNote space">${ref.page?'PDF 摘录已合并换行与空格，页码按文件顺序。':'官网摘录以建档时间为准。'}${f.kind==='合作'?'签约不等于完成交付。':''}</p>
 ${link(ref.url,ref.page?p.report.title:'企业官网',ref.page?p.report.date+' · 打开第 '+ref.page+' 页':'打开来源页面')}`)
}

function brief(){
 if(!r)return panel(`<div class="empty"><div class="plate">${ic('FileSearch')}</div><h2>添加持仓，开始第一次检索</h2><p>支持比亚迪、上汽集团、蔚来和理想汽车。点击添加后自动完成搜索，无需输入问题。</p>${act('add',ic('Plus')+'添加第一只股票','btn')}</div>`)
 const live=r.status==='running'
 let body=head('FileText',live?'正在研究':'持仓情报',pill(r.mode,r.notes.length?'green':''))
 if(live)body+=`<div class="meter"><i style="width:${Math.max(8,(stages.indexOf(r.phase)+1)*16)}%"></i></div><p class="muted">${esc(r.steps.at(-1)?.text||'正在准备查询…')}</p>`
 if(r.evidence.length===0&&!live)body+='<p class="space">本次未取得可引用正文，无法判断是否发生变化。请检查来源状态后重试。</p>'
 for(let [index,story] of r.stories.entries()){
   const e=r.evidence.find(x=>x.id===story.ids[0]),n=r.notes.find(x=>x.id===e.id),d=e.data
   const bodytext=d?`<div class="counts inset"><div><small>当月销量 · 辆</small><b>${numeral(d.current)}</b></div><div><small>当月同比 · 计算</small><b>${d.yoy>0?'+':''}${d.yoy.toFixed(2)}%</b></div><div><small>累计同比 · 披露</small><b>${d.cumulative.toFixed(2)}%</b></div></div><p>去年同期销量为 ${numeral(d.prior)} 辆。月度与年内累计采用不同的比较区间。</p>`:`<p>${esc(story.summary)}</p>`
   body+=`<div class="story ${!index?'headStory':''}"><div class="sheet"><div class="flex">${mark(e.kind)}<small>${esc(e.origin)} · ${ts(e.date).slice(0,10)}</small></div><div class="flex">${story.ids.map(id=>act('evidence:'+id,ic('Link2')+' '+id+' 证据','link accentText')).join('')}</div></div><h3>${esc(story.title)}</h3>${bodytext}
   ${n?`<div class="inset">${ic('ScanSearch')}<span><b class="smallheading">DeepSeek · 待追踪　</b>${esc(n.watch)}</span></div>`:''}</div>`
 }
 if(r.evidence.some(v=>v.kind==='政策'))body+='<p class="sideNote space">政策条款仅提供行业背景，具体业务是否适用仍需核实。</p>'
 if(r.warnings.length)body+=act('steps',ic('CircleAlert')+' '+r.warnings.length+' 条运行提示，查看详情','link warntext space')
 body+='<div class="sheet reportfoot"><span class="muted">'+r.evidence.length+' 份原文 · '+(r.baseline?'比上轮新增 '+r.new+' 个候选':'首次建立基线')+'</span>'+act('feed','查看筛选明细 '+ic('ArrowRight'),'link accentText')+'</div>'
 const gap=panel(head('ScanSearch','补证前的检索问题',act('steps','研究过程 '+ic('ChevronRight'),'link accentText'))+'<p class="sideNote space">以下是阅读原文前提出的核查方向，核对结果以报告引用为准。</p><p class="detail space">'+esc(r.gap)+'</p>'+(r.query?'<p class="muted detail space">检索词　'+esc(r.query)+'</p>':'')+(r.links.length?'<details><summary>查看 '+r.links.length+' 条初筛链接（日期来自索引）</summary>'+r.links.map(x=>link(x.url,x.title,'检索线索 · '+ts(x.date))).join('')+'</details>':''))
 const profileLink=r.profile?act('profile',ic('Building2')+'企业档案 · '+esc(r.profileMode)+'<span class="muted">'+r.profile.facts.length+' 个词条　'+(r.profileHits?.length||0)+' 条命中</span><span class="push">查看档案</span>'+ic('ChevronRight'),'profilejump'):''
 return panel(profileLink+body)+(r.focus||r.query?gap:'')
}

function logPanel(){
 sheet('本次研究过程',`<p class="sideNote">${ts(r.started)}　·　${esc(r.symbol)}　·　${r.seconds} 秒</p>
 ${r.warnings.map(x=>'<p class="warntext space">'+esc(x)+'</p>').join('')}
 <h3>补证前的检索问题</h3><p class="inset">${esc(r.gap)}</p>
 <h3>运行日志</h3>${r.steps.map(s=>`<div class="line"><small>${esc(s.time)}</small>${pill(s.stage)}<span class="detail">${esc(s.text)}</span></div>`).join('')}
 <h3>补证线索</h3>${r.links.map(x=>link(x.url,x.title,x.date)).join('')||'暂无额外线索'}`,act('engine','模型用量','btn secondary')+act('close','关闭','btn'))
}
function data(){
 if(!r)return []
 if(scope==='hits')return r.events.filter(x=>r.profileHits?.includes(x.id))
 return scope==='merged'?r.events.filter(x=>x.members.length>1):r[scope]
}
function rows(){
 let rows=data()
 return rows.map((x,i)=>({x,i})).filter(({x})=>[x.title,x.snippet,x.source,x.market,x.kind,x.id,x.reason].join(' ').toLowerCase().includes(q.toLowerCase().trim())).map(({x,i})=>act('row:'+i,`<span><small>${x.id?esc(x.id)+' · ':''}${esc(x.source)}　${ts(x.date)}${scope==='hits'?'　'+esc(x.reason):''}${x.members?.length>1?'　合并 '+(x.members.length-1)+' 条':''}</small><strong>${esc(x.title)}</strong></span>${mark(x.kind)}${ic('ChevronRight')}`,'row')).join('')||'<p class="muted space">没有匹配的记录。</p>'
}
function feed(){
 if(!r)return brief()
 return panel(head('ListFilter','消息筛选')+`<div class="filter space">${[['events','候选事件'],['hits','档案命中'],['merged','已归并组'],['skipped','已筛除'],['raw','全部采集']].map(([k,t])=>act('filter:'+k,t,scope===k?'active':'')).join('')}</div>
 <input class="entry space" id="filter" placeholder="搜索本轮标题、代码、来源或编号" aria-label="筛选消息" value="${esc(q)}">
 <p class="sideNote space">本轮 ${r.raw.length} 条 − 筛除 ${r.skipped.length} 条 − 合并 ${r.duplicates} 条 = ${r.events.length} 个候选。仅补读原文的事件进入报告。</p>
 <div class="space" id="rows">${rows()}</div>`)
}
function rowInfo(i){
 const x=data()[Number(i)];if(!x)return
 sheet(x.id?x.id+' · 候选事件':'采集信息',`<div class="flex">${mark(x.kind)}<small>${esc(x.source)} · ${ts(x.date)}</small></div><h3>${esc(x.title)}</h3>
 <p>${esc(x.snippet)}</p><div class="inset space">${esc(x.reason||'采集原始条目')}<p class="sideNote">本机获取于 ${ts(x.seen)}</p></div>
 ${x.members?.length>1?'<h3>归并依据</h3>':'<h3>来源</h3>'}
 ${(x.members||[x]).map(m=>link(m.url,m.source+' '+m.market+' · '+m.title,ts(m.date)+(m.merged?' · '+m.merged:''))).join('')}`,r.evidence.some(e=>e.id===x.id)?act('evidence:'+x.id,'查看报告引用','btn'):'')
}
function historyView(){
 return panel(head('History','运行记录',pill(state.history.length+' 次'))+'<p class="sideNote space">按开始时间倒序保存最近 100 次任务的入口。打开历史结果不会再次调用模型。</p>'+state.history.map(h=>act('show:'+h.id,`<span><strong>${esc(h.name)} · ${esc(h.symbol)}</strong><small>${ts(h.started)}　·　${esc(h.mode)}　·　${h.seconds} 秒</small></span>${pill(h.count+' 份正文')}${esc(h.phase)} ${ic('ChevronRight')}`,'row')).join(''))
}
function draw(){
 const focus=document.activeElement?.id==='filter', pos=focus?$('#filter').selectionStart:0
 header()
 $('#board').innerHTML=page==='profile'?profileView():page==='history'?historyView():page==='feed'?feed():brief()
 $('#rail').innerHTML=page==='profile'&&r?.profile?profileRail():rail()
 if($('#filter')){
  $('#filter').oninput=e=>{q=e.target.value;$('#rows').innerHTML=rows()}
  if(focus){$('#filter').focus({preventScroll:true});$('#filter').setSelectionRange(pos,pos)}
 }
 if(dialog.open&&$('#paneltitle')?.textContent==='本次研究过程'){
   const y=$('.dbody').scrollTop;logPanel();$('.dbody').scrollTop=y
 }
}
async function handle(command){
 const [op,v]=command.split(':')
 if(['home','profile','feed','history','filter'].includes(op)){
  page=op==='filter'?'feed':op;scope=v||'events';q='';draw();window.scrollTo(0,0);return
 }
 if(op==='add'){state=await api('state');return manage()}
 if(op==='remove'){
   if(!confirm('移除该持仓？已有报告仍会保留在运行记录。'))return
   await api('holdings/'+v,'DELETE');dialog.close();page='home';return refresh(null,true)
 }
 if(op==='create')return start(v,true)
 if(op==='rebuild')return start(r.code,false,true)
 if(op==='fact')return showFact(v)
 if(op==='refresh')return start(r.code,false)
 if(op==='close')return dialog.close()
 if(op==='show'){dialog.close();page='home';await refresh(v);window.scrollTo(0,0);return}
 if(op==='engine'){state=await api('state');return engine()}
 if(op==='evidence')return evidence(v)
 if(op==='steps')return logPanel()
 if(op==='sources')return sheet('消息源状态',`<p class="sideNote">时间均为北京时间。耗时包含下载和字段提取，最新条目的日期不代表消息延迟。空结果和失败单独标记。</p>
 ${r.feeds.map(s=>`<h3>${esc(s.name)}</h3>${line(esc(s.status),s.ms+' ms · '+s.count+' 条')}${line('最新条目',ts(s.latest))}${line('本机获取',ts(s.time))}`).join('')}<p class="sideNote space">公司披露取最近 60 天内每个入口的前 30 条，快讯各取最近 50 条，政策库按汽车以旧换新及可用的档案主题查部门文件。仅在添加持仓或重新检索时抓取。</p>`)
 if(op==='row')return rowInfo(v)
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b)handle(b.dataset.do).catch(ex=>{dialog.close();toast(ex.message)})})
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()})
refresh(null,true).catch(recover)
