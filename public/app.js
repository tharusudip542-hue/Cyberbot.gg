const $ = (id) => document.getElementById(id);
let password = "";
let socket = null;

function api(path, body = {}) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-dashboard-password": password },
    body: JSON.stringify(body)
  }).then(async r => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  });
}
function addLog(item) {
  const box = $("logs");
  if (box.querySelector(".muted")) box.innerHTML = "";
  const el = document.createElement("div");
  el.className = `log-entry ${item.type || ""}`;
  const time = new Date(item.time || Date.now()).toLocaleTimeString();
  const stamp = document.createElement("span");
  stamp.className = "time"; stamp.textContent = time;
  el.append(stamp, document.createTextNode(item.message));
  box.prepend(el);
  while (box.children.length > 60) box.lastChild.remove();
}
function addChat(item) {
  const box = $("chatLog");
  if (box.querySelector(".muted")) box.innerHTML = "";
  const el = document.createElement("div");
  el.className = "chat-entry";
  const stamp = document.createElement("span");
  stamp.className = "time"; stamp.textContent = new Date(item.time).toLocaleTimeString();
  el.append(stamp, document.createTextNode(item.message));
  box.prepend(el);
  while (box.children.length > 50) box.lastChild.remove();
}
function render(s) {
  const status = $("status");
  status.className = `status ${s.status}`;
  status.innerHTML = `<span></span>${String(s.status).toUpperCase()}`;
  $("health").textContent = s.health == null ? "—" : `${s.health}/20`;
  $("food").textContent = s.food == null ? "—" : `${s.food}/20`;
  $("dimension").textContent = s.dimension || "—";
  $("position").textContent = s.position ? `${s.position.x}, ${s.position.y}, ${s.position.z}` : "—";
  $("serverName").textContent = s.host ? `${s.host}:${s.port}` : "Not configured";
  $("lastEvent").textContent = s.lastError || s.lastMessage || "—";
  if (s.settings) {
    $("host").value = s.settings.host || "";
    $("port").value = s.settings.port || 25565;
    $("username").value = s.settings.username || "CyberTestBot";
    $("version").value = s.settings.version || "auto";
    $("reconnect").checked = !!s.settings.autoReconnect;
  }
}
async function unlock() {
  password = $("password").value;
  try {
    const r = await fetch("/api/state", { headers: { "x-dashboard-password": password } });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Login failed");
    $("authPanel").hidden = true;
    $("app").hidden = false;
    render(data);
    socket = io({ auth: { password } });
    socket.on("state", render);
    socket.on("log", addLog);
    socket.on("chat", addChat);
  } catch (e) { $("authError").textContent = e.message; }
}
$("loginBtn").addEventListener("click", unlock);
$("password").addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });

function getSettings() {
  return {
    host: $("host").value,
    port: Number($("port").value),
    username: $("username").value,
    version: $("version").value || "auto",
    autoReconnect: $("reconnect").checked
  };
}
$("connectBtn").addEventListener("click", async () => {
  try { await api("/api/connect", getSettings()); addLog({ message: "Join request sent", type: "info" }); }
  catch (e) { addLog({ message: e.message, type: "error" }); }
});
$("disconnectBtn").addEventListener("click", async () => {
  try { await api("/api/disconnect"); }
  catch (e) { addLog({ message: e.message, type: "error" }); }
});
$("reconnectBtn").addEventListener("click", async () => {
  try { await api("/api/reconnect"); }
  catch (e) { addLog({ message: e.message, type: "error" }); }
});
$("chatForm").addEventListener("submit", async e => {
  e.preventDefault();
  const message = $("chatMessage").value.trim();
  if (!message) return;
  try { await api("/api/chat", { message }); $("chatMessage").value = ""; }
  catch (err) { addLog({ message: err.message, type: "error" }); }
});
