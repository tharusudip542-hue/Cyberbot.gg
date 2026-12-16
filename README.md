# Minecraft Bot Dashboard

A small self-hostable dashboard for a Java Edition Minecraft test bot using [Mineflayer](https://github.com/PrismarineJS/mineflayer).

## Features

- Join and leave a Java server from a browser dashboard
- Offline-mode username authentication
- Automatic reconnect after an unexpected disconnect
- Health, food, dimension and position telemetry
- Send chat messages as the bot
- Password-protected dashboard API

## Important notes

- **Only connect to servers you own or have permission to test.**
- `auth: "offline"` does not bypass Microsoft authentication. The Minecraft server must permit offline-mode players (`online-mode=false`) or the connection will be rejected.
- Aternos servers may sleep or stop when empty, and hosting the bot elsewhere does not guarantee that an Aternos server stays online. Follow the host's rules; do not use the bot to evade AFK or anti-bot policies.
- GitHub stores the source code; it does not run the bot 24/7. Use a VPS or another always-on Node.js host for continuous operation.
- Keep the dashboard private. Use HTTPS and a strong password if exposing it to the internet. Do not commit `.env`.

## Run locally

1. Install Node.js 20 or newer.
2. Extract this project and open a terminal in its folder.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Copy `.env.example` to `.env`.
5. Edit `.env` and set a long, private `DASHBOARD_PASSWORD`.
6. Start the dashboard:

   ```bash
   npm start
   ```

7. Open `http://localhost:3000` and enter the dashboard password.
8. Enter your Minecraft server address, port, and bot username, then press **Join server**.

On Android, you can run it in a Node.js environment such as Termux, but an always-on VPS is more reliable for 24/7 use.

## Deploying

Deploy this folder to a Node.js VPS or a persistent Node.js service:

- Build/install command: `npm install`
- Start command: `npm start`
- Runtime: Node.js 20+
- Set environment variable `DASHBOARD_PASSWORD` to a strong secret.
- Optional variables: `PORT`, `HOST`, `MC_HOST`, `MC_PORT`, `MC_USERNAME`, `MC_VERSION`, `AUTO_RECONNECT`, `RECONNECT_DELAY_MS`.

Use a provider that supports persistent background processes and WebSockets. Do not use a serverless/static-only host for the bot process.

## GitHub

Create a new empty GitHub repository, then run these commands inside this project folder:

```bash
git init
git add .
git commit -m "Initial Minecraft bot dashboard"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

Never add `.env`, access tokens, or passwords to GitHub.

## Compatibility

Mineflayer's `version: false` asks the library to detect the server version automatically. If a very new or unusual server version is not supported by the installed Mineflayer/protocol packages, update dependencies or select a supported version. The dashboard reports connection errors in the activity log.
