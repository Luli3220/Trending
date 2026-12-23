"""Issuer research. Only catalog identifiers and fixed provider URLs can start requests."""
import re
from datetime import datetime, timedelta
from urllib.parse import urlparse, urlencode
from functools import lru_cache

import fitz
from bs4 import BeautifulSoup

import sources as src

DAYS = 7
MARKET = "https://push2.eastmoney.com/api/qt/"
SITES = {"比亚迪": "www.bydglobal.com", "上汽集团": "www.saicmotor.com",
         "蔚来": "ir.nio.com", "理想汽车": "ir.lixiang.com"}
TOPICS = ("动力电池", "储能", "新能源汽车", "充电设施", "智能网联汽车", "光伏", "自动驾驶", "轨道交通")
KINDS = {"业务": 6, "品牌": 5, "市场": 4, "合作": 4, "指标": 3}
COOP = r"签署|达成.*合作|签订|合作伙伴|战略合作"
PATTERNS = {
    "业务": r"主营业务|主要业务|核心业务|业务涵盖|本集团.*主要从事|业务板块",
    "品牌": r"旗下.*品牌|品牌矩阵|品牌布局|品牌.*车型|品牌.*品牌",
    "市场": r"本集团.*(?:海外市场|国家和地区|海外生产)|(?:本集团|公司).*海外.*(?:销量|出口)|欧洲.*亚太",
    "合作": COOP,
    "指标": r"(?:本集团|公司|集团实现).{0,40}(?:销量|销售量|装机量|营业收入|毛利率|出口量)",
    "专题": r"(?:本集团|公司).{0,45}(?:储能|动力电池|自动驾驶|智能网联汽车|光伏|充电设施)"
}
PROMPT = """从给定公司的披露与官网摘录选出值得长期跟踪的实体。只用所给材料，输出
{"facts":[{"kind":"业务","term":"精确原词","ref":"P01"}],"policy":"一个政策主题原词"}。
kind严格用业务、品牌、市场、合作、指标这五个值。每条term必须在ref对应原句连续出现。业务选主营产品或板块，优先公司自述，至多6个；
品牌只选明确属于该公司的汽车品牌，排除车名、人名、他人品牌，至多5个；
市场选已销售或生产的国家或区域，至多4个；
合作只选明确与公司签约或合作的具体机构名称，保留原拼写，不推断供应链方向，至多4个；
指标选可持续跟踪的经营指标名如销量，不带数字，至多3个。无依据时略去，不用行业统计代替公司事实。
policy必须从可选主题中选一个在主营业务摘录中出现、适合补充以旧换新以外政策的词，优先具体产业链方向。
不要输出说明。"""


def issuer_codes(code):
    org = src.PROFILES[code][2]
    return [k for k, v in src.PROFILES.items() if v[2] == org]


def reusable(profile, enabled):
    if not profile or (enabled and not profile.get("researched")):
        return False
    age = src.now() - datetime.fromisoformat(profile["built"])
    return timedelta() <= age < timedelta(days=DAYS if not profile["gaps"] else 1)


def identity(code):
    name, symbol = src.PROFILES[code][:2]
    key = symbol[-2:] + code
    url = "https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/CompanySurveyAjax"
    row = src.get_json(url, query={"code": key})["jbzl"]
    if row.get("agdm") != code or row.get("agjc") != name or not row.get("gsmc"):
        raise ValueError("证券与公司信息不一致")
    return dict(legal=row["gsmc"], english=row.get("ywmc") or "", sector=row.get("sszjhhy") or "",
                exchange=row.get("zqlb") or "", hk=str(row.get("hgdm") or ""),
                url="https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/Index?code=" + key)


def market_group(code):
    secid = ("1." if code.startswith("6") else "0.") + code
    def lookup(path, **params):
        return src.get_json(MARKET + path + "/get", query=dict(fltt=2, **params))["data"]
    def rows(data):
        return data["diff"].values() if isinstance(data["diff"], dict) else data["diff"]
    stock = lookup("stock", secid=secid, fields="f57,f58,f127")
    if stock["f57"] != code or stock["f58"] != src.PROFILES[code][0]:
        raise ValueError("行情证券不符")
    group = stock["f127"]
    boards = lookup("slist", secid=secid, spt=3, fields="f12,f14,f3,f13", pi=0, pz=100)
    board = next(b["f12"] for b in rows(boards) if b["f14"] == group and re.fullmatch(r"BK\d+", b["f12"]))
    url = MARKET + "clist/get"
    params = dict(fs="b:"+board, pn=1, pz=100, fid="f6", po=1, fields="f12,f13,f14,f2,f3,f18,f124", fltt=2)
    method = "板块成分"
    try:
        records = list(rows(src.get_json(url,query=params)["data"]))
        if not any(m["f12"]==code for m in records):
            raise ValueError("板块样本缺失目标证券")
    except Exception:
        # Independent batch lookup against a bounded auto-sector universe.
        pool = ("0.002594,1.600104,1.601633,1.601127,0.300750,0.000625,1.601238,"
                "1.600418,0.000572,1.600733,1.600006,1.600166,0.000550,1.600660")
        method = "板块成分未返回有效结果，改用 14 只汽车产业样本逐一核对行业"
        url = MARKET + "ulist.np/get"
        params = dict(secids=pool, fltt=2, invt=2, fields="f12,f13,f14,f100")
        records = [m for m in rows(src.get_json(url,query=params)["data"]) if m.get("f100")==group]
    shares = {m["f12"]: m["f14"] for m in records
              if re.fullmatch("[036][0-9]{5}", m["f12"]) and m["f14"] not in ("", "-")}
    if code not in shares:
        raise ValueError("未在板块中找到当前证券")
    del shares[code]
    return dict(name=group, board=board, method=method, url=url+"?"+urlencode(params),
                peers=[dict(code=k, name=v) for k, v in shares.items()][:12])


@lru_cache(maxsize=6)
def report_pages(code, url):
    with fitz.open(stream=src.download(url, limit=18_000_000), filetype="pdf") as doc:
        pages = [re.sub(r"\s+", "", page.get_text()) for page in doc[:min(len(doc), 40)]]
    if code not in "".join(pages[:10]) and src.PROFILES[code][0] not in "".join(pages[:10]):
        raise ValueError("报告主体不符")
    return pages


def filing(code,notify):
    name, symbol, org, _ = src.PROFILES[code]
    end = src.now().date()
    hk = symbol.endswith("HK")
    form = dict(pageNum=1, pageSize=30, tabName="fulltext", column="hke" if hk else "szse",
                stock=code+","+org, seDate=f"{end-timedelta(days=420)}~{end}", isHLtitle="true", searchkey="")
    if not hk:
        form["category"] = "category_bndbg_szsh;category_ndbg_szsh"
    items = src.get_json("https://www.cninfo.com.cn/new/hisAnnouncement/query", form=form)["announcements"]
    for a in sorted(items or [], key=lambda x: x["announcementTime"], reverse=True):
        title = src.tidy(a["announcementTitle"])
        path = a.get("adjunctUrl") or ""
        if a["secCode"] != code or a.get("orgId") not in (None, org):
            continue
        if not re.search(r"年度报告|中期報告|年度報告|年報|中期报告", title) or re.search("摘要|英文|公告|说明|意见|审计|提示",title):
            continue
        if not re.fullmatch(r"finalpage/[\d-]+/[\w.-]+\.[Pp][Dd][Ff]", path):
            continue
        url = "https://static.cninfo.com.cn/"+path
        notify("读取巨潮资讯《"+title+"》前 40 页，较大的文件可能需要一两分钟")
        return dict(title=title, url=url, date=src.date_of(a["announcementTime"])), report_pages(code,url)
    raise ValueError("缺少报告")


def excerpts(pages, report):
    selected = []
    seen = set()
    for category, pattern in PATTERNS.items():
        candidates = []
        for page, text in enumerate(pages, 1):
            for phrase in re.split("[。；]", text):
                match = re.search(pattern, phrase)
                if not match or len(phrase) < 12 or phrase in seen:
                    continue
                start = max(0, match.start()-65)
                quote = phrase[start:start+210]
                if category == "合作" and "与" not in quote:
                    continue
                score = int("本集团" in quote or "本公司" in quote) + 4*int("主营业务涵盖" in quote or "主要从事" in quote)
                if category == "合作":
                    score += 4*int(bool(re.search(r"与.{2,14}(签署|达成|签订|等.*合作伙伴)", quote)))
                candidates.append((-score, page, quote, phrase))
        count = 0
        for _, page, quote, phrase in sorted(candidates, key=lambda x:x[0]):
            if phrase in seen:
                continue
            seen.add(phrase)
            selected.append(dict(source="巨潮资讯", page=page, url=report["url"]+"#page="+str(page), quote=quote))
            count += 1
            if count >= (6 if category=="合作" else 4):
                break
    return selected


def official(ds, name, query):
    hits = ds.call("建档检索", "/v1/tools/search", {"query":query, "count":5, "need_content":False})
    urls = []
    for hit in hits or []:
        url = hit.get("url") if isinstance(hit, dict) else None
        if isinstance(url, str) and src.valid(url) and urlparse(url).hostname == SITES[name]:
            urls.append(url)
    if name == "比亚迪":
        urls.append("https://www.bydglobal.com/cn/about")
    for url in dict.fromkeys(urls[:2]+urls[-1:]):
        try:
            soup = BeautifulSoup(src.download(url, limit=2_000_000), "html.parser")
            quotes = []
            for p in soup.select("p"):
                text = src.tidy(p.get_text(" ", strip=True))
                if name in text and re.search("品牌|业务|汽车|产业", text) and len(text) >= 28:
                    quotes.append(dict(source="企业官网", page=None, url=url, quote=text[:210]))
            if quotes:
                return quotes[:3]
        except Exception:
            continue
    return []


def verified(answer, refs):
    facts = []
    rows = answer.get("facts")
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        kind, term, ref = (row.get(k) for k in ("kind", "term", "ref"))
        if not all(isinstance(v,str) for v in (kind,term,ref)) or kind not in KINDS or ref not in refs:
            continue
        quote = refs[ref]["quote"]
        if not re.fullmatch(r"[A-Za-z一-鿿][A-Za-z一-鿿0-9·-]{1,17}", term) or term not in quote:
            continue
        if kind == "合作" and not re.search(COOP,quote):
            continue
        if kind == "品牌" and not re.search("品牌|旗下",quote):
            continue
        if sum(x["kind"]==kind for x in facts) >= KINDS[kind] or any(x["term"]==term for x in facts):
            continue
        facts.append(dict(kind=kind,term=term,ref=ref))
    return facts


def supplement(facts, refs):
    """A missed label should not hide an explicit disclosure of local production or business scope."""
    def add(kind,term,key):
        if sum(f["kind"]==kind for f in facts)<KINDS[kind] and not any(term==f["term"] for f in facts):
            facts.append(dict(kind=kind,term=term,ref=key,method="原文规则"))
    for key,s in refs.items():
        if not s["page"]:
            continue
        for part in re.findall(r"(?:主营业务涵盖|业务覆盖)([^，。；]{2,90})",s["quote"]):
            for term in TOPICS:
                if term in part and not any(f["kind"]=="业务" and term in f["term"] for f in facts):
                    add("业务",term,key)
        for region in re.findall(r"已在([一-鿿]{2,6}(?:、[一-鿿]{2,6})+)等地投入本地生产",s["quote"]):
            for term in region.split("、"):
                add("市场",term,key)


def build(code, ds, notify):
    codes = issuer_codes(code)
    anchor = next((k for k in codes if len(k)==6), code)
    name = src.PROFILES[anchor][0]
    profile = dict(built=src.stamp(), name=name, listings=[src.PROFILES[k][1] for k in codes],
                   identity={}, group={}, report={}, facts=[], refs={}, policy="", researched=False, gaps=[])
    gaps = profile["gaps"]
    notify("核对发行人、证券代码与同行板块")
    if len(anchor)==6:
        for field, fn, label in (("identity",identity,"公司概况"), ("group",market_group,"A 股同行板块")):
            try:
                profile[field] = fn(anchor)
            except Exception:
                gaps.append(label+"未通过接口核对")
    else:
        gaps.append("仅有港股代码，缺少 A 股概况与板块接口")
    notify("查找最近一期年报或半年报，提取经营与合作原文")
    samples = []
    try:
        report, pages = filing(anchor,notify)
        samples = excerpts(pages, report)
        profile["report"] = report
    except Exception:
        gaps.append("未取得可核对的定期报告")
    if ds.enabled:
        query = f"{name} 业务 旗下品牌 海外市场 site:{SITES[name]}"
        profile["query"] = query
        notify("定向查找企业官网 · "+query)
        extra = official(ds,name,query)
        if not extra:
            gaps.append("官网未取到有效正文，未采用搜索摘要")
        samples.extend(extra)
    refs = {f"P{i:02}":s for i,s in enumerate(samples,1)}
    answer = {}
    if refs and ds.enabled:
        notify(f"从 {len(refs)} 段原文研究品牌、业务、合作与政策方向")
        answer = ds.chat("建档归纳", PROMPT, {"企业":name,"可选主题":TOPICS,
                          "原文":{k:s["quote"] for k,s in refs.items()}}) or {}
    facts = verified(answer, refs)
    profile["researched"] = bool(facts)
    if not facts:
        gaps.append("缺少有效的模型归纳，仅保留规则提取结果")
    supplement(facts,refs)
    businesses = [f["term"] for f in facts if f["kind"]=="业务"]
    choices = [t for t in TOPICS if any(t in b for b in businesses)]
    topic = answer.get("policy")
    profile.update(facts=facts, refs={x["ref"]:refs[x["ref"]] for x in facts},
                   policy=topic if topic in choices else next(iter(choices),""))
    return profile
