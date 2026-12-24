// Keep the sample workspace offline, regardless of inherited shell variables.
Object.assign(process.env,{WC_DATA:'demo',WC_LLM:'0',WC_SEARCH:'0',PORT:'8078',WC_DB:'private/briefs.sqlite'})
await import('./main.ts')
export {}
