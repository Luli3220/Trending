// 只调度校内模型。调度器使用槽位编号，密钥由请求端保管。
export class CapacityError extends Error {
  status:429|503
  retryAfterMs:number
  constructor(status:429|503,retryAfter:string|null=null) {
    super(status===429?'校内模型账号限流或额度受限，稍后可继续研究。':'校内模型服务繁忙，稍后可继续研究。')
    this.status=status
    const ms=retryAfter&&(/^\d+$/.test(retryAfter)?Number(retryAfter)*1000:Date.parse(retryAfter)-Date.now())
    this.retryAfterMs=typeof ms==='number'&&Number.isFinite(ms)?Math.max(0,ms):0
  }
}

type Ticket={
  take:(slot:number)=>void
  fail:(err:Error)=>void
  signal?:AbortSignal
  cancel:()=>void
}
type Slot={busy:boolean;until:number;failures:number}
const delay=(n:number)=>2000*2**Math.min(n,4)+Math.floor(Math.random()*800)

export class CampusPool {
  private slots:Slot[]
  private next=0
  private queue:Ticket[]=[]
  private timer?:ReturnType<typeof setTimeout>
  private serviceUntil=0
  private serviceFailures=0
  private probing=false

  constructor(count:1|2){
    this.slots=Array.from({length:count},()=>({busy:false,until:0,failures:0}))
  }

  private drain(){
    clearTimeout(this.timer)
    while(this.queue.length&&!this.probing){
      const now=Date.now()
      const available=this.slots.filter(s=>!s.busy)
      if(!available.length)return
      const until=Math.max(this.serviceUntil,Math.min(...available.map(s=>s.until)))
      if(until>now){
        // 长期额度耗尽时及时告知用户，后续调用仍尊重服务端冷却时间。
        if(until-now>60_000&&!this.slots.some(s=>s.busy)){
          for(const t of this.queue.splice(0)){
            t.signal?.removeEventListener('abort',t.cancel)
            t.fail(new CapacityError(this.serviceUntil>now?503:429))
          }
        }else this.timer=setTimeout(()=>this.drain(),Math.min(60_000,until-now))
        return
      }
      const ticket=this.queue.shift()!
      ticket.signal?.removeEventListener('abort',ticket.cancel)
      while(this.slots[this.next].busy||this.slots[this.next].until>now)this.advance()
      const index=this.next
      this.advance()
      this.slots[index].busy=true
      // 503 后先放行一个请求，服务恢复后才重新允许并发。
      this.probing=this.serviceFailures>0
      ticket.take(index)
    }
  }
  private advance(){this.next=(this.next+1)%this.slots.length}
  private acquire(signal?:AbortSignal){
    signal?.throwIfAborted()
    return new Promise<number>((take,fail)=>{
      const ticket:Ticket={take,fail,signal,cancel:()=>{
        this.queue=this.queue.filter(t=>t!==ticket)
        fail(signal!.reason)
        this.drain()
      }}
      signal?.addEventListener('abort',ticket.cancel,{once:true})
      this.queue.push(ticket)
      this.drain()
    })
  }
  async run<T>(job:(index:number)=>Promise<T>,signal?:AbortSignal):Promise<T>{
    for(let attempt=0;;attempt++){
      const index=await this.acquire(signal)
      const slot=this.slots[index]
      const probe=this.probing
      try{
        signal?.throwIfAborted()
        const result=await job(index)
        slot.failures=0
        if(probe&&this.serviceUntil<=Date.now()){this.serviceFailures=0;this.serviceUntil=0}
        return result
      }catch(e){
        if(!(e instanceof CapacityError))throw e
        if(e.status===429){
          slot.until=Date.now()+Math.max(e.retryAfterMs,delay(slot.failures++))
        }else{
          this.serviceUntil=Math.max(this.serviceUntil,Date.now()+Math.max(e.retryAfterMs,delay(this.serviceFailures++)))
        }
        if(attempt>=5)throw e
      }finally{
        slot.busy=false
        if(probe)this.probing=false
        this.drain()
      }
    }
  }
}
