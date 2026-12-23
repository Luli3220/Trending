"""One-off checks for providers the operator is allowed to use. No keys, no saved posts."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone, timedelta
import json
import statistics
import time
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

CST = timezone(timedelta(hours=8))
INTERVAL = 60
FIELDS = 'f12,f13,f14,f2,f3,f18,f124'
EM = 'https://push2.eastmoney.com/api/qt/'
QQ = 'https://qt.gtimg.cn/q='
SYMBOLS = '0.002594,1.000300,0.399976,1.601633,1.600104,1.601127,0.300750,90.BK1262,116.01211,100.HSI,116.02845,116.00175,116.02333,116.02015,116.09866,105.TSLA,100.SPX,105.DRIV,105.GM,106.F,105.RIVN'
TICKERS = 'sz002594,sh000300,sz399976,sh601633,sh600104,sh601127,sz300750,hk01211,hkHSI,hk02845,hk00175,hk02333,hk02015,hk09866,usTSLA,us.INX,usDRIV,usGM,usF,usRIVN'


def parse_qq(raw):
    data = {}
    for line in raw.decode('gb18030', 'replace').splitlines():
        row = line.split('~')
        if len(row) < 33 or not row[30]:
            continue
        code = row[0].split('=')[0].removeprefix('v_')
        if code.startswith('us'):
            when = datetime.fromisoformat(row[30]).replace(tzinfo=ZoneInfo('America/New_York'))
        elif code.startswith('hk'):
            when = datetime.strptime(row[30], '%Y/%m/%d %H:%M:%S').replace(tzinfo=CST)
        else:
            when = datetime.strptime(row[30], '%Y%m%d%H%M%S').replace(tzinfo=CST)
        data[code] = (when.astimezone(CST), float(row[3]), float(row[32]))
    return data


def parse_em(data):
    rows = data['data']['diff']
    rows = rows.values() if isinstance(rows, dict) else rows
    return {str(a['f13']) + '.' + a['f12']:
            (datetime.fromtimestamp(a['f124'], CST), a['f2'], a['f3'])
            for a in rows if all(isinstance(a.get(k), (int, float)) for k in ('f2', 'f3', 'f124'))
            and a['f124'] > 0}


def parse_guba(raw):
    # Treat the website's inline JSON as untrusted data. Never evaluate a script.
    soup = BeautifulSoup(raw.decode('utf-8', 'replace'), 'html.parser')
    marker = 'var article_list='
    block = next((s.text for s in soup.select('script') if marker in s.text), None)
    if not block:
        raise ValueError('missing article list')
    data, _ = json.JSONDecoder().raw_decode(block.split(marker, 1)[1].strip())
    # Exclude the structurally different promoted items outside the board table.
    return data['bar_code'], [r for r in data['re'] if 'stockbar_code' in r]


def forum_stats(raw, observed):
    code, rows = parse_guba(raw)
    today = observed.astimezone(CST).date().isoformat()
    exact = [x for x in rows if str(x['stockbar_code']).lower() == code.lower()]
    def pub(x):
        return x['post_publish_time'][:10] == today
    return dict(board=code, rows=len(rows), unique=len({x['post_id'] for x in rows}),
                own=len(exact), published_today=sum(map(pub, rows)),
                own_today=sum(map(pub, exact)),
                older_updated_today=sum(not pub(x) and x['post_last_time'][:10] == today for x in rows),
                latest_pub=max((x['post_publish_time'] for x in rows), default=None))


def close_series(data):
    # f51,f52,f53,... : use f53 close, never f52 (historical opens can be zero).
    rows = [s.split(',') for s in data['data']['trends']]
    return {datetime.fromisoformat(x[0]).replace(tzinfo=CST): float(x[2]) for x in rows
            if x[2] not in ('-', '') and float(x[2]) > 0}


def windows(maps, minutes=5, cutoff=None):
    shared = set.intersection(*(set(m) for m in maps))
    for end in sorted(shared):
        start = end - timedelta(minutes=minutes)
        if start not in shared or (cutoff and end >= cutoff):
            continue
        if any(start + timedelta(minutes=n) not in shared for n in range(1,minutes)):
            continue
        yield end, [100 * (m[end] / m[start] - 1) for m in maps]


def cooldown(times, minutes=15):
    """First qualifying timestamp starts a non-extending cooldown."""
    last = None
    count = 0
    for t in times:
        if last is None or t - last >= timedelta(minutes=minutes):
            count += 1
            last = t
    return count


def replay(maps, threshold=.5, cutoff=None):
    rows = list(windows(maps, cutoff=cutoff))
    candidates = [(t, r) for t, r in rows if abs(r[0]) >= threshold]
    kept = [t for t, r in candidates if all(abs(r[0] - v) >= threshold for v in r[1:])]
    return dict(windows=len(rows), raw_signals=len(candidates), relative_signals=len(kept),
                raw_cooled=cooldown(t for t, _ in candidates), relative_cooled=cooldown(kept))


def get(url, params=None):
    t = time.monotonic()
    r = requests.get(url, params=params, timeout=(5, 12), allow_redirects=False,
                     headers={'User-Agent':'WangChao/1.0 (research check)'})
    if r.status_code != 200:
        raise ValueError('HTTP '+str(r.status_code))
    return r.content, datetime.now(CST), round((time.monotonic()-t)*1000)


def report(name, **metrics):
    print(json.dumps(dict(test=name, **metrics), ensure_ascii=False), flush=True)


def quotes(n):
    adapters = {
        '东财': (EM+'ulist.np/get', dict(secids=SYMBOLS, fltt=2, invt=2, fields=FIELDS),
                 lambda b: parse_em(json.loads(b)), '116.01211'),
        '腾讯': (QQ+TICKERS, None, parse_qq, 'hk01211'),
    }
    samples = {k: [] for k in adapters}
    for i in range(n):
        start = time.monotonic()
        for name, (url, params, parser, focus) in list(adapters.items()):
            try:
                body, obs, ms = get(url, params)
                rows = parser(body)
                delta = (obs-rows[focus][0]).total_seconds()
                samples[name].append(delta)
                report(name, round=i+1, ms=ms, count=len(rows), received=obs.isoformat(),
                       hk_byd_age_seconds=round(delta, 2))
            except Exception as ex:
                report(name, error=type(ex).__name__, detail=str(ex)[:120])
                adapters.pop(name)
        if not adapters:
            raise RuntimeError('No sources left')
        if i+1 < n:
            time.sleep(max(0, INTERVAL - (time.monotonic()-start)))
    for name, values in samples.items():
        if values:
            report(name, n=len(values), median_hk_age=round(statistics.median(values), 1))


def bars():
    cutoff = datetime.now(CST)
    maps = []
    for i, symbol in enumerate(('0.002594','1.000300','90.BK1262','0.399976')):
        if i:
            time.sleep(2)
        body, obs, ms = get('https://push2his.eastmoney.com/api/qt/stock/trends2/get',
                            dict(secid=symbol,ndays=5,fields1='f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13',
                                 fields2='f51,f52,f53,f54,f55,f56,f57,f58'))
        data = json.loads(body)['data']
        if data['code'] != symbol.split('.')[1] or (symbol.startswith('90.') and data['name'] != '乘用车'):
            raise ValueError('Instrument mismatch')
        m = close_series(dict(data=data))
        if not m:
            raise ValueError('No valid 1m bars')
        maps.append(m)
        report(symbol, count=len(m), ms=ms, latest=max(m).isoformat())
    for i in [2,3]:
        report(('乘用车' if i==2 else '新能源汽车'), **replay([maps[0],maps[1],maps[i]],cutoff=cutoff))


def main():
    p = argparse.ArgumentParser(description='手动复测，不保存原始行情、论坛正文或个人信息。')
    p.add_argument('mode', choices=['quotes','bars','forum'])
    p.add_argument('--rounds', default=1, type=int, choices=range(1,13))
    p.add_argument('--authorized', action='store_true', help='确认有权使用相应来源')
    args = p.parse_args()
    if not args.authorized:
        p.error('仅供已获相应访问权限的用户复测，请先核实数据许可。')
    if args.mode=='quotes':
        quotes(args.rounds)
    elif args.mode=='bars':
        bars()
    else:
        for i, code in enumerate(('002594','hk01211','ustsla')):
            if i:
                time.sleep(2)
            body, obs, ms = get('https://guba.eastmoney.com/list,'+code+'.html')
            result = forum_stats(body,obs)
            if result['board'].lower()!=code or not result['rows']:
                raise ValueError('Unexpected board or empty page')
            report(code,ms=ms,**result)


if __name__=='__main__':
    main()
