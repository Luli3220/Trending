/* 原创海岸线插画。所有坐标来自固定参数，切换页面时不会随机改变。 */
export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 44 44" width="42" height="42" aria-hidden="true">
        <clipPath id="brand-disc"><circle cx="22" cy="22" r="21"/></clipPath>
        <g clipPath="url(#brand-disc)">
          <circle cx="22" cy="22" r="21" fill="#106b5c"/>
          <circle cx="29" cy="13" r="4.6" fill="#f7c982"/>
          <path d="M-4 25Q7 9 22 20T47 17M-4 32Q7 16 22 27T47 24M-4 39Q7 23 22 34T47 31"
            fill="none" stroke="#fff" strokeWidth="2.8"/>
        </g>
      </svg>
      <span>望潮<small>WANGCHAO</small></span>
    </div>
  )
}

export function Coast() {
  return (
    <svg className="coast" viewBox="0 0 510 244" aria-hidden="true" preserveAspectRatio="xMaxYMax meet">
      <defs>
        <linearGradient id="shoreWash" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#a4d0c2" stopOpacity="0"/>
          <stop offset="0.5" stopColor="#91c2b4" stopOpacity=".46"/>
          <stop offset="1" stopColor="#8fbcb2" stopOpacity=".65"/>
        </linearGradient>
        <linearGradient id="waveFade"><stop stopColor="#377e70" stopOpacity="0"/><stop offset=".45" stopColor="#388878"/><stop offset="1" stopColor="#256e66"/></linearGradient>
        <clipPath id="rocks"><path d="M253 172L289 161 303 159 306 151 327 148 342 133 356 127 377 124 409 129 437 119 468 117 485 127 512 120V171Z"/></clipPath>
      </defs>
      <circle cx="293" cy="97" r="41" fill="#f5bd79" opacity=".88" />
      <g fill="none" stroke="#548c7f" strokeLinecap="round">
        <path d="M156 77Q164 75 169 80Q172 72 179 71M203 54Q209 53 212 57Q214 51 220 50M213 92Q218 91 221 94Q223 89 227 89" strokeWidth="1.5"/>
        <path d="M423 52h69m-80 7h41m12 0h19m-41-13h22M141 109h89m-40-5h21m-55 11h18" strokeWidth="1" opacity=".45"/>
      </g>
      <path d="M67 145Q140 136 176 132Q203 130 219 122Q248 110 264 122Q287 129 302 123Q316 118 339 114Q371 108 383 110Q415 112 441 96Q464 81 479 85Q498 82 513 69V155H67Z" fill="url(#shoreWash)" opacity=".6"/>
      <path d="M77 151Q127 136 184 144Q198 137 211 139Q229 126 261 136Q273 134 282 131Q328 112 360 129Q385 116 402 117Q441 116 457 108Q484 97 510 95V154H77Z" fill="url(#shoreWash)"/>
      <path d="M93 146H510V244H0Z" fill="url(#shoreWash)" opacity=".45"/>
      {Array.from({length:14},(_,i)=>
        <path key={i} d={`M${64+(6*i)%24} ${147+i*2.8}q84 -2 170 0t285 -1`} fill="none" stroke="url(#waveFade)" strokeWidth=".7" opacity={.21+.12*(i%3)}/>)}
      {Array.from({length:13},(_,i)=>
        <path key={i} d={`M${292-(15+Math.sin(i*2)*9)} ${149+i*2.45}h${35+Math.cos(i*1.06)*13}`} stroke="#fff9dc" strokeWidth="1.35" fill="none"/>)}
      <g transform="translate(375 36)" stroke="#275e55" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M-12 48L-16 96H15L10 48Z" fill="#fbf9ee"/>
        <path d="M3 48L5 96H15L10 48Z" fill="#aac3b8" stroke="none"/>
        <path d="M-10 44V24H10V44Z" fill="#ffdb8c"/>
        <path d="M-4 44V24M4 44V24M0 6V17" fill="none"/>
        <path d="M-14 24L-4 16H4L14 24Z M-16 44H16L12 49H-12Z" fill="#225b51"/>
        <path d="M-16 43V38H16V43M-13 44V38M13 44V38" fill="none"/>
        <path d="M-12 56L11 56 12 65H-13ZM-13 77H13L14 85H-14Z" fill="#3e8677"/>
        <path d="M-2 51h3v4h-3ZM-2 68h3v5h-3ZM-5 95v-6a3 3 0 0 1 6 0v6Z" fill="#214e47"/>
        <path d="M14 88V77L25 73 39 78V95H14Z" fill="#edf1de"/>
        <path d="M12 78L25 70 42 78Z" fill="#367a6b"/>
        <path d="M19 82h5v7h-5ZM29 82h5v4h-5Z" fill="#406f66"/>
      </g>
      <g clipPath="url(#rocks)">
        <rect x="235" y="108" width="280" height="63" fill="#558c7d"/>
        <path d="M246 176L292 164 324 153 330 147 347 149 383 132 414 140 443 123 462 132 502 113 510 104V174Z" fill="#35776b"/>
        <path d="M254 176L327 164 363 147 394 145 407 150 436 143 479 151 501 139 511 140V174Z" fill="#1e6059"/>
        {Array.from({length:50},(_,i)=><path key={i} d={`M${280+i*5} ${159+Math.sin(i)*11}l${4+8*(i%3)} -16`} stroke="#cce3cf" strokeWidth=".8" opacity=".52" />)}
      </g>
      <g transform="translate(200 155)" strokeWidth="1" stroke="#437667" strokeLinejoin="round">
        <path d="M-14 1h27l-5 4h-17Z" fill="#266b60"/>
        <path d="M0 0V-29L-10 -3H0M3 -20L11 -3H3Z" fill="#fffcf2"/>
      </g>
      {Array.from({length:21},(_,i)=>{
        const y=179+i*3.65
        const path=`M${22-i*3} ${y}C100 ${y-27+i*.55},180 ${y+22},270 ${y+1-i*.4}S400 ${y-18-i*1.3},515 ${y-15+i*1.13}`
        return <path key={i} d={path} fill="none" stroke="url(#waveFade)" strokeWidth={i%4===0?1.8:.9} opacity={.28+i*.02}/>
      })}
      {Array.from({length:11},(_,i)=>{
        const y=203+i*4.1
        return <path key={i} d={`M23 ${y}Q143 ${y-30},252 ${y}T515 ${y-20}`} fill="none" stroke="#fffdf2" opacity=".88" strokeWidth="1.3"/>
      })}
    </svg>
  )
}
