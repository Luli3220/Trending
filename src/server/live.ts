// Explicit, isolated opt-in. Never redirect an API key to a custom model endpoint.
if(!process.env.DEEPSEEK_API_KEY?.trim())throw Error('请先在 .env 中配置 DEEPSEEK_API_KEY')
if(process.env.WC_LLM_URL||process.env.WC_LLM_KEY)throw Error('自定义模型请通过 npm start 启动')
Object.assign(process.env,{
  WC_DATA:'live',WC_LLM:'1',WC_SEARCH:'1',WC_THINKING:'1',WC_CADENCE_AI:'0',
  WC_LLM_MODEL:'deepseek-flash',PORT:'8079',WC_DB:'private/edition.sqlite'
})
await import('./main.ts')
export {}
