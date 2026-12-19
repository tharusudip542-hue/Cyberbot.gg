const $ = id => document.getElementById(id);
const STORE = "cyberbot-dashboard-v3";
let password = "", socket = null, rosterNames = [], rosterReady = false;
function api(path, body = {}) {
  return fetch(path, { method:"POST", headers:{"Content-Type":"application/json","x-dashboard-password":password}, body:JSON.stringify(body) })
    .then(async r => { const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||`Request failed ${r.status}`); return d; });
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function saveSetup(){
  const data={host:$('host').value,port:$('port').value,version:$('version').value,count:$('count').value,autoReconnect:$('autoReconnect').checked,names:[...document.querySelectorAll(".bot-name")].length?[...document.querySelectorAll(".bot-name")].map(x=>x.value.trim()):rosterNames};
  try{localStorage.setItem(STORE,JSON.stringify(data));}catch(_){}
}
function loadSetup(){
  try{const d=JSON.parse(localStorage.getItem(STORE)||"{}");
    for(const k of ["host","port","version","count"])if(d[k]!=null)$(k).value=d[k];
    if(typeof d.autoReconnect==="boolean")$('autoReconnect').checked=d.autoReconnect;
    if(Array.isArray(d.names)&&d.names.length){rosterNames=d.names;rosterReady=false;makeNameFields(d.names);}
  }catch(_){}
}
async function unlock(){
  password=$('password').value;
  try{
    const r=await fetch('/api/state',{headers:{'x-dashboard-password':password}});
    const d=await r.json();if(!r.ok)throw new Error(d.error||'Login failed');
    $('loginPanel').hidden=true;$('dashboard').hidden=false;loadSetup();
    if(d.server?.host){$('host').value=d.server.host;$('port').value=d.server.port;$('version').value=d.server.version;saveSetup();}
    render(d);socket=io({auth:{password}});socket.on('state',render);socket.on('chat',addChat);
  }catch(e){$('loginError').textContent=e.message;}
}
$('loginBtn').onclick=unlock;$('password').addEventListener('keydown',e=>{if(e.key==='Enter')unlock();});
function makeNameFields(existing=[]){
  const n=Number($('count').value);if(!Number.isInteger(n)||n<1||n>5){alert('Choose between 1 and 5 bots');return;}
  const area=$('nameArea');area.innerHTML='';
  for(let i=0;i<n;i++){
    const wrap=document.createElement('div');wrap.className='field';
    const label=document.createElement('label');label.textContent=`BOT SLOT ${String(i+1).padStart(2,'0')}`;
    const input=document.createElement('input');input.className='bot-name';input.maxLength=16;input.value=existing[i]||`CyberBot${i+1}`;input.placeholder='3–16 letters numbers or _';
    input.addEventListener('input',()=>{rosterReady=false;$('connectAll').disabled=true;saveSetup();});
    wrap.append(label,input);area.append(wrap);
  }
  $('showControls').hidden=false;$('connectAll').disabled=true;$('botCount').textContent=`${n} bot slots`;
  if(existing.length===n){rosterNames=existing.slice();}
}
$('makeNames').onclick=()=>{makeNameFields();saveSetup();};
$('showControls').onclick=()=>{
  const names=[...document.querySelectorAll('.bot-name')].map(x=>x.value.trim());
  if(names.length<1||names.some(n=>! /^[A-Za-z0-9_]{3,16}$/.test(n))){alert('Every name must be 3 to 16 letters numbers or underscores');return;}
  if(new Set(names.map(n=>n.toLowerCase())).size!==names.length){alert('Every bot needs a unique name');return;}
  rosterNames=names;rosterReady=true;$('connectAll').disabled=false;saveSetup();
  renderBotNameCards(names.map((name,i)=>({id:`bot-${i+1}`,name,status:'offline',controls:{}})));
};
function renderBotNameCards(list){$('botCount').textContent=`${list.length} bots configured`;$('botCards').innerHTML=list.map(cardHTML).join('');bindCards();}
function cardHTML(b){
  const controls=[["walk","Random walk"],["look","Look around"],["jump","Random jump"],["combat","Fight hostile mobs"],["mine","Mine nearby ores"],["autoGear","Equip sword armor totem"],["autoEat","Eat food automatically"]];
  const status=(b.status||'offline').toLowerCase();
  const inventory=(b.inventory||[]).map(i=>`${esc(i.name.replaceAll('_',' '))} ×${i.count}`).join('  ·  ');
  return `<article class="bot-card"><div class="bot-head"><div><span class="bot-id">${esc(b.id)}</span><h3>${esc(b.name)}</h3></div><span class="mini-status ${esc(status)}">${esc(status)}</span></div>
  <div class="bot-stats"><span>❤ HEALTH<b>${b.health==null?'—':esc(b.health+'/20')}</b></span><span>🍗 FOOD<b>${b.food==null?'—':esc(b.food+'/20')}</b></span><span>COORDS<b>${b.position?`${esc(b.position.x)}, ${esc(b.position.y)}, ${esc(b.position.z)}`:'—'}</b></span></div>
  <div class="toggles">${controls.map(([key,label])=>`<label class="toggle"><span>${label}</span><input type="checkbox" data-bot="${esc(b.id)}" data-control="${key}" ${b.controls?.[key]?'checked':''}><i></i></label>`).join('')}</div>
  <div class="inventory"><b>INVENTORY SNAPSHOT</b><p>${inventory||'No items detected yet'}</p></div>
  ${b.lastError?`<p class="bot-error">${esc(b.lastError)}</p>`:''}
  <div class="bot-actions"><button class="small-primary" data-connect="${esc(b.id)}">Connect</button><button class="small-danger" data-disconnect="${esc(b.id)}">Disconnect</button></div></article>`;
}
function bindCards(){
  document.querySelectorAll('[data-control]').forEach(el=>el.onchange=async()=>{try{await api(`/api/bot/${el.dataset.bot}/control`,{control:el.dataset.control,enabled:el.checked});}catch(e){el.checked=!el.checked;alert(e.message);}});
  document.querySelectorAll('[data-connect]').forEach(el=>el.onclick=async()=>{try{await api(`/api/bot/${el.dataset.connect}/connect`);}catch(e){alert(e.message);}});
  document.querySelectorAll('[data-disconnect]').forEach(el=>el.onclick=async()=>{try{await api(`/api/bot/${el.dataset.disconnect}/disconnect`);}catch(e){alert(e.message);}});
}
function render(s){
  const list=s.bots||[],online=list.filter(b=>b.status==='online').length;
  $('overall').className=`status ${online?'online':list.some(b=>b.status==='connecting')?'connecting':'offline'}`;
  $('overall').innerHTML=`<i></i> ${online}/${list.length} ONLINE`;
  if(list.length){$('botCards').innerHTML=list.map(cardHTML).join('');bindCards();$('botCount').textContent=`${list.length} bots · ${online} online`;
    const target=$('chatTarget').value;$('chatTarget').innerHTML='<option value="all">All online bots</option>'+list.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');$('chatTarget').value=target;}
}
function addChat(item){const box=$('chatLog');if(box.querySelector('.muted'))box.innerHTML='';const p=document.createElement('p');p.className='chat-line';const stamp=document.createElement('span');stamp.className='time';stamp.textContent=`${new Date(item.time).toLocaleTimeString()} · ${item.botName}: `;p.append(stamp,document.createTextNode(item.message));box.prepend(p);while(box.children.length>100)box.lastChild.remove();}
$('connectAll').onclick=async()=>{if(!rosterReady){alert('Confirm the bot names first');return;}try{await api('/api/roster/connect',{host:$('host').value,port:Number($('port').value),version:$('version').value||'auto',names:rosterNames,autoReconnect:$('autoReconnect').checked});saveSetup();}catch(e){alert(e.message);}};
$('disconnectAll').onclick=async()=>{try{await api('/api/disconnect-all');}catch(e){alert(e.message);}};
$('chatForm').onsubmit=async e=>{e.preventDefault();const message=$('chatMessage').value.trim();if(!message)return;try{await api('/api/chat',{message,botId:$('chatTarget').value});$('chatMessage').value='';}catch(err){alert(err.message);}};
for(const id of ['host','port','version','count','autoReconnect']){ $(id).addEventListener('input',saveSetup); $(id).addEventListener('change',saveSetup); }
loadSetup();
