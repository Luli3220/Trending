import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import Mock, patch

import app
import dossier
import sources as src


class DossierTest(unittest.TestCase):
    def test_issuer_identity_and_market(self):
        self.assertEqual(dossier.issuer_codes("01211"), ["002594","01211"])
        self.assertEqual(dossier.issuer_codes("600104"), ["600104"])
        with patch.object(src,"get_json",return_value={"jbzl":{"agdm":"600104","agjc":"比亚迪"}}):
            self.assertRaises(ValueError,dossier.identity,"002594")

    def test_board_failure_uses_verified_sample(self):
        replies = [{"data":{"f57":"002594","f58":"比亚迪","f127":"乘用车"}},
                   {"data":{"diff":{"0":{"f12":"BK1262","f14":"乘用车"}}}},
                   ValueError("HTTP 502"),
                   {"data":{"diff":[{"f12":"002594","f14":"比亚迪","f100":"乘用车"},
                                    {"f12":"600104","f14":"上汽集团","f100":"乘用车"},
                                    {"f12":"300750","f14":"宁德时代","f100":"电池"}]}}]
        with patch.object(src,"get_json",side_effect=replies):
            group=dossier.market_group("002594")
            self.assertEqual(group["peers"],[dict(name="上汽集团",code="600104")])
            self.assertIn("样本",group["method"])

    def test_reject_uncited_terms_and_inferred_partners(self):
        refs = {"P01":{"quote":"本集团旗下方程豹品牌。原料含锂。"}}
        facts = dossier.verified({"facts":[
            {"kind":"品牌","term":"方程豹","ref":"P99"},
            {"kind":"业务","term":"储能","ref":"P01"},
            {"kind":"合作","term":"方程豹","ref":"P01"},
            {"kind":"品牌","term":"方程豹","ref":"P01"},
            {"kind":"品牌","term":"方程豹","ref":"P01"},
            {"kind":["市场"],"term":"无效","ref":"P01"},
            None]},refs)
        self.assertEqual(facts,[dict(kind="品牌",term="方程豹",ref="P01")])

    def test_offline_policy_fallback_and_page(self):
        ds=Mock(enabled=False)
        with patch.object(dossier,"filing",return_value=({"url":"https://static.cninfo.com.cn/a.pdf"},
                          ["","主营业务涵盖动力电池、电子与光伏产品。"])), \
             patch.object(dossier,"identity",return_value={}),patch.object(dossier,"market_group",return_value={}):
            p=dossier.build("01211",ds,lambda _:None)
        self.assertFalse(p["researched"])
        self.assertEqual(p["policy"],"动力电池")
        self.assertTrue(p["refs"]["P01"]["url"].endswith("#page=2"))
        self.assertIn(("档案政策 · 动力电池",src.policy,("动力电池",)),src.adapters("01211",p))
        self.assertFalse(dossier.reusable(p,True))
        ds.chat.assert_not_called()
        ds.call.assert_not_called()

    def test_profile_delta_and_context(self):
        profile=dict(policy="动力电池",facts=[dict(kind="品牌",term="腾势")],
                     group={"peers":[{"name":"长城汽车"}]})
        def news(kind,title):
            return src.item("测试",kind,title,src.stamp()[:10],"https://example.com/"+title)
        records=[news("快讯","腾势发布新车型"),news("快讯","长城汽车发布财报"),news("政策","动力电池回收规范")]
        self.assertFalse(src.merge(records,"002594")[0])
        events,_=src.merge(records+records,"002594",profile)
        self.assertEqual(len(events),3)
        self.assertTrue(all(e["reason"].startswith("档案") and len(e['members'])==2 for e in events))
        self.assertIn("仅供比较",events[-1]["reason"])
        self.assertFalse(src.rank(news("快讯","仰望星空"),"002594",profile)[0])

    def test_cache_reuse_force_failure_and_expiry(self):
        p=dict(built=src.stamp(),facts=[dict(term="电池")],identity={},report={},group={},researched=True,gaps=[])
        def run(code="002594",force=False):
            a=dict(code=code,steps=[],rebuild=force,warnings=[])
            app.prepare_profile(a,lambda:None)
            return a
        with tempfile.TemporaryDirectory() as folder,patch.object(app,"DB",Path(folder)/"data.db"), \
             patch("agent.credential",return_value="dummy"),patch("dossier.build",side_effect=[p,ValueError("bad")]) as build:
            app.initialize()
            self.assertEqual(run()["profileMode"],"新建")
            self.assertEqual(run("01211")["profileMode"],"复用")
            self.assertEqual(run(force=True)["profileMode"],"沿用旧档")
            self.assertEqual(run()["profile"],p)
            self.assertEqual(build.call_count,2)
        p["built"]=(src.now()-timedelta(days=8)).isoformat()
        self.assertFalse(dossier.reusable(p,True))

    def test_policy_applicability_before_preamble(self):
        scope="电池包生产企业是动力电池碳足迹的申报主体，应按要求填报。"
        self.assertEqual(src.excerpt(["背景说明。各企业应当结合实际制定工作计划和方案。（二）申报主体。"+scope],"政策"),(1,scope))

    def test_report_rules_and_agent_omissions(self):
        refs={"P01":dict(page=9,quote="业务覆盖消费类电池、动力电池和储能电池等领域"),
              "P02":dict(page=11,quote="并已在巴西、泰国等地投入本地生产"),
              "P03":dict(page=32,quote="下一步可能在亚洲、欧洲继续探索")}
        facts=[dict(kind="市场",term="巴西",ref="P02")]
        dossier.supplement(facts,refs)
        self.assertEqual([f["term"] for f in facts],["巴西","动力电池","储能","泰国"])
        self.assertEqual(facts[-1]["ref"],"P02")
        self.assertEqual(facts[-1]["method"],"原文规则")

    def test_search_result_domain_rechecked(self):
        ds=Mock()
        ds.call.return_value=[dict(url="https://www.bydglobal.com.example.com/"),dict(url="https://www.gov.cn/")]
        with patch.object(src,"download",return_value=b"<p>empty</p>") as fetch:
            self.assertFalse(dossier.official(ds,"比亚迪","query"))
            fetch.assert_called_once_with("https://www.bydglobal.com/cn/about",limit=2_000_000)


if __name__=="__main__":
    unittest.main()
