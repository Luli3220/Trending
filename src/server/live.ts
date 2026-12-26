import {modelEnabled} from './model.ts'
if(!process.env.DEEPSEEK_API_KEY?.trim())throw Error('联网搜索需要在 .env 配置 DEEPSEEK_API_KEY')
Object.assign(process.env,{WC_DATA:'live',WC_LLM:'1',WC_SEARCH:'1',PORT:'8079',WC_DB:'private/edition.sqlite'})
if(!modelEnabled())throw Error('请检查 WC_LLM_URL、WC_LLM_KEY 和 WC_LLM_MODEL，不会自动切换模型服务。')
await import('./main.ts')
export {}
