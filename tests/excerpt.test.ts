import {test} from 'node:test'
import assert from 'node:assert/strict'
import {excerpt} from '../src/web/excerpt.ts'

test('来源弹窗聚焦本段相关的原文数字，去掉网页格式并保留上下文',()=>{
  const body='无关背景。'.repeat(200)+'当季销售额为 12,345 万元，增长 17.2%。'+'业务进展。'.repeat(170)
  const result=excerpt(body,'销售额为12345万元，同比增长17.2%。','季度简报')
  assert.ok(result.includes('12,345 万元，增长 17.2%'))
  assert.ok(result.length<465)
  assert.ok(body.includes(result.slice(1,-1)))
  assert.equal(excerpt('# 新闻\n\n编辑｜某人\n\n发表于周四\n\n'+'正文。'.repeat(30),'','新闻'),'正文。'.repeat(30))
  const first='第一段讲述供应商与厂商就采购价格重新展开讨论的过程。'
  assert.equal(excerpt('2026-12-01 22:17\n作者｜甲\n编辑｜乙\n'+first+'\n下一段','', '新闻'),first+'\n下一段')
  assert.equal(excerpt('**全文**[链接](https://example.org)','', '标题'),'全文链接')
})

test('在网站导航和分享工具后定位消息标题与正文',()=>{
  const raw=['14','36','手机看','分享至','# 科技新闻','问AI · 影响如何？','正文信息，测试原文。'].join('\n\n')
  assert.equal(excerpt(raw,'科技','科技新闻'),'正文信息，测试原文。')
})
