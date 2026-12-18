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
const MAX_BOTS = 15;
const HOSTILE = new Set([
  "zombie", "husk", "drowned", "skeleton", "stray", "wither_skeleton",
  "creeper", "spider", "cave_spider", "witch", "enderman", "slime",
  "magma_cube", "phantom", "pillager", "vindicator", "evoker", "ravager",
  "vex", "hoglin", "zoglin", "piglin_brute", " blaze", "ghast",
  "guardian", "elder_guardian", "silverfish", "endermite", "warden"
].map(x => x.trim()));

const bots = new Map();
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
    controls: { ...b.controls }, lastMessage: b.lastMessage, lastError: b.lastError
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
}
function removeBot(id, reason = "Disconnected") {
  const b = bots.get(id);
  if (!b) return;
  b.manualStop = true;
  stopBehavior(b);
  const old = b.bot;
  b.bot = null;
  b.status = "offline";
  if (old) { try { old.quit(reason); } catch (_) {} }
  say(b, reason, "warning");
}
function runBehavior(b) {
  if (!b.bot || b.status !== "online") return;
  const bot = b.bot;
  const c = b.controls;
  if (c.look) {
    const yaw = (Math.random() * Math.PI * 2) - Math.PI;
    const pitch = (Math.random() - 0.5) * 0.55;
    bot.look(yaw, pitch, true).catch(() => {});
  }
  if (c.walk) {
    const directions = ["forward", "back", "left", "right"];
    const chosen = directions[Math.floor(Math.random() * directions.length)];
    for (const d of directions) bot.setControlState(d, d === chosen);
    bot.setControlState("sprint", Math.random() > 0.55);
  } else {
    for (const d of ["forward", "back", "left", "right", "sprint"]) bot.setControlState(d, false);
  }
  if (c.jump) bot.setControlState("jump", Math.random() > 0.45);
  else bot.setControlState("jump", false);

  if (c.combat && bot.entity) {
    const target = bot.nearestEntity(e =>
      e.type === "mob" && HOSTILE.has(String(e.name || "").toLowerCase()) &&
      e.position && bot.entity.position.distanceTo(e.position) < 16
    );
    if (target) {
      try {
        bot.pathfinder.setGoal(new goals.GoalFollow(target, 2), true);
        if (bot.entity.position.distanceTo(target.position) < 4 && Date.now() - b.lastAttack > 850) {
          b.lastAttack = Date.now();
          bot.attack(target);
        }
      } catch (_) {}
    } else {
      bot.pathfinder.setGoal(null);
    }
  } else if (bot.pathfinder) {
    bot.pathfinder.setGoal(null);
  }
  publish();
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
      try { bot.pathfinder.setMovements(new Movements(bot)); } catch (_) {}
      say(b, "Spawned in the world.", "success");
      if (!b.behaviorTimer) b.behaviorTimer = setInterval(() => runBehavior(b), 1100);
      publish();
    });
    bot.on("messagestr", message => {
      io.emit("chat", { botId: b.id, botName: b.name, message: String(message).slice(0, 500), time: new Date().toISOString() });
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
      controls: { walk: false, look: false, jump: false, combat: false },
      behaviorTimer: null, reconnectTimer: null, manualStop: false, lastAttack: 0, lastMessage: "Waiting to connect", lastError: null };
    bots.set(b.id, b);
  });
  publish();
  for (const b of bots.values()) setTimeout(() => connectOne(b), [...bots.values()].indexOf(b) * 1400);
  res.json({ ok: true, state: snapshot() });
});
app.post("/api/bot/:id/control", auth, (req, res) => {
  const b = bots.get(req.params.id);
  if (!b) return res.status(404).json({ error: "Bot not found." });
  const allowed = ["walk", "look", "jump", "combat"];
  const key = String(req.body.control || "");
  if (!allowed.includes(key) || typeof req.body.enabled !== "boolean")
    return res.status(400).json({ error: "Invalid control setting." });
  b.controls[key] = req.body.enabled;
  if (key === "combat" && !req.body.enabled && b.bot?.pathfinder) b.bot.pathfinder.setGoal(null);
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
server.listen(PORT, HOST, () => console.log(`Minecraft bot dashboard listening on ${PORT}`));
