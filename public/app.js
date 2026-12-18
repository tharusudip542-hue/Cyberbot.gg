const $ = id => document.getElementById(id);
let password = "", socket = null, rosterNames = [];
function api(path, body = {}) {
  return fetch(path, { method:"POST", headers:{"Content-Type":"application/json","x-dashboard-password":password}, body:JSON.stringify(body) })
    .then(async r => { const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||`Request failed ${r.status}`); return d; });
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function unlock(){
  password=$("password").value;
  try{
    const r=await fetch("/api/state",{headers:{"x-dashboard-password":password}});
    const d=await r.json(); if(!r.ok) throw new Error(d.error||"Login failed");
    $("loginPanel").hidden=true; $("dashboard").hidden=false; render(d);
    socket=io({auth:{password}});
    socket.on("state",render); socket.on("chat",addChat);
  }catch(e){$("loginError").textContent=e.message;}
}
$("loginBtn").onclick=unlock;
$("password").addEventListener("keydown",e=>{if(e.key==="Enter")unlock();});
let rosterReady = false;
function makeNameFields(){
  const n=Number($("count").value);
  if(!Number.isInteger(n)||n<1||n>15){alert("Choose between 1 and 15 bots.");return;}
  const area=$("nameArea"); area.innerHTML="";
  for(let i=0;i<n;i++){
    const wrap=document.createElement("div"); wrap.className="field";
    const label=document.createElement("label"); label.textContent=`Bot ${i+1} name`;
    const input=document.createElement("input"); input.className="bot-name"; input.maxLength=16; input.value=`CyberBot${i+1}`;
    input.placeholder="3–16 characters";
    wrap.append(label,input); area.append(wrap);
  }
  rosterReady=false;
  $("showControls").hidden=false;
  $("connectAll").disabled=true;
  $("botCards").innerHTML='<div class="empty">Enter and confirm every bot name to reveal its controls.</div>';
  $("botCount").textContent=`${n} names to configure`;
}
$("makeNames").onclick=makeNameFields;
$("showControls").onclick=()=>{
  const inputs=[...document.querySelectorAll(".bot-name")];
  const names=inputs.map(x=>x.value.trim());
  if(names.length<1||names.some(n=>! /^[A-Za-z0-9_]{3,16}$/.test(n))){
    alert("Give every bot a valid name (3–16 letters, numbers or underscores).");return;
  }
  if(new Set(names.map(n=>n.toLowerCase())).size!==names.length){
    alert("Every bot needs a different name.");return;
  }
  rosterNames=names; rosterReady=true; $("connectAll").disabled=false;
  renderBotNameCards(names.map((name,i)=>({id:`bot-${i+1}`,name,status:"not connected",controls:{walk:false,look:false,jump:false,combat:false}})));
};
function renderBotNameCards(list){
  $("botCount").textContent=`${list.length} bots configured`;
  $("botCards").innerHTML=list.map(b=>cardHTML(b)).join("");
  bindCards();
}
function cardHTML(b){
  const controls=[["walk","Random walking"],["look","Look around"],["jump","Random jumping"],["combat","Attack hostile mobs"]];
  const status=(b.status||"offline").toLowerCase();
  return `<article class="bot-card"><div class="bot-head"><div><h3>${esc(b.name)}</h3><span class="bot-id">${esc(b.id)}</span></div><span class="mini-status ${esc(status)}">${esc(status)}</span></div>
  <div class="bot-stats"><span>Health <b>${b.health==null?"—":esc(b.health+"/20")}</b></span><span>Food <b>${b.food==null?"—":esc(b.food+"/20")}</b></span><span>Position <b>${b.position?`${esc(b.position.x)}, ${esc(b.position.y)}, ${esc(b.position.z)}`:"—"}</b></span></div>
  <div class="toggles">${controls.map(([key,label])=>`<label class="toggle"><span>${label}</span><input type="checkbox" data-bot="${esc(b.id)}" data-control="${key}" ${b.controls?.[key]?"checked":""}><i></i></label>`).join("")}</div>
  ${b.lastError?`<p class="bot-error">${esc(b.lastError)}</p>`:""}
  <button class="small-danger" data-disconnect="${esc(b.id)}">Disconnect this bot</button></article>`;
}
function bindCards(){
  document.querySelectorAll("[data-control]").forEach(el=>el.onchange=async()=>{
    try{await api(`/api/bot/${el.dataset.bot}/control`,{control:el.dataset.control,enabled:el.checked});}
    catch(e){el.checked=!el.checked;alert(e.message);}
  });
  document.querySelectorAll("[data-disconnect]").forEach(el=>el.onclick=async()=>{
    try{await api(`/api/bot/${el.dataset.disconnect}/disconnect`);}catch(e){alert(e.message);}
  });
}
function render(s){
  const list=s.bots||[];
  const online=list.filter(b=>b.status==="online").length;
  $("overall").className=`status ${online?"online":list.some(b=>b.status==="connecting")?"connecting":"offline"}`;
  $("overall").innerHTML=`<i></i> ${online}/${list.length} ONLINE`;
  if(list.length){
    $("botCards").innerHTML=list.map(cardHTML).join(""); bindCards();
    $("botCount").textContent=`${list.length} bots • ${online} online`;
    const target=$("chatTarget").value;
    $("chatTarget").innerHTML='<option value="all">All online bots</option>'+list.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("");
    $("chatTarget").value=target;
  }
}
function addChat(item){
  const box=$("chatLog"); if(box.querySelector(".muted"))box.innerHTML="";
  const p=document.createElement("p"); p.className="chat-line";
  const stamp=document.createElement("span"); stamp.className="time"; stamp.textContent=`${new Date(item.time).toLocaleTimeString()} • ${item.botName}: `;
  p.append(stamp,document.createTextNode(item.message)); box.prepend(p);
  while(box.children.length>100)box.lastChild.remove();
}
$("connectAll").onclick=async()=>{
  if(!rosterReady){alert("Set the bot count, enter every name, then confirm names first.");return;}
  const names=rosterNames;
  try{
    await api("/api/roster/connect",{host:$("host").value,port:Number($("port").value),version:$("version").value||"auto",names,autoReconnect:$("autoReconnect").checked});
  }catch(e){alert(e.message);}
};
$("disconnectAll").onclick=async()=>{try{await api("/api/disconnect-all");}catch(e){alert(e.message);}};
$("chatForm").onsubmit=async e=>{
  e.preventDefault(); const message=$("chatMessage").value.trim(); if(!message)return;
  try{await api("/api/chat",{message,botId:$("chatTarget").value});$("chatMessage").value="";}
  catch(err){alert(err.message);}
};
