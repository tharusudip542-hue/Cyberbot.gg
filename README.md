# Cyberbot Dashboard V3

A Minecraft Java bot dashboard built with Node.js, Express, Socket.IO and Mineflayer.

## V3 features
- Maximum 5 offline-mode bots.
- Save server address, port, version, bot names and bot count in the browser until changed.
- Connect/disconnect all bots or one bot at a time.
- Random pathfinder walking, looking, jumping and hostile-mob combat (players are never selected as targets).
- Equip available swords/axes, armor and a totem in the offhand when enabled.
- Auto-eat food from the bot inventory when hunger is low.
- Optional nearby ore mining when the bot has access to the area and a suitable pickaxe.
- Per-bot inventory snapshot and incoming chat feed.
- Cyberpunk RGB Minecraft-inspired interface with MadeBySudip watermark.

## Deploy on Render
1. Upload/replace the project files in your GitHub repository.
2. Keep the existing Render web service. It should redeploy from the GitHub commit.
3. Keep your `DASHBOARD_PASSWORD` environment variable. Never publish it in GitHub.
4. Open the existing Render URL and log in.

The service uses the included Dockerfile. No separate build command is required.

## Notes
- This project uses offline authentication for servers configured to allow offline/cracked clients. Only use it on servers you own or have permission to test.
- Browser storage remembers setup on that same browser/device. Clearing site data or using another browser removes that saved setup.
- Bots can only use items actually present in their inventories. A totem is equipped only if the bot has one.
- Ore mining is limited to nearby listed ore blocks and depends on the bot having a pickaxe and permission to break blocks.
- Random walking uses pathfinding, so fences, claims, protected regions, server lag and inaccessible terrain can stop movement.
- Five bots may exceed free-hosting memory/CPU limits. Start with one or two and increase only if the host and server handle it.
- Free hosting may sleep. Aternos may also stop an inactive server; this dashboard cannot guarantee 24/7 uptime.
