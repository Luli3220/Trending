# 望潮 · Search 工作台

添加一只持仓，望潮会检索企业公告、财经快讯和政府政策，合并重复事件，回到原文核对，再生成带证据链接的报告。DeepSeek 负责选择补查问题、搜索和归纳。当前版本实现了独立的 Search Agent。

[比亚迪示例报告](examples/BYD-report.md) · [本次运行记录](examples/BYD-run.json) · [行情与投资者讨论源实测](research/markets/README.md)

![望潮 Search 工作台实测截图](examples/BYD-dashboard.png)

这是单用户桌面 Web 应用，使用 FastAPI、SQLite 和原生 HTML/CSS/JS。启动后打开 [本机工作台](http://127.0.0.1:8077/)，可在启动它的终端按 Ctrl+C 停止服务。

## 新环境

在 Windows PowerShell 中，使用 Git 和 Python 3.11。已有本地仓库时，直接在项目根目录从创建虚拟环境开始。

```powershell
git clone https://github.com/Luli3220/Trending.git
cd Trending
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
.\start.ps1
```

用编辑器在本地 .env 中设置 DEEPSEEK_API_KEY，或通过同名环境变量提供，进程环境优先。每次研究重新读取该项。不配置也能取真实材料并生成规则摘录。**不要分享 .env 或 private 文件夹。** 更换过的密钥请及时撤销旧值。工作台没有登录或租户隔离，不对外部署。只运行单个服务进程，一次允许一项研究。

## 使用与复现

1. 打开“添加持仓”，输入 002594，选择“添加并搜索”。已有该持仓时点击“重新检索”。首版支持比亚迪 A/H、上汽集团、理想汽车和蔚来港股等 5 个代码，围绕汽车行业检索。只有比亚迪 A 股做了完整付费联调。
2. 查看四个数字。采集条数减去筛除和合并条数，应等于候选数。点击任一数字可以查看原始标题、排除理由、归并组和对应来源。原始标题含未核实内容。
3. 打开报告中的证据编号，核对摘录、日期及 PDF 页码。右边的“日志”记录当时的检索和补查，模型用量按实际 API 返回记录。模型配置状态不代表本次调用成功，须核对明细。
4. 选择“导出报告”下载 Markdown。“运行记录”可回看过去的任务，打开历史不会再次扣费。移除持仓不会删除历史快照。关闭浏览器不会停止正在运行的后端任务。关停服务会中断任务，重启后记录为中断，可重新发起。
5. 项目里的 examples 为实际运行验收样本。实时数据和模型选择会变，软件不会读取样本来生成结果。

## 处理流程

- **采集。** 添加持仓自动触发一轮，手动重查再触发下一轮。比亚迪使用[巨潮资讯](https://www.cninfo.com.cn/) A/H 各一个入口、[东财公告](https://data.eastmoney.com/notices/)、[新浪快讯](https://finance.sina.com.cn/7x24/)、[东财快讯](https://kuaixun.eastmoney.com/)和[国务院政策文件库](https://sousuo.www.gov.cn/zcwjk/)。公司公告取近 60 天内各入口首屏最多 30 条，快讯两路各 50 条。政策用“汽车以旧换新”查部门文件首屏 20 条。网页型入口可能变更、限流、失效，须按来源条款和授权范围使用，不能保证全量或秒级。没有接入后台定时推送。
- **筛选。** 程序按发行人、别名、汽车行业关键词和时效初筛，在本轮按 URL、同企业同月产销报告、同日同标题或近似快讯合并，保留成员与理由。按事件标识与同一证券上次成功任务比较，标记新增候选。重新检索仍会重读来源并产生调用费用。此版不做全市场语义去重。
- **检索。** [DeepSeek](https://api-docs.deepseek.com/zh-cn/guides/search/)在至多 28 个候选中选择补查问题，程序优先读经营快报、公司问答及政策原件，主证据最多 4 份。遇年度报废更新政策按上年继续查找，另发起一次定向网页检索。只取允许域名的原文，搜索摘要不直接写入事实。未读到正文时保留缺口。PDF 仅读前 6 页，单文件最多 12 MB，不含 OCR。链接日期与原始登记日可能不同。
- **报告。** 原文与计算结果构成事实部分。程序检查销量和累计同比的列及算术，自动提取特定口径下的年度政策对比。DeepSeek 归纳和提出跟踪问题；仅保留证据 ID 有效、未引入陌生数字的问句，直接引文需来自原文。跟踪问题是研究假设，尚未经过独立 Review Agent 核验。未在本项目实现完整多 Agent 群聊。
- **成本与隐私。** 正常一轮最多两次 deepseek-flash 模型调用和一次 Search。按[官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)的高峰价格估算，不是账单。仅向 DeepSeek 发送相关企业名称、公开候选材料、检索词及证据片段，模型凭证仅发往 api.deepseek.com。按代码查公告时对应来源会看到查询的证券代码。模型回退、部分来源失败、未取到正文均有提示。公开数据与个人持仓、运行记录保存在本机 private/search.sqlite3。费用估算与价格表随供应商变动需维护。

## 代码与接口

- sources.py 负责数据源、标准化、排名去重、PDF 和网页抽取。agent.py 负责检索规划、补证、摘要、报告和用量。app.py 负责任务与本地存储。index.html、style.css、ui.js 是桌面工作台，沿用望潮插画及 [Frame Lab Soft UI](https://weepwood.github.io/style-atlas/frame-lab/) 的配色。图标使用 Lucide，授权文本内嵌于 ui.js。
- `GET /api/state` 获取持仓与运行摘要，`GET /api/runs/{id}` 获取单轮进度和依据，`GET /api/runs/{id}/report` 导出。写请求设置 `X-Wangchao: 1`，以 JSON 提交 `{"code":"002594"}` 到 `POST /api/holdings`（新增）或 `POST /api/search`（重查）。`DELETE /api/holdings/{code}` 移除持仓。
- 运行 `python -B -m unittest -v`。七项离线测试使用临时库，不取真实密钥，不消耗 API 费用。覆盖 A/H 合并与更正稿、无关记录排除、销量口径、抓取域名及页面空壳、错误模型引用、无结果时停止和 HTTP 端到端历史留存。
