// Local UI preview only. No API calls, storage or file access.
const icons = {
 chat:'<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8m-8 4h5"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1"/>',
 folder:'<path d="M2 6q0-2 2-2h6l2.5 3H20q2 0 2 2v9q0 2-2 2H4q-2 0-2-2Z"/><path d="M2 10h20"/>',
 globe:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M3 12h18"/>',
 check:'<rect x="5" y="4.5" width="14" height="17" rx="1.8"/><rect x="9" y="2" width="6" height="5" rx="1" fill="var(--card)"/><path d="m9 14 2 2 4-5"/>',
 history:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-3v5l3 2"/>',
 clip:'<path d="m20 11-8.7 8.7A5.8 5.8 0 0 1 3.1 11.5l9.4-9.1a4 4 0 0 1 5.7 5.6l-9.4 9.1a2 2 0 0 1-2.8-2.8l8.5-8.1"/>',
 at:'<circle cx="12" cy="12" r="4"/><path d="M16 8v6a2.5 2.5 0 0 0 5 0v-2a9 9 0 1 0-4.5 8"/>',
 up:'<path stroke-width="2.5" d="M12 20V4m-7 7 7-7 7 7"/>',
 right:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 route:'<path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3Z" fill="#ffda66"/><path d="M8 3v15l8 3V6Z" fill="#fff5db"/>',
 list:'<rect x="4" y="4" width="16" height="18" rx="1.4" fill="#badbcd"/><rect x="9" y="2" width="6" height="5" rx="1" fill="#fffcf3"/><path d="M8 11h8m-8 4h8m-8 3h4"/>',
 cards:'<path d="m8 5 11-2 3 15-11 2Z" fill="#ffda66"/><path d="m5 3 12 3-4 16-12-3Z" fill="#ff9079"/><path d="m7 8 6 1.5m-7 2 5 1.5"/>',
 date:'<rect x="3" y="5" width="18" height="16" rx="1.6" fill="#fffcf3"/><path d="M3 10V5h18v5Z" fill="#bca8eb"/><path d="M7 3v4m10-4v4M8 14h1m4 0h2m-7 3h1"/>'
};
const $ = s => document.querySelector(s);
function drawIcons(root) {
  root.querySelectorAll('[data-i]').forEach(i => {
    i.setAttribute('aria-hidden','true');
    i.innerHTML = '<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">' + icons[i.dataset.i] + '</svg>';
  });
}

const pages = {
  schedule:['递签日程',[
    ['list','05.10　整理申请资料','核对出行日期和资助信息','已完成'],
    ['calendar','05.13　准备在读证明','检查原件和译文是否一致','待办'],
    ['date','05.17　递签候选时间','南京 · 上午 10:00，模拟时段，尚未预约','待确认'],
    ['route','07.15　计划出发','南京 → 伦敦 · 14 天','计划中']
  ]],
  files:['申请材料',[
    ['folder','护照信息页.pdf','身份材料 · 1 页','已整理'],
    ['folder','在读证明.pdf','学业材料 · 2 页','待核对'],
    ['folder','资助说明.docx','资金材料 · 第二版','待核对'],
    ['folder','申请信息草稿.pdf','申请表 · 第一版','已整理']
  ]],
  research:['调研与攻略',[
    ['globe','英国标准访客签证办理流程','GOV.UK · 申请步骤与时间窗口','官方指南'],
    ['globe','南京递签地点与开放时间','VFS Global · 签证申请中心','服务机构'],
    ['list','研究生中英文在读证明怎么办？','学校办事指南 · 打印地点与流程','学校官网'],
    ['cards','学生自费和父母资助有哪些区别？','小红书攻略截图 · 示例摘录','待核实']
  ]],
  review:['材料预审',[
    ['cards','资金来源前后不一致','申请信息草稿中写的是自费，资助说明中写的是父母资助。','待确认'],
    ['list','在读证明的英文译文','目前材料库中只有中文版，需核对是否另有英文版。','待核对'],
    ['check','姓名与出生日期一致','护照信息页、申请信息草稿','已核对']
  ]]
};
const panels = {
  agents:['选择智能体',[
    ['chat','个人助理','了解你的计划，协调团队共同处理'],
    ['globe','调研员','查询官方政策，核实社区攻略与出处'],
    ['folder','文档管家','分类文件，提取关键信息，管理版本'],
    ['check','预审员','交叉核对材料，找出遗漏和矛盾']
  ]],
  history:['历史对话 · 示例',[
    ['chat','英国旅游签证准备','今天 · 协作群聊'],
    ['chat','南京递签时间怎么选？','昨天 · 个人助理'],
    ['chat','核对父母资助材料','5 月 8 日 · 预审员']
  ]],
  profile:['申请人档案',[
    ['route','英国旅游签证','示例申请 · 南京 · 在读研究生'],
    ['calendar','7 月 15 日出发','旅行 14 天 · 父母资助'],
    ['chat','提醒偏好','仅提醒临近的日程和需要确认的问题']
  ]],
  upload:['添加附件','可在这里添加申请文件、照片或攻略截图。当前仅预览界面，不会读取或上传文件。'],
  send:['对话预览','此版本暂未连接智能体，消息不会发送。关闭后可以继续编辑。']
};
const threads = [
  ['我想暑假去英国玩两周，材料都放进来了，先帮我看看缺什么？',
    ['folder','文档管家','找到了 4 份材料。申请草稿里写的是自费，资助说明中写的是父母出资。'],
    ['globe','调研员','如果父母提供资助，英国官方材料指南建议说明资助内容、资助能力和你们的关系。'],
    ['check','预审员','这两种资金来源目前对不上。在读证明也只看到中文版本。'],
    ['chat','个人助理','先确认一件事就好。这趟旅行是父母全额承担，还是你也会出一部分？']],
  ['我计划 5 月 13 日拿齐材料，14 日上午有课，哪天递签合适？',
    ['calendar','个人助理','示例日历里有三个候选时段。12 日你还没备齐材料，14 日上午和课程冲突。'],
    ['chat','个人助理','可以优先考虑 5 月 17 日上午 10 点。这个时间还没预约，实际余位需要在官方预约页面确认。']],
  ['父母资助的材料里，有什么需要先核实的吗？',
    ['folder','文档管家','申请信息草稿第 1 版和资助说明第 2 版中的付款人不一致。'],
    ['check','预审员','建议先确认最终的费用分担方式，然后核对草稿中对应的金额和付款人。原始文件已保留。']]
];
function previewThread(index) {
  const [question,...messages]=threads[index];
  $('#thread').innerHTML='<div class="thread-head">示例对话 · 英国旅游签证<a href="#chat">新对话</a></div>'+
    '<p class="question">'+question+'</p>'+
    messages.map(([icon,agent,reply])=>'<div class="response"><i data-i="'+icon+'"></i><p><b>'+agent+'</b>'+reply+'</p></div>').join('');
  drawIcons($('#thread'));
}
function rows(items, selectable=false) {
  const tag = selectable ? 'button' : 'div';
  return items.map(([icon,name,info,state]) =>
    '<'+tag+' class="row"><i data-i="'+icon+'"></i><div><b>'+name+'</b><small>'+info+'</small></div>'+
    (state ? '<span class="'+(state.startsWith('待')?'flag':'')+'">'+state+'</span>' : '')+
    '</'+tag+'>').join('');
}
function render() {
  const key=location.hash.slice(1);
  const reading=/^thread-[0-2]$/.test(key);
  $('#chat').classList.toggle('reading',reading);
  $('#thread').hidden=!reading;
  if(reading) previewThread(Number(key.slice(-1)));
  const page = Object.hasOwn(pages,key) ? pages[key] : null;
  document.querySelectorAll('nav a').forEach(a => {
    if(a.hash==='#'+(page?key:'chat')) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  $('#chat').hidden=Boolean(page);
  $('#workspace').hidden=!page;
  if(page) {
    $('#pageTitle').textContent=page[0];
    $('#pageContent').innerHTML=rows(page[1]);
    drawIcons($('#pageContent'));
  }
  window.scrollTo(0,0);
}
const dialog=$('dialog');
document.querySelectorAll('[data-panel]').forEach(btn=>btn.onclick=()=>{
  const name=btn.dataset.panel;
  const [title,content]=panels[name];
  $('#panelTitle').textContent=title;
  $('#panelBody').dataset.name=name;
  $('#panelBody').innerHTML=Array.isArray(content) ? rows(content,['agents','history'].includes(name)) : '<p>'+content+'</p>';
  drawIcons($('#panelBody'));
  dialog.showModal();
});
$('#close').onclick=()=>dialog.close();
dialog.onclick=event=>{
  if(event.target===dialog) dialog.close();
  const agent=event.target.closest('button.row');
  if(agent) {
    if($('#panelBody').dataset.name==='history'){
      location.hash='thread-'+Array.from(agent.parentElement.children).indexOf(agent);
      dialog.close();
      return;
    }
    $('#agents span').textContent=agent.querySelector('b').textContent;
    dialog.close();
    $('#message').focus();
  }
};
$('#search').onclick=event=>{
  const button=event.currentTarget;
  button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
};
document.querySelectorAll('[data-prompt]').forEach(button=>button.onclick=()=>{
  $('#message').value=button.dataset.prompt;
  $('#message').focus();
});
drawIcons(document);
window.addEventListener('hashchange',render);
render();
