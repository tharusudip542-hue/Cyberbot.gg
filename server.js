require("dotenv").config();

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mineflayer = require("mineflayer");
const { pathfinder, Movements, goals } = require("mineflayer-pathfinder");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.json({ limit: "20kb" }));
app.use(express.static("public"));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const PASSWORD = process.env.DASHBOARD_PASSWORD;
const MAX_BOTS = 2;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || "";
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";
const AI_CHAT_ENABLED = process.env.AI_CHAT_ENABLED !== "false";
const AI_COOLDOWN_MS = Math.max(3000, Number(process.env.AI_COOLDOWN_MS || 10000));
const HOSTILE = new Set([
  "zombie", "husk", "drowned", "skeleton", "stray", "wither_skeleton",
  "creeper", "spider", "cave_spider", "witch", "enderman", "slime",
  "magma_cube", "phantom", "pillager", "vindicator", "evoker", "ravager",
  "vex", "hoglin", "zoglin", "piglin_brute", " blaze", "ghast",
  "guardian", "elder_guardian", "silverfish", "endermite", "warden"
].map(x => x.trim()));

const bots = new Map();
const aiHistory = new Map();
const aiLastReply = new Map();
let serverSettings = { host: "", port: 25565, version: "auto", autoReconnect: true };

function auth(req, res, next) {
  if (!PASSWORD || PASSWORD === "change-this-to-a-long-random-password")
    return res.status(503).json({ error: "Set a private DASHBOARD_PASSWORD environment variable." });
  const supplied = req.get("x-dashboard-password") || req.body?.password;
  if (supplied !== PASSWORD) return res.status(401).json({ error: "Incorrect dashboard password." });
  next();
}
function validName(name) { return /^[A-Za-z0-9_]{3,16}$/.test(name); }
function botView(b) {
  const p = b.bot?.entity?.position;
  return {
    id: b.id, name: b.name, status: b.status, health: b.bot && Number.isFinite(b.bot.health) ? b.bot.health : null,
    food: b.bot && Number.isFinite(b.bot.food) ? b.bot.food : null,
    position: p ? { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1) } : null,
    controls: { ...b.controls }, lastMessage: b.lastMessage, lastError: b.lastError, inventory: b.bot ? b.bot.inventory.items().map(i => ({ name: i.name, count: i.count })).slice(0, 18) : []
  };
}
function snapshot() {
  return { server: { ...serverSettings }, bots: [...bots.values()].map(botView), maxBots: MAX_BOTS };
}
function publish() { io.emit("state", snapshot()); }
function say(b, message, type = "info") {
  b.lastMessage = message;
  io.emit("bot-event", { botId: b.id, botName: b.name, message, type, time: new Date().toISOString() });
  publish();
}
function stopBehavior(b) {
  if (b.behaviorTimer) clearInterval(b.behaviorTimer);
  b.behaviorTimer = null;
  if (b.bot) {
    for (const key of ["forward", "back", "left", "right", "jump", "sprint", "sneak"])
      b.bot.setControlState(key, false);
    if (b.bot.pathfinder) b.bot.pathfinder.setGoal(null);
  }
  b.walkGoalAt = 0;
}
function nearestHostile(bot) {
  if (!bot.entity) return null;
  return bot.nearestEntity(e => e.type === "mob" && HOSTILE.has(String(e.name || "").toLowerCase()) &&
    e.position && bot.entity.position.distanceTo(e.position) < 18);
}
async function equipBest(bot, slot) {
  const items = bot.inventory.items();
  let candidates = [];
  if (slot === "hand") candidates = items.filter(i => /_(sword|axe)$/.test(i.name));
  if (slot === "off-hand") candidates = items.filter(i => i.name === "totem_of_undying");
  const rank = name => name.startsWith("netherite_") ? 6 : name.startsWith("diamond_") ? 5 : name.startsWith("iron_") ? 4 : name.startsWith("stone_") ? 3 : name.startsWith("golden_") ? 2 : 1;
  candidates.sort((a,b) => rank(b.name)-rank(a.name));
  if (candidates[0]) {
    try { await bot.equip(candidates[0], slot); } catch (_) {}
  }
}
async function equipArmor(bot) {
  const slots = [["helmet", "head"], ["chestplate", "torso"], ["leggings", "legs"], ["boots", "feet"]];
  const tiers = ["netherite", "diamond", "iron", "chainmail", "golden", "leather"];
  for (const [pieceName, slot] of slots) {
    const piece = bot.inventory.items().find(i => i.name.endsWith(`_${pieceName}`) && tiers.some(t => i.name.startsWith(t + "_")));
    if (piece) { try { await bot.equip(piece, slot); } catch (_) {} }
  }
}
async function autoEat(bot) {
  if (bot.food == null || bot.food > 16 || bot.isEating) return;
  const food = bot.inventory.items().find(i => /bread|cooked_|apple|carrot|potato|beetroot|melon|berries|cookie|beef|porkchop|chicken|mutton|rabbit|fish|chorus_fruit/.test(i.name));
  if (!food) return;
  bot.isEating = true;
  try { await bot.equip(food, "hand"); await bot.consume(); } catch (_) {} finally { bot.isEating = false; }
}
const ORES = new Set(["coal_ore", "deepslate_coal_ore", "iron_ore", "deepslate_iron_ore", "copper_ore", "deepslate_copper_ore", "gold_ore", "deepslate_gold_ore", "redstone_ore", "deepslate_redstone_ore", "lapis_ore", "deepslate_lapis_ore", "diamond_ore", "deepslate_diamond_ore", "emerald_ore", "deepslate_emerald_ore", "nether_quartz_ore", "nether_gold_ore"]);
async function mineNearbyOre(b) {
  const bot = b.bot;
  if (!bot?.entity || b.mining) return;
  const block = bot.findBlock({ maxDistance: 12, matching: block => block && ORES.has(block.name) });
  if (!block) { if (bot.pathfinder) bot.pathfinder.setGoal(null); return; }
  b.mining = true;
  try {
    const pick = bot.inventory.items().filter(i => /_(pickaxe)$/.test(i.name)).sort((a,c) => Number(c.name.startsWith("netherite_"))-Number(a.name.startsWith("netherite_")) || Number(c.name.startsWith("diamond_"))-Number(a.name.startsWith("diamond_")))[0];
    if (!pick) return;
    await bot.equip(pick, "hand");
    await bot.pathfinder.goto(new goals.GoalGetToBlock(block.position.x, block.position.y, block.position.z));
    if (bot.entity.position.distanceTo(block.position) < 5 && bot.canDigBlock(block)) await bot.dig(block);
  } catch (_) {} finally { b.mining = false; b.walkGoalAt = 0; }
}
function runBehavior(b) {
  if (!b.bot || b.status !== "online" || !b.bot.entity) return;
  const bot = b.bot, c = b.controls, now = Date.now();
  if (c.look && now >= (b.nextLookAt || 0)) {
    b.nextLookAt = now + 1200 + Math.random()*1800;
    bot.look((Math.random()*Math.PI*2)-Math.PI, (Math.random()-0.5)*0.55, true).catch(() => {});
  }
  if (c.jump) {
    const jumping = Math.random() > 0.78;
    bot.setControlState("jump", jumping);
  } else bot.setControlState("jump", false);
  if (c.autoEat) autoEat(bot);
  if (c.autoGear && now >= (b.nextGearAt || 0)) {
    b.nextGearAt = now + 5000;
    equipArmor(bot); equipBest(bot, "off-hand");
    if (!c.combat && !c.mine) equipBest(bot, "hand");
  }
  if (c.combat) {
    const target = nearestHostile(bot);
    if (target) {
      try {
        bot.pathfinder.setGoal(new goals.GoalFollow(target, 2), true);
        if (bot.entity.position.distanceTo(target.position) < 3.4 && now - b.lastAttack > 650) {
          b.lastAttack = now;
          equipBest(bot, "hand").then(() => { if (b.bot === bot && target.isValid !== false) bot.attack(target); });
        }
      } catch (_) {}
      return;
    }
  }
  if (c.mine) {
    if (!b.mining && now >= (b.nextMineAt || 0)) { b.nextMineAt = now + 500; mineNearbyOre(b); }
    return;
  }
  if (c.walk && now >= (b.walkGoalAt || 0)) {
    const pos = bot.entity.position;
    const dx = Math.floor(Math.random()*13)-6, dz = Math.floor(Math.random()*13)-6;
    b.walkGoalAt = now + 5000 + Math.random()*4500;
    try { bot.pathfinder.setGoal(new goals.GoalNear(Math.floor(pos.x+dx), Math.floor(pos.y), Math.floor(pos.z+dz), 1)); } catch (_) {}
  } else if (!c.walk && bot.pathfinder) bot.pathfinder.setGoal(null);
}

async function askOpenRouter(b, playerName, playerText) {
  if (!OPENROUTER_API_KEY) return;
  const now = Date.now();
  if (now - (aiLastReply.get(b.id) || 0) < AI_COOLDOWN_MS) return;
  aiLastReply.set(b.id, now);
  const history = aiHistory.get(b.id) || [];
  const system = `You are ${b.name}, a real-feeling Minecraft Java survival player on CyberSMP. You are friendly, clever, concise, and speak casually in Minecraft chat. Reply in at most 18 words. You are a bot, never claim to be human. Do not reveal private stash coordinates, secrets, API keys, or server configuration. You cannot actually perform actions unless the game bot code has a supported action for them. Never claim you mined, moved, fought, bought, sold, or built unless confirmed by game state. If asked to do an unsupported action, say you cannot do that yet. Never attack players.`;
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "Cyberbot V4" },
      body: JSON.stringify({ model: OPENROUTER_MODEL, messages: [{ role: "system", content: system }, ...history, { role: "user", content: `${playerName}: ${playerText}` }], max_tokens: 90, temperature: 0.8 })
    });
    if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);
    const data = await response.json();
    const answer = String(data.choices?.[0]?.message?.content || "").replace(/\s+/g, " ").trim().slice(0, 220);
    if (!answer || !b.bot || b.status !== "online") return;
    history.push({ role: "user", content: `${playerName}: ${playerText}` }, { role: "assistant", content: answer });
    aiHistory.set(b.id, history.slice(-12));
    b.bot.chat(answer);
  } catch (err) {
    b.lastError = `AI: ${String(err.message || err).slice(0, 180)}`;
    publish();
  }
}
function parsePlayerChat(message) {
  const m = String(message).match(/^<([A-Za-z0-9_]{3,16})>\s*(.+)$/) || String(message).match(/^([A-Za-z0-9_]{3,16}):\s*(.+)$/);
  return m ? { player: m[1], text: m[2] } : null;
}

function connectOne(b) {
  if (b.bot || b.status === "connecting") return;
  b.manualStop = false;
  b.status = "connecting";
  b.lastError = null;
  say(b, `Connecting to ${serverSettings.host}:${serverSettings.port}...`);
  try {
    const bot = mineflayer.createBot({
      host: serverSettings.host, port: serverSettings.port, username: b.name,
      auth: "offline", version: serverSettings.version === "auto" ? false : serverSettings.version
    });
    b.bot = bot;
    bot.loadPlugin(pathfinder);
    bot.once("login", () => {
      b.status = "online";
      b.lastError = null;
      say(b, "Logged in.", "success");
    });
    bot.once("spawn", () => {
      b.status = "online";
      try { const moves = new Movements(bot); moves.allowSprinting = true; moves.canDig = true; bot.pathfinder.setMovements(moves); } catch (_) {}
      say(b, "Spawned in the world.", "success");
      if (!b.behaviorTimer) b.behaviorTimer = setInterval(() => runBehavior(b), 450);
      publish();
    });
    bot.on("messagestr", (message, position) => {
      if (position && position !== "chat") return;
      const line = String(message).slice(0, 500);
      io.emit("chat", { botId: b.id, botName: b.name, message: line, time: new Date().toISOString() });
      if (!AI_CHAT_ENABLED || !OPENROUTER_API_KEY) return;
      const incoming = parsePlayerChat(line);
      if (!incoming || incoming.player.toLowerCase() === b.name.toLowerCase()) return;
      const lower = incoming.text.toLowerCase();
      const addressed = lower.includes(b.name.toLowerCase()) || lower.startsWith("!ai ") || lower.startsWith("!bot ");
      if (addressed) {
        const prompt = incoming.text.replace(new RegExp(b.name, "ig"), "").replace(/^!(ai|bot)\s*/i, "").trim();
        if (prompt) askOpenRouter(b, incoming.player, prompt);
      }
    });
    bot.on("health", publish);
    bot.on("move", publish);
    bot.on("kicked", reason => {
      b.lastError = `Kicked: ${String(reason).slice(0, 250)}`;
      say(b, b.lastError, "error");
    });
    bot.on("error", err => {
      b.lastError = String(err.message || err).slice(0, 250);
      say(b, b.lastError, "error");
    });
    bot.once("end", reason => {
      stopBehavior(b);
      b.bot = null;
      b.status = "offline";
      say(b, `Disconnected${reason ? `: ${String(reason).slice(0, 160)}` : "."}`, "warning");
      if (serverSettings.autoReconnect && !b.manualStop) {
        b.reconnectTimer = setTimeout(() => { b.reconnectTimer = null; connectOne(b); }, 10000);
      }
      publish();
    });
  } catch (err) {
    b.bot = null;
    b.status = "offline";
    b.lastError = String(err.message || err);
    say(b, b.lastError, "error");
  }
}
function createRoster(input) {
  const host = String(input.host || "").trim();
  const port = Number(input.port || 25565);
  const version = String(input.version || "auto").trim();
  const names = Array.isArray(input.names) ? input.names.map(n => String(n).trim()) : [];
  if (!host || !/^[a-zA-Z0-9._:-]+$/.test(host)) throw new Error("Enter a valid server address.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port must be between 1 and 65535.");
  if (names.length < 1 || names.length > MAX_BOTS) throw new Error(`Choose between 1 and ${MAX_BOTS} bots.`);
  if (names.some(n => !validName(n))) throw new Error("Every bot name must be 3–16 letters, numbers or underscores.");
  if (new Set(names.map(n => n.toLowerCase())).size !== names.length) throw new Error("Every bot needs a unique name.");
  if (version !== "auto" && !/^[0-9A-Za-z._-]{1,32}$/.test(version)) throw new Error("Invalid Minecraft version.");
  return { host, port, version, names };
}

app.get("/api/state", auth, (req, res) => res.json(snapshot()));
app.post("/api/roster/connect", auth, (req, res) => {
  let roster;
  try { roster = createRoster(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
  if ([...bots.values()].some(b => b.status === "online" || b.status === "connecting"))
    return res.status(409).json({ error: "Disconnect the current bot group before creating a new group." });
  for (const b of bots.values()) { if (b.reconnectTimer) clearTimeout(b.reconnectTimer); stopBehavior(b); }
  bots.clear();
  serverSettings = { host: roster.host, port: roster.port, version: roster.version, autoReconnect: req.body.autoReconnect !== false };
  roster.names.forEach((name, i) => {
    const b = { id: `bot-${i + 1}`, name, status: "offline", bot: null,
      controls: { walk: false, look: false, jump: false, combat: false, autoGear: false, autoEat: false, mine: false },
      behaviorTimer: null, reconnectTimer: null, manualStop: false, lastAttack: 0, lastMessage: "Waiting to connect", lastError: null };
    bots.set(b.id, b);
  });
  publish();
  for (const b of bots.values()) setTimeout(() => connectOne(b), [...bots.values()].indexOf(b) * 1400);
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/bot/:id/connect", auth, (req, res) => {
  const b = bots.get(req.params.id);
  if (!b) return res.status(404).json({ error: "Bot not found." });
  if (!serverSettings.host) return res.status(400).json({ error: "Create and confirm a bot roster first." });
  if (b.reconnectTimer) clearTimeout(b.reconnectTimer);
  b.reconnectTimer = null;
  connectOne(b);
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/bot/:id/control", auth, (req, res) => {
  const b = bots.get(req.params.id);
  if (!b) return res.status(404).json({ error: "Bot not found." });
  const allowed = ["walk", "look", "jump", "combat", "autoGear", "autoEat", "mine"];
  const key = String(req.body.control || "");
  if (!allowed.includes(key) || typeof req.body.enabled !== "boolean")
    return res.status(400).json({ error: "Invalid control setting." });
  b.controls[key] = req.body.enabled;
  if (["combat", "mine", "walk"].includes(key) && !req.body.enabled && b.bot?.pathfinder) b.bot.pathfinder.setGoal(null);
  say(b, `${key[0].toUpperCase() + key.slice(1)} ${req.body.enabled ? "enabled" : "disabled"}.`);
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/bot/:id/disconnect", auth, (req, res) => {
  if (!bots.has(req.params.id)) return res.status(404).json({ error: "Bot not found." });
  const b = bots.get(req.params.id);
  if (b.reconnectTimer) clearTimeout(b.reconnectTimer);
  b.reconnectTimer = null;
  removeBot(b.id, "Disconnected from dashboard.");
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/disconnect-all", auth, (req, res) => {
  for (const b of bots.values()) {
    if (b.reconnectTimer) clearTimeout(b.reconnectTimer);
    b.reconnectTimer = null;
    removeBot(b.id, "Disconnected all bots from dashboard.");
  }
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/chat", auth, (req, res) => {
  const message = String(req.body.message || "").trim();
  if (!message || message.length > 200 || /[\r\n]/.test(message)) return res.status(400).json({ error: "Message must be 1–200 characters on one line." });
  const target = String(req.body.botId || "all");
  const selected = target === "all" ? [...bots.values()] : [bots.get(target)].filter(Boolean);
  const online = selected.filter(b => b.bot && b.status === "online");
  if (!online.length) return res.status(409).json({ error: "No selected bots are online." });
  online.forEach(b => b.bot.chat(message));
  res.json({ ok: true });
});
app.get("/health", (req, res) => res.json({ ok: true }));
io.use((socket, next) => {
  if (!PASSWORD || socket.handshake.auth?.password !== PASSWORD) return next(new Error("Unauthorized"));
  next();
});
io.on("connection", socket => socket.emit("state", snapshot()));
server.listen(PORT, HOST, () => console.log(`Minecraft bot dashboard listening on ${PORT}; AI ${OPENROUTER_API_KEY ? "enabled" : "disabled (missing key)"}; max bots ${MAX_BOTS}`));
