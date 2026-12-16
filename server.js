require("dotenv").config();

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mineflayer = require("mineflayer");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: "10kb" }));
app.use(express.static("public"));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const PASSWORD = process.env.DASHBOARD_PASSWORD;

let bot = null;
let reconnectTimer = null;
let manualDisconnect = false;
let settings = {
  host: process.env.MC_HOST || "",
  port: Number(process.env.MC_PORT || 25565),
  username: process.env.MC_USERNAME || "CyberTestBot",
  version: process.env.MC_VERSION || "auto",
  autoReconnect: String(process.env.AUTO_RECONNECT || "true").toLowerCase() === "true",
  reconnectDelay: Math.max(3000, Number(process.env.RECONNECT_DELAY_MS || 10000))
};
let state = {
  status: "offline",
  username: settings.username,
  host: settings.host,
  port: settings.port,
  health: null,
  food: null,
  dimension: null,
  position: null,
  lastMessage: "Bot is offline",
  lastError: null,
  connectedAt: null
};

function publicState() {
  return { ...state, settings: { ...settings } };
}
function publish() {
  io.emit("state", publicState());
}
function log(message, type = "info") {
  state.lastMessage = message;
  io.emit("log", { message, type, time: new Date().toISOString() });
  publish();
}
function auth(req, res, next) {
  if (!PASSWORD || PASSWORD === "change-this-to-a-long-random-password") {
    return res.status(503).json({ error: "Set a private DASHBOARD_PASSWORD in .env before using the dashboard." });
  }
  const supplied = req.get("x-dashboard-password") || req.body?.password;
  if (supplied !== PASSWORD) return res.status(401).json({ error: "Incorrect dashboard password." });
  next();
}
function cleanSettings(input) {
  const host = String(input.host || "").trim();
  const username = String(input.username || "").trim();
  const port = Number(input.port || 25565);
  const version = String(input.version || "auto").trim();
  if (!host || host.length > 253) throw new Error("Enter a valid server address.");
  if (!/^[a-zA-Z0-9._:-]+$/.test(host)) throw new Error("Server address contains unsupported characters.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port must be between 1 and 65535.");
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new Error("Java usernames must be 3–16 letters, numbers, or underscores.");
  if (version !== "auto" && !/^[0-9A-Za-z._-]{1,32}$/.test(version)) throw new Error("Invalid Minecraft version.");
  return { ...settings, host, port, username, version };
}
function scheduleReconnect() {
  if (!settings.autoReconnect || manualDisconnect || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!bot && !manualDisconnect) connectBot();
  }, settings.reconnectDelay);
}
function connectBot() {
  if (bot) return;
  if (!settings.host) {
    state.status = "offline";
    state.lastError = "Set the Minecraft server address first.";
    log(state.lastError, "error");
    return;
  }
  manualDisconnect = false;
  state.status = "connecting";
  state.lastError = null;
  state.host = settings.host;
  state.port = settings.port;
  state.username = settings.username;
  log(`Connecting to ${settings.host}:${settings.port} as ${settings.username}...`);
  publish();

  try {
    // Offline authentication is for servers configured to allow offline-mode players.
    // This does not bypass Microsoft authentication on online-mode servers.
    bot = mineflayer.createBot({
      host: settings.host,
      port: settings.port,
      username: settings.username,
      auth: "offline",
      version: settings.version === "auto" ? false : settings.version,
      hideErrors: false
    });

    bot.once("login", () => {
      state.status = "online";
      state.connectedAt = new Date().toISOString();
      state.lastError = null;
      log(`Logged in as ${bot.username}.`, "success");
    });
    bot.on("spawn", () => {
      state.status = "online";
      log("Bot spawned in the world.", "success");
      updateTelemetry();
    });
    bot.on("health", updateTelemetry);
    bot.on("move", updateTelemetry);
    bot.on("messagestr", (message) => {
      io.emit("chat", { message: String(message).slice(0, 500), time: new Date().toISOString() });
    });
    bot.on("kicked", (reason) => {
      state.lastError = `Kicked: ${String(reason).slice(0, 300)}`;
      log(state.lastError, "error");
    });
    bot.on("error", (err) => {
      state.lastError = String(err.message || err).slice(0, 300);
      log(`Bot error: ${state.lastError}`, "error");
    });
    bot.once("end", (reason) => {
      log(`Disconnected${reason ? `: ${reason}` : "."}`, "warning");
      bot = null;
      state.status = "offline";
      state.health = null;
      state.food = null;
      state.position = null;
      publish();
      scheduleReconnect();
    });
  } catch (err) {
    bot = null;
    state.status = "offline";
    state.lastError = String(err.message || err);
    log(`Could not start bot: ${state.lastError}`, "error");
  }
}
function updateTelemetry() {
  if (!bot) return;
  state.health = Number.isFinite(bot.health) ? bot.health : null;
  state.food = Number.isFinite(bot.food) ? bot.food : null;
  state.dimension = bot.game?.dimension || null;
  if (bot.entity?.position) {
    const p = bot.entity.position;
    state.position = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(p.z * 10) / 10 };
  }
  publish();
}
function disconnectBot() {
  manualDisconnect = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (bot) {
    const current = bot;
    bot = null;
    current.quit("Dashboard disconnect");
  }
  state.status = "offline";
  state.health = null;
  state.food = null;
  state.position = null;
  log("Bot disconnected by dashboard.", "warning");
}

app.get("/api/state", auth, (req, res) => res.json(publicState()));
app.post("/api/connect", auth, (req, res) => {
  if (bot) return res.status(409).json({ error: "Bot is already connected or connecting." });
  try { settings = cleanSettings(req.body); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  connectBot();
  res.json({ ok: true, state: publicState() });
});
app.post("/api/disconnect", auth, (req, res) => {
  disconnectBot();
  res.json({ ok: true, state: publicState() });
});
app.post("/api/chat", auth, (req, res) => {
  const message = String(req.body.message || "").trim();
  if (!bot || state.status !== "online") return res.status(409).json({ error: "Bot is not online." });
  if (!message || message.length > 200 || /[\r\n]/.test(message)) return res.status(400).json({ error: "Message must be 1–200 characters on one line." });
  bot.chat(message);
  log(`Sent chat: ${message}`);
  res.json({ ok: true });
});
app.post("/api/reconnect", auth, (req, res) => {
  disconnectBot();
  manualDisconnect = false;
  setTimeout(connectBot, 800);
  res.json({ ok: true });
});
app.get("/health", (req, res) => res.json({ ok: true }));

io.use((socket, next) => {
  if (!PASSWORD || socket.handshake.auth?.password !== PASSWORD) {
    return next(new Error("Unauthorized"));
  }
  next();
});
io.on("connection", (socket) => {
  socket.emit("state", publicState());
});

server.listen(PORT, HOST, () => {
  console.log(`Minecraft bot dashboard running at http://localhost:${PORT}`);
  if (!PASSWORD || PASSWORD === "change-this-to-a-long-random-password") {
    console.warn("WARNING: Set DASHBOARD_PASSWORD in .env before using the dashboard.");
  }
});
