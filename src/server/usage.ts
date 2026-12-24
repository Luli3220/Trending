import { AsyncLocalStorage } from 'node:async_hooks'

export type Usage={thinkingCalls?:number;thinkingConfirmed?:number;reasoningTokens?:number;modelCalls:number;searchCalls:number;input:number;output:number;cached:number;estimate:number|null}
export const metering=new AsyncLocalStorage<Usage>()

export function measure<T>(job:(usage:Usage)=>Promise<T>) {
  const usage:Usage={modelCalls:0,searchCalls:0,input:0,output:0,cached:0,estimate:0}
  return metering.run(usage,()=>job(usage))
}

// 沿用原项目的历史预算单价。缺用量、请求失败或自定义模型时不猜账单。
export function modelReceipt(raw:unknown,standard:boolean,thinking=false,observed=false) {
  const u=metering.getStore()
  if (!u) return
  u.modelCalls++
  const tokens=(raw as {completion_tokens_details?:{reasoning_tokens?:number}}|undefined)?.completion_tokens_details?.reasoning_tokens
  if(thinking)u.thinkingCalls=(u.thinkingCalls??0)+1
  if(observed || (tokens??0)>0)u.thinkingConfirmed=(u.thinkingConfirmed??0)+1
  if(tokens!==undefined && Number.isSafeInteger(tokens)&&tokens>=0)u.reasoningTokens=(u.reasoningTokens??0)+tokens
  const r=raw as Record<string,number>|undefined
  const input=r?.prompt_tokens,output=r?.completion_tokens,cached=r?.prompt_cache_hit_tokens??0
  if(input===undefined || output===undefined || cached>input ||
    ![input,output,cached].every(v=>Number.isSafeInteger(v)&&v>=0)) {u.estimate=null;return}
  u.input+=input
  u.output+=output
  u.cached+=cached
  if(!standard)u.estimate=null
  if(u.estimate!==null)u.estimate+=(.04*cached+2*(input-cached)+8*output)/1e6
}

export function searchReceipt(hits?:number) {
  const u=metering.getStore()
  if(!u)return
  u.searchCalls++
  if(hits===undefined)u.estimate=null
  else if(hits && u.estimate!==null)u.estimate+=.005
}
