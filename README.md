# Cyberbot Minecraft Multi-Bot Dashboard

Java Edition Mineflayer dashboard with up to 15 named bot clients, individual random walking, looking, jumping and hostile-mob combat toggles, chat received by bots, and group disconnect.

## Deploy on Render

This repository includes a Dockerfile. Keep Render's Language as Docker and deploy from the repository root. Set:
- `DASHBOARD_PASSWORD`: a strong private password
- `AUTO_RECONNECT`: optional, defaults to true in the app's bot roster form

## Notes and limits

- Use only on servers you own or have permission to test.
- Offline authentication is only accepted by servers configured to allow offline-mode players. It does not bypass Microsoft authentication.
- Start with one or two bots. Fifteen clients can exceed free-host CPU/RAM limits or trigger server limits, and may be disallowed by a server's rules.
- Render free instances sleep after inactivity and do not guarantee 24/7 bot uptime.
- The app's combat feature targets nearby hostile mobs only. It does not target players.
- Chat displays messages received from the Minecraft server by connected bots; server chat formatting may vary.
- Keep the dashboard password private. Do not commit `.env`.
