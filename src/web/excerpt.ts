// 保留原文的连续片段，优先匹配引用所在段落的数字、专名和短语。
export function excerpt(raw:string,context:string,title:string){
  let source=raw.replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/g,'$1')
    .replace(/^#{1,6}\s+|\*\*/gm,'').replace(/\s*\n\s*/g,'\n').trim()
  const lines=source.split('\n')
  // 网页常在文章标题之前夹入按钮、分享计数、导航或播放器。
  const headline=title.split(' - ')[0].trim()
  const at=lines.slice(0,65).findIndex(line=>line===title||line===headline)
  if(at>=0&&at<lines.length-1&&lines.slice(0,at).every(l=>l.length<120)){
    let i=at+1
    while(i<lines.length-1&&(lines[i]===headline||lines[i]===title||/^(问AI\s*·|播放全文$|已订阅$|分享至$|字号[:：]?)|^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}$/.test(lines[i])))i++
    source=lines.slice(i).join('\n')
  }
  // 新闻网页常把导航、作者和时间写在正文前面。只在有明确正文段落时跳过这些短行。
  const intro=source.slice(0,400).match(/^(?:[^。！？\n]{1,38}\n){2,}(?=[^\n]{24})/)
  if(intro&&!/\d[%亿万]|[。？！]/.test(intro[0]))source=source.slice(intro[0].length)
  if(source.length<=360)return source
  const normalize=(s:string)=>s.replace(/(?<=\d)[,，](?=\d)/g,'').toLowerCase()
  const query=normalize(context)
  const tokens=new Set(query.match(/\d+(?:\.\d+)?%?|[a-z]{4,}/g)??[])
  for(const m of query.matchAll(/(?=([\p{Script=Han}]{4}))/gu)){
    tokens.add(m[1])
    if(tokens.size>180)break
  }
  let best=0,score=0
  if(tokens.size)for(let i=0;i<source.length;i+=140){
    const part=normalize(source.slice(i,i+300))
    let points=0
    for(const token of tokens)if(part.includes(token))points+=/\d/.test(token)&&token.length>2?3:1
    if(points>score){best=i;score=points}
  }
  const prefix=source.slice(Math.max(0,best-80),best)
  const start=best-(prefix.match(/[^。！？\n]*$/)?.[0].length??0)
  const rest=source.slice(best+300,best+380)
  const end=Math.min(source.length,best+300+(rest.match(/^[^。！？\n]*[。！？\n]/)?.[0].length??0))
  return (start?'…':'')+source.slice(start,end).trim()+(end<source.length?'…':'')
}
