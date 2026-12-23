"""Public data adapters. Keep network access separate from generated text."""
import hashlib
import html
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from urllib.parse import urlparse

import fitz
import requests
from bs4 import BeautifulSoup

TZ = timezone(timedelta(hours=8))
PROFILES = {
    # code -> issuer, security, orgId, aliases matched within Chinese headlines
    "002594": ("比亚迪", "002594.SZ", "gshk0001211", ["比亚迪", "比亞迪", "BYD"]),
    "01211": ("比亚迪", "01211.HK", "gshk0001211", ["比亚迪", "比亞迪", "BYD"]),
    "600104": ("上汽集团", "600104.SH", "gssh0600104", ["上汽集团", "上汽通用", "上汽大众", "上汽乘用车"]),
    "09866": ("蔚来", "09866.HK", "9900054871", ["蔚来", "蔚來汽車", "乐道汽车", "NIO"]),
    "02015": ("理想汽车", "02015.HK", "9900053063", ["理想汽车", "理想汽車", "Li Auto"]),
}
HEADERS = {"User-Agent": "WangChao/1.0 (local university search workbench)"}
HOSTS = {"static.cninfo.com.cn", "www.gov.cn", "www.mofcom.gov.cn", "www.ndrc.gov.cn",
         "www.miit.gov.cn", "www.samr.gov.cn", "std.samr.gov.cn", "www.byd.com", "www.bydglobal.com",
         "www.saicmotor.com", "ir.nio.com", "ir.lixiang.com"}
def now():
    return datetime.now(TZ)
def stamp():
    return now().isoformat(timespec="seconds")
def tidy(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", str(s or "")))).strip()
def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()[:20]
def valid(url):
    try:
        p = urlparse(url)
        return p.scheme == "https" and p.hostname in HOSTS and not p.username and not p.password and p.port in (None,443)
    except (TypeError, ValueError):
        return False

def download(url, *, form=None, query=None, limit=5_000_000):
    with requests.request("POST" if form else "GET", url, headers=HEADERS, params=query,
                          data=form, timeout=(5, 10), stream=True, allow_redirects=False) as r:
        if r.status_code != 200:
            raise ValueError("HTTP "+str(r.status_code))
        buf = bytearray()
        for block in r.iter_content(65536):
            buf.extend(block)
            if len(buf)>limit:
                raise ValueError("文件超过读取上限")
        if not buf:
            raise ValueError("空响应")
        return bytes(buf)

def get_json(url, **kw):
    import json
    try:
        return json.loads(download(url,**kw))
    except json.JSONDecodeError:
        raise ValueError("来源未返回 JSON") from None

def date_of(t):
    return datetime.fromtimestamp(int(t)/1000,TZ).date().isoformat() if t else ""

def item(source,kind,title,published,url,market="",text=""):
    return dict(source=source,kind=kind,title=tidy(title)[:230],date=published,url=url,
                market=market,snippet=tidy(text)[:300],seen=stamp())

def disclosure(code):
    company,sym,org,_ = PROFILES[code]
    end = now().date()
    form = dict(pageNum=1,pageSize=30,tabName="fulltext",column="hke" if sym.endswith("HK") else "szse",
                stock=code+","+org,seDate=f"{end-timedelta(days=60)}~{end}",isHLtitle="true")
    res=get_json("https://www.cninfo.com.cn/new/hisAnnouncement/query",form=form)
    out=[]
    for a in (res["announcements"] or []):
        if a["secCode"]!=code or a.get("orgId") not in (None,org):
            continue
        path=a.get("adjunctUrl") or ""
        if not re.fullmatch(r"finalpage/[\d-]+/[\w.-]+\.[Pp][Dd][Ff]",path):
            continue
        out.append(item("巨潮资讯","公告",a["announcementTitle"],date_of(a["announcementTime"]),
                        "https://static.cninfo.com.cn/"+path,sym))
    return out

def em_ann(code):
    sym=PROFILES[code][1]
    res=get_json("https://np-anotice-stock.eastmoney.com/api/security/ann",
                 query=dict(sr=-1,page_size=30,page_index=1,ann_type="H" if sym.endswith("HK") else "A",
                            client_source="web",stock_list=code))
    out=[]
    for a in res["data"]["list"]:
        date=a["notice_date"][:10]
        if not any(x["stock_code"]==code for x in a["codes"]) or date<(now().date()-timedelta(days=60)).isoformat():
            continue
        art=a["art_code"]
        if not re.fullmatch("AN[0-9]+",art):continue
        url=f"https://data.eastmoney.com/notices/detail/{code}/{art}.html"
        out.append(item("东财公告","公告",a["title"],date,url,sym))
    return out

def sina():
    r=get_json("https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=50&zhibo_id=152&tag_id=0&dire=f&dpc=1")
    rows=[]
    for a in r["result"]["data"]["feed"]["list"]:
        raw=tidy(a["rich_text"])
        title=raw.split("】")[0].lstrip("【") if raw.startswith("【") else raw[:78]
        rows.append(item("新浪财经","快讯",title,a["create_time"],"https://finance.sina.com.cn/7x24/notification.shtml?docid="+str(int(a["id"])),text=raw))
    return rows

def east():
    r=get_json("https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&pageSize=50&sortEnd=&req_trace=")
    return [item("东财快讯","快讯",a["title"],a["showTime"],f"https://finance.eastmoney.com/a/{int(a['code'])}.html",text=a["summary"])
            for a in r["data"]["fastNewsList"]]

def policy(query="汽车以旧换新"):
    r=get_json("https://sousuo.www.gov.cn/search-gov/data",
               query=dict(t="zhengcelibrary",q=query,sort="pubtime",p=0,n=20))
    rows=[]
    for a in r["searchVO"]["catMap"]["bumenfile"]["listVO"]:
        url=a["url"]
        if url.startswith("http://www.gov.cn/"):url="https"+url[4:]
        if valid(url):
            rows.append(item("国务院政策库","政策",a["title"],date_of(a.get("ptime")),url))
    return rows

def adapters(code, profile=None):
    jobs=[("巨潮 · "+PROFILES[code][1],disclosure,(code,)),("东方财富 · 公告",em_ann,(code,)),
          ("新浪财经 · 快讯",sina,()),("东方财富 · 快讯",east,()),("国务院政策库",policy,())]
    for other, (_, sym, org, _) in PROFILES.items():
        if other != code and org == PROFILES[code][2]:
            jobs.append(("巨潮 · "+sym,disclosure,(other,)))
    topic = (profile or {}).get("policy")
    if topic:
        jobs.append(("档案政策 · "+topic,policy,(topic,)))
    return jobs

def norm(s):
    return re.sub(r"[\W_]+","",unicodedata.normalize("NFKC",s).lower())
def period(title):
    m=re.search(r"(\d{4})年(\d{1,2})月产销快报",norm(title))
    return f"{m[1]}-{int(m[2]):02d}" if m else ""

def rank(r,code,profile=None):
    profile = profile or {}
    title=r["title"]
    whole=title+" "+r["snippet"]
    if not title or r["date"][:10]>now().date().isoformat():
        return 0,"缺少标题或超出当前时间"
    if r["kind"]=="公告":
        if period(title):return 100,"发行人月度经营数据"
        if re.search("投资者.*记录|投资者关系|业绩说明",title):return 90,"投资者问答"
        if re.search("更正|澄清|回购|业绩|重大|停牌|收购|分红|预告|快报",title):return 88,"公司重要事项"
        return 65,"代码匹配"
    if r["kind"]=="政策":
        if int((r["date"] or "0000")[:4])<now().year-1:return 0,"旧版政策，补证时按需查找"
        topic = profile.get("policy")
        if topic and topic in title:return 76,"档案政策 · "+topic+"，需核对适用范围"
        if not re.search("汽车|乘用车|汽车业",title):return 0,"标题未命中跟踪主题"
        return (80 if "补贴实施细则" in title else 55),"行业背景，需核对适用范围"
    if r["date"][:10] < (now().date()-timedelta(days=2)).isoformat():return 0,"快讯超出时间窗口"
    for fact in profile.get("facts",[]):
        term=fact["term"]
        if fact["kind"]=="品牌" and term != PROFILES[code][0] and term in whole and re.search("车|销量|发布|交付|新能源|电池|智驾",whole):
            return 92,"档案品牌 · "+term+"，需核实主体"
    if any(w.lower() in whole.lower() for w in PROFILES[code][3]):return 94,"公司或品牌命中"
    for peer in profile.get("group",{}).get("peers",[]):
        if peer["name"] in whole:
            return 53,"档案同行 · "+peer["name"]+"，仅供比较"
    if re.search("新能源汽车|汽车强制|汽车出口|乘用车|动力电池|电动汽车|智能网联汽车|汽车以旧换新",whole):
        return 70,"汽车产业相关，未认定为公司事实"
    return 0,"未命中主体或行业"

def merge(records,code,profile=None):
    """Exact identity first. Never let a correction erase an earlier version."""
    groups=[]; skipped=[]
    for raw in records:
        r=dict(raw)
        score,reason=rank(r,code,profile)
        r.update(score=score,reason=reason)
        if not score:
            r.pop('snippet',None)
            skipped.append(r);continue
        title=norm(re.sub(r"^.{1,12}[:：]","",r['title']) if r['kind']=='公告' else r['title'])
        ym=period(title)
        match=None
        for g in groups:
            if g["kind"]!=r["kind"]:continue
            if any(a['url']==r['url'] for a in g["members"]):
                match=g;reason="相同原文";break
            if r['kind']=='政策':continue
            if r['kind']=='公告' and ym and g['ym']==ym and not re.search('更正|修订|补充|更新',title+g['canonical']):
                match=g;reason="同一企业、同月产销披露";break
            if g["date"][:10]!=r["date"][:10]:continue
            if r["kind"]=="公告" and g["market"]!=r["market"]:continue
            if title==g["canonical"] and (r['kind']=='快讯' or r["source"]!=g["source"]):
                match=g;reason="同日同标题";break
            if r["kind"]=="快讯" and len(title)>10 and SequenceMatcher(None,title,g["canonical"]).ratio()>=.88 and re.findall(r"\d+",title)==re.findall(r"\d+",g["canonical"]):
                match=g;reason="同日近似快讯";break
        if match:
            match['members'].append(dict(r,merged=reason))
        else:
            groups.append(dict(r,canonical=title,ym=ym,members=[r]))
    groups.sort(key=lambda g:(g["score"],g["date"]),reverse=True)
    for i,g in enumerate(groups,1):
        g.update(id=f"E{i:02d}",key=digest(PROFILES[code][0]+'|'+g['kind']+'|'+(g['ym'] if g['ym'] and not re.search("更正|修订|补充|更新",g["title"]) else g["canonical"]+g["date"][:10])))
    return groups,skipped

def read_pages(url):
    if not valid(url):raise ValueError("非允许域名")
    raw=download(url,limit=12_000_000)
    if raw.startswith(b"%PDF"):
        with fitz.open(stream=raw,filetype="pdf") as doc:
            pages=[tidy(doc[i].get_text())[:10000] for i in range(min(6,len(doc)))]
    else:
        doc=BeautifulSoup(raw,"html.parser",from_encoding="utf-8")
        if urlparse(url).hostname=="std.samr.gov.cn":
            text=tidy(" ".join(doc.stripped_strings))
            m=re.search(r"当前标准 .{1,110}?发布日期 \d{4}-\d\d-\d\d 实施日期 \d{4}-\d\d-\d\d",text)
            if not m:raise ValueError("未提取到有效正文")
            return [m[0]]
        body=doc.select_one("#UCAP-CONTENT,.TRS_Editor,article,.pages_content,.article-content,.content_body,#zoom,.article_content,.news-content,.field--name-field-nir-news-body")
        pages=[tidy(body.get_text(" ",strip=True))[:30000]] if body else []
    if sum(map(len,pages))<70:raise ValueError("未提取到有效正文")
    return pages

def sales(pages):
    text=re.sub(r"\s+","",''.join(pages))
    if '产量销量' not in text or text.count("累计同比")<2:return
    cells=r"([\d,]+)"
    row=r"合计\s+"+(cells+r"\s+")*4+r"[-+−\d.]+%\s+"+(cells+r"\s+")*4+r"([-+−\d.]+)%"
    m=re.search(row,' '.join(pages))
    if not m:return
    nums=[int(v.replace(',','')) for v in m.groups()[:8]]
    current,prior,total,prior_total=nums[4:]
    printed=float(m[9].replace("−","-"))
    if not prior or not prior_total or abs((total/prior_total-1)*100-printed)>.015:return
    page=next((i+1 for i,v in enumerate(pages) if re.search(r"合计\s+[\d,]+\s+[\d,]+",v)),1)
    return dict(current=current,prior=prior,total=total,prior_total=prior_total,yoy=round(100*(current/prior-1),2),
                cumulative=printed,page=page,row=m[0])

def excerpt(pages,kind):
    if kind=='政策':
        for i,p in enumerate(pages):
            m=re.search(r'[^。]{0,95}(?:12%|补贴2万元|按新车销售价格|乘用车新车)[^。]{1,120}。',p)
            if m:return i+1,m[0]
        # Prefer a whole applicability clause over boilerplate from the preamble.
        for pattern in ("申报主体|适用于|适用范围包括|适用对象为","应当|应按|须在|自.{1,28}起施行"):
            for i,p in enumerate(pages):
                for m in re.finditer(r"[^。！？]+[。！？]",p):
                    sentence=m[0].strip()
                    if 18<=len(sentence)<=230 and re.search(pattern,sentence):
                        return i+1,sentence
    for i,p in enumerate(pages):
        m=re.search(r'(?:答[：:]|回复[：:])\s*(.{18,165}?[。！])',p)
        if m:return i+1,m[1]
    return 1,pages[0][:165]
