# Cyberbot V4

CyberSMP Mineflayer dashboard with a maximum of **2 bots** and optional OpenRouter-powered chat replies.

## OpenRouter setup

1. Create an API key at https://openrouter.ai/keys.
2. In Render, open your service → Environment.
3. Add `OPENROUTER_API_KEY` with your secret key. Never put this key in GitHub or browser JavaScript.
4. Add `OPENROUTER_MODEL` with `openrouter/free` (or another model slug enabled in your OpenRouter account).
5. Add `AI_CHAT_ENABLED` = `true` and optionally `AI_COOLDOWN_MS` = `10000`.
6. Save changes and redeploy.

The bot replies only when a player addresses its exact bot name or uses `!ai <message>` / `!bot <message>`. This prevents chat spam. Example: `CyberBot1 hello` or `!ai what are you doing?`.

AI chat uses OpenRouter's Chat Completions API. The key is read only by the server. Set a spending limit on the OpenRouter key. `openrouter/free` availability and rate limits depend on OpenRouter's current model/provider availability.

## Notes

- Maximum roster size is 2.
- Offline-mode Minecraft usernames are used as before.
- This version adds AI conversation only. It does not yet give the AI unrestricted control of movement, mining, trading, stash building, or combat. Existing manual automation toggles remain separate.
- Start with one bot on Render's free instance to check memory and connection stability.
