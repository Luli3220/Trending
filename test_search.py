"""Run without network calls, credentials or an existing workspace."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
import agent
import app
import sources as s

class SearchCases(unittest.TestCase):
    def ann(self,t,u="x",day="2026-01-02",market="002594.SZ"):
        return s.item("巨潮资讯","公告",t,day,"https://static.cninfo.com.cn/"+u,market)

    def test_cross_listing_and_revisions(self):
        a=self.ann("2025年12月产销快报")
        h=self.ann("自愿公告2025年12月产销快报","y","2026-01-01","01211.HK")
        corrected=self.ann("更正 2025年12月产销快报","z")
        group,skip=s.merge([a,h,corrected],"002594")
        self.assertEqual([len(e["members"]) for e in group],[2,1])
        self.assertNotEqual(group[0]["key"],group[1]["key"])
        self.assertFalse(skip)

    def test_wrong_topic_filtered(self):
        g,b=s.merge([s.item("示例","快讯","与持仓无关的天气简讯",s.stamp()[:10],"https://example.org")],"002594")
        self.assertEqual((len(g),len(b)),(0,1))

    def test_distinguish_periods(self):
        row="产量 销量 累计同比 累计同比 合计 200 400 800 1000 -20% 300 250 900 1000 -10%"
        result=s.sales([row])
        self.assertEqual((result["current"],result["yoy"],result["cumulative"]),(300,20,-10))
        self.assertIsNone(s.sales([row.replace('-10%','-9%')]))
        self.assertIsNone(s.sales(['缺失表头']))

    def test_typed_content_only(self):
        for url in ("https://example.com","https://www.gov.cn.example.com","http://www.gov.cn","https://www.gov.cn@localhost","file:///test"):
            self.assertFalse(s.valid(url))
        self.assertTrue(s.valid("https://www.gov.cn/policy"))
        with patch("sources.download",return_value=b"<html>Blocked</html>"):
            self.assertRaises(ValueError,s.read_pages,"https://www.gov.cn/policy")

    def test_model_without_valid_reference(self):
        ds=agent.DeepSeek({"steps":[]},"dummy")
        e={"id":"E01","title":"样例","quote":"已披露。","data":None}
        with patch.object(ds,"chat",return_value={"items":[
            {"id":"E02","fact":"无此材料","watch":"进展如何？"},
            {"id":"E01","fact":"已披露。","watch":"年内销量突破888万辆了吗？"}]}):
            self.assertFalse(ds.report("比亚迪",[e]))

    def test_no_sources_no_external_model(self):
        r=dict(code="002594",name="比亚迪",symbol="002594.SZ",steps=[],warnings=[],raw=[],feeds=[],events=[])
        with patch.object(agent,"credential",return_value="dummy"),patch.object(s,"adapters",return_value=[("样本",lambda:[],())]),patch.object(agent.DeepSeek,"call") as model:
            agent.run_search(r,lambda:None)
            model.assert_not_called()
        self.assertTrue(r['warnings'])
        self.assertFalse(r['events'])

    def test_offline_workflow_and_history(self):
        def run_direct(target,args,**kw):
            class Runner:
                def start(self):target(*args)
            return Runner()
        a=self.ann("企业披露")
        with tempfile.TemporaryDirectory() as folder,patch.object(app,'DB',Path(folder)/'test.db'),patch.object(agent,"credential",return_value=""),patch.object(s,"adapters",return_value=[("测试",lambda:[a],())]),patch.object(s,"read_pages",return_value=["测试企业材料"*20]):
            with TestClient(app.app,base_url="http://127.0.0.1:8077") as c:
                self.assertEqual(c.get('/.env').status_code,404)
                self.assertEqual(c.post('/api/search',json={'code':'002594'}).status_code,403)
                h={"X-WangChao":"1"}
                self.assertEqual(c.post('/api/holdings',headers=h,json={'code':'99999'}).status_code,400)
                import types
                with patch("dossier.build",return_value=dict(identity={},group={},facts=[],refs={},gaps=[],built=s.stamp())),patch.object(app,'threading',types.SimpleNamespace(Thread=run_direct)):
                    self.assertEqual(c.get('/api/state').json()['holds'],[])
                    for path,expected in [('holdings',1),('search',0)]:
                        rid=c.post('/api/'+path,headers=h,json={'code':'002594'}).json()['id']
                        res=c.get('/api/runs/'+rid).json()
                        self.assertEqual((res['status'],res['new'],len(res['stories'])),('done',expected,1))
                        self.assertIn('原文摘录',c.get('/api/runs/'+rid+'/report').text)
                    self.assertEqual(c.delete('/api/holdings/002594',headers=h).status_code,200)
                    self.assertEqual(len(c.get('/api/state').json()['history']),2)

if __name__=='__main__':unittest.main()
