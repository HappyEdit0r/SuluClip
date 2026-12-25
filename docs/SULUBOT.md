# SuluBot

One chatbot for YouTube, Twitch and Discord, inside SuluClip. It is off until you set it up; without it SuluClip works as before. What is tested and what isn't: [DEVELOPMENT-STATUS.md](../DEVELOPMENT-STATUS.md).

## Set up

**On the server.** Run `scripts/sulubot/add-to-server.sh` as root: it makes a backup, gets this branch and runs the setup below. With the code already in SuluClip's folder, only:

    bash SETUP-SULUBOT-VPS.sh

It checks memory and disk, says what it will do and waits for your yes. It makes its own keys, starts five small containers, opens no port and leaves Nginx alone. SuluClip restarts once (about 20 seconds), and only when it isn't recording or making anything.

**On a Windows computer.** Run `SETUP-SULUBOT.bat`, then `START-SULUBOT.bat`, then close SuluClip and open it again. This needs Docker Desktop; the setup asks before installing it. The bot only works while that computer is on, so for a bot that is always there, use the server.

SuluBot then appears in SuluClip's menu. Open **Connections**.

## Connect the platforms

You make these keys yourself, on each platform's own website. They are free. Paste them only into the Connections page, never into a chat or a file. They are stored locked and are never shown again.

| | Where | What to choose | What to paste |
| --- | --- | --- | --- |
| Discord | discord.com/developers/applications | New Application, Bot, switch on **Message Content Intent** | Bot token |
| Twitch | dev.twitch.tv/console/apps | Redirect `http://localhost`, category Chat Bot, client type **Public** | Client ID |
| YouTube | console.cloud.google.com | Switch on YouTube Data API v3; client type **TVs and Limited Input devices**; add yourself as a test user | Client ID and secret |

For Twitch and YouTube you then get a short code to type on their website. SuluBot never sees your password. While a Google project is in testing, Google ends the sign-in after 7 days, and you connect again.

YouTube gives each project a daily allowance. SuluBot counts what it uses, checks chat less often when little is left, and shows the count on the Connections page. On a long stream it can run out; Google can raise it on request.

## Commands

| Who | Commands |
| --- | --- |
| Moderators (you can change this) | `!clip` `!clip 45` `!clip30` `!clip60` `!clip90` `!highlight` `!mark` `!clipstatus` |
| Everyone | `!lastclip` `!clips` `!topclip` `!points` `!leaderboard` `!give @name 50` `!commands` |
| Everyone, once AI replies are switched on | `!ai your question` |

Write your own on the Command builder page.

**Clips from chat need a running SuluClip recording.** SuluBot can't clip a stream that nobody is recording. If you use OBS's replay buffer, the OBS bridge can save that instead.

**Nothing is shared by itself.** A finished clip waits on the AutoClip page. When you approve it, it gets a link that works without signing in and ends after 30 days. Declining, or taking it back later, ends the link at once.

## OBS

**Overlays:** make one on the OBS overlays page and add its address in OBS as a Browser source. Anyone with the address can see that overlay, so switch it off there if it leaks.

**Bridge:** lets chat save your replay buffer.
1. In OBS: Tools, WebSocket Server Settings, switch it on, set a password.
2. On the OBS overlays page press **Make a bridge key**.
3. Run `OBS-BRIDGE.bat` on the computer OBS runs on and answer three questions.

The bridge calls out from your computer. Never open OBS's port 4455 to the internet. Starting and stopping your stream works only if you allowed it when you made the key, and only for the owner. The address, key and OBS password are kept in your own Windows user folder (`%APPDATA%\SuluBot`), as plain text; `python integrations\obs\bridge.py --forget` deletes them.

## Look after it (server)

| To | Run |
| --- | --- |
| Back up | `bash BACKUP.sh` (keeps the newest 14) |
| Put a backup back | `bash RESTORE.sh <file>` (saves what is there first) |
| Update after new code | `bash UPDATE.sh` (goes back by itself if the new one doesn't start) |
| Switch off and undo | `bash scripts/sulubot/remove.sh` (its data stays) |

A backup only works together with `SULUBOT_KEY` from `.env`. Without that key the platforms have to be connected again. Keep a copy somewhere safe, apart from the backups.

## How it fits together

- `services/sulubot` is its own program with its own PostgreSQL and Redis. SuluClip's database is never opened by it.
- The browser talks only to SuluClip, which passes requests on as the signed-in person. Each SuluClip account has its own workspace.
- SuluClip and SuluBot sign every message to each other (HMAC-SHA256, valid 60 seconds, usable once).
- Chat text is only ever text: it can't run anything on the server, and the AI has no tools, keys or settings within reach.
- The containers have memory and processor limits and a low turn at the processor, so making videos comes first.

## Work on it

    cd services/sulubot && pnpm install && pnpm generate && pnpm check
    pnpm test

The tests want PostgreSQL on port 55432 with an empty database `sulubot_test`, and Redis on 56379. They empty that database, and refuse to run on one whose name does not end in `_test`. SuluClip's side: `python tests/test_sulubot.py`.
