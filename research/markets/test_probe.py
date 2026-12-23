"""Offline checks. Run with python -m unittest discover -s research/markets"""
import json
import unittest
from datetime import datetime, timedelta
from probe import CST, parse_em, forum_stats, close_series, replay, windows, cooldown


class MarketStats(unittest.TestCase):
    def test_suppressed_windows_do_not_restart_timer(self):
        start = datetime(2026,12,22,10,0,tzinfo=CST)
        self.assertEqual(cooldown(start + timedelta(minutes=i) for i in [0, 5, 12, 15]), 2)

    def test_zero_open_and_gap(self):
        series = close_series({"data": {"trends": [
            "2026-12-22 09:31,0,103", "2026-12-22 09:32,0,-", "2026-12-22 09:36,0,106"]}})
        self.assertEqual(sorted(series.values()), [103.,106.])
        self.assertFalse(list(windows([series])))

    def test_common_clock(self):
        start = datetime(2026,12,22,10,0,tzinfo=CST)
        def series(r):
            return {start+timedelta(minutes=i):100+(r if i==5 else 0) for i in range(6)}
        self.assertEqual(replay([series(2),series(.1),series(1.8)])['relative_signals'],0)
        self.assertEqual(replay([series(2),series(.1),series(.2)])['relative_signals'],1)
        self.assertEqual(replay([series(2)], cutoff=start+timedelta(minutes=5))['windows'],0)

    def test_missing_and_delisted_fields(self):
        data={"data":{"diff":[dict(f12='01211',f13=116,f124=1234567890,f2=1,f3=-.3),
                              dict(f12='NA',f13=0,f124=0,f2='-',f3='-')]}}
        self.assertEqual(list(parse_em(data)), ['116.01211'])

    def test_publication_not_last_reply(self):
        old = dict(stockbar_code="002594",post_publish_time="2026-12-19 09:10:00",
                   post_last_time="2026-12-23 10:10:00",post_id=1)
        other = dict(old, stockbar_code="600519",post_id=2,post_publish_time="2026-12-23 09:00:00")
        fixture = dict(bar_code="002594",re=[old,other,{"post_id":3}])
        body = ("<script>var article_list="+json.dumps(fixture)+";</script>").encode()
        s=forum_stats(body,datetime(2026,12,23,16,tzinfo=CST))
        self.assertEqual((s['rows'],s['own_today'],s['older_updated_today']),(2,0,1))
