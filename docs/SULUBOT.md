# SULUBOT

**Your stream. Your chat. Your bot.** A chatbot for YouTube Live, inside SuluClip, made by HXPPY. It works like Nightbot, with its own code and look. YouTube only: no Discord, no Twitch. It is off until you set it up; without it SuluClip works as before. What is tested and what isn't: [DEVELOPMENT-STATUS.md](../DEVELOPMENT-STATUS.md).

## Set up

**On the server.** Run `scripts/sulubot/add-to-server.sh` as root: it makes a backup, gets this branch and runs the setup below. With the code already in SuluClip's folder, only:

    bash SETUP-SULUBOT-VPS.sh

It checks memory and disk, says what it will do and waits for your yes. It makes its own keys, starts five small containers, opens no port and leaves Nginx alone. SuluClip restarts once (about 20 seconds), and only when it isn't recording or making anything. Running it again updates SULUBOT: it backs up the bot's database first, and goes back by itself when the new one doesn't start.

**On a Windows computer.** Run `SETUP-SULUBOT.bat`, then `START-SULUBOT.bat`, then close SuluClip and open it again. This needs Docker Desktop; the setup asks before installing it. `TEST-SULUBOT.bat` says whether every part runs. The bot only works while that computer is on, so for a bot that is always there, use the server.

## Connect YouTube

Open SuluClip, **SULUBOT**, **YouTube Connections**. It leads you through five steps:

1. **Google project** (once). On console.cloud.google.com: make a project, switch on **YouTube Data API v3**, add yourself as a test user, and make a client of the type **TVs and Limited Input devices**.
2. **Your streaming channel.** Paste the Client ID and Client secret, press Connect, and type the short code on google.com/device. The bot uses this sign-in to find your livestream and read its chat.
3. **The SULUBOT channel.** A second YouTube channel, called SULUBOT, on the same Google account or another one. The bot writes and moderates with it, so viewers see SULUBOT's name. The same Google project is used; there is nothing to paste. On Google's page pick SULUBOT, not the channel you stream on; if Google shows no list, make SULUBOT with another Google account and add that email as a test user. No second channel yet? Press **Use my own channel**: the bot then writes under your own name until you change it.
4. **Join Channel.** One press. From then on it joins every livestream by itself, within 90 seconds. **Leave Channel** stops it at once.
5. **Moderator.** In YouTube Studio: Settings, Community, Moderators, and paste SULUBOT's channel link. Or press **Make it a moderator** while you are live. Without this it can write, but not delete or time out.

**Test the connection** asks YouTube for real and writes nothing in chat.

Paste keys only into that page, never into a chat or a file. They are stored locked and never shown again. SULUBOT never sees your Google password.

- **7 days.** While the Google project is in "Testing", Google ends each sign-in after 7 days, and you connect again. Publishing the project under Audience stops that; Google then shows a warning page when you sign in, until it has checked the app.
- **Daily allowance.** Google gives each project 10,000 units a day. Reading costs 5 a look, a message or delete 20, a time out or ban 200. SULUBOT counts them, spreads them over the hours you stream (Bot Settings), leaves out timers and welcomes when little is left, and stops before the end. Google can raise it on request.

## Commands

| Who | Commands |
| --- | --- |
| Everyone | `!hello` `!help` `!commands` `!ping` `!youtube` `!uptime` `!title` `!joke` `!8ball` `!hug` `!quote` `!roll` `!coinflip` `!lurk` `!unlurk` `!points` `!watchtime` `!leaderboard` `!give` `!gamble` `!giveaway` `!join` `!lastclip` |
| Everyone, once you wrote the answer | `!instagram` `!socials` `!game` `!rules` `!setup` `!pc` `!sens` |
| Everyone, once switched on | `!ai` `!translate` `!sr` `!song` `!songlist` |
| Moderators (you can change this) | `!clip` `!clip30` `!clip60` `!clip90` `!highlight` `!mark` `!clipstatus` |
| Moderators only | `!addcom` `!editcom` `!delcom` `!regular` `!permit` `!addquote` `!skipsong` `!game NAME` |

    !addcom !discount {user}, use my code HXPPY
    !addcom -ul=mod -cd=30 !raidmsg Welcome everyone!
    !editcom !discount New text
    !delcom !discount

A command without anything true to say stays quiet. Your own command of the same name wins, except over the ones that do something, such as `!clip`. Custom Commands can be exported to a file and imported again; a list from Nightbot's API works too, except commands that use `urlfetch` or `eval`.

**Who can clip.** Only you and the people you invite: on the AutoClip page under "People who can make clips", or in chat with `!invite @name` and `!uninvite @name`. Only the owner can invite. Someone shows up in the list once they have written in your chat.

**Clips from chat need a running SuluClip recording.** SULUBOT can't clip a stream that nobody is recording. If you use OBS's replay buffer, the OBS bridge can save that instead.

**Auto best clips.** Switch it on at the top of the AutoClip page and join your channel. When you go live, SuluClip records by itself and the AI cuts the best moments. The list under the switch says what is missing: the AI, the speech model, YouTube, or room on the server. Private streams can't be recorded.

**Auto clean.** Switched on, it deletes full videos after 15 hours and clips after 24 hours, for good. You can pick other times. Press Keep on a clip and it stays.

**Nothing is shared by itself.** A finished clip waits on the AutoClip page. When you approve it, it gets a link that works without signing in and ends after 30 days. Declining, or taking it back later, ends the link at once.

## Spam protection

It is off at first. Switch on **Rehearsal** to see what it would do without doing it. Each rule can write down, ask you first, delete, warn, time out or ban. Scams and harassment are guessed from the words, so those two can never ban. What the bot isn't sure about waits under **Waiting for you**. Time outs and bans can be undone there.

## OBS

**Overlays:** make one on the OBS Overlays page and add its address in OBS as a Browser source. Anyone with the address can see that overlay, so switch it off there if it leaks. With SuluClip on your own computer (an address that starts with http://), OBS can keep about six overlays open at once; on a server with https there is no such limit.

**Song player:** plays the requests with YouTube's own player. The list only moves while this overlay is open.

**Bridge:** lets chat save your replay buffer.
1. In OBS: Tools, WebSocket Server Settings, switch it on, set a password.
2. On the OBS Overlays page press **Make a bridge key**.
3. Run `OBS-BRIDGE.bat` on the computer OBS runs on and answer three questions.

The bridge calls out from your computer. Never open OBS's port 4455 to the internet. Starting and stopping your stream works only if you allowed it when you made the key, and only for the owner. The address, key and OBS password are kept in your own Windows user folder (`%APPDATA%\SuluBot`), as plain text; `python integrations\obs\bridge.py --forget` deletes them.

## Look after it (server)

| To | Run |
| --- | --- |
| Back up | `bash BACKUP.sh` (keeps the newest 14) |
| Put a backup back | `bash RESTORE.sh <file>` (saves what is there first) |
| Update after new code | `bash UPDATE.sh` (goes back by itself if the new one doesn't start) |
| Switch off and undo | `bash scripts/sulubot/remove.sh` (its data stays) |

A backup only works together with `SULUBOT_KEY` from `.env`. Without that key YouTube has to be connected again. Keep a copy somewhere safe, apart from the backups.

**Coming from the version with Discord and Twitch:** the update keeps everything. Commands and timers that were made for those alone are switched off, their saved sign-ins are no longer used, and Bot Settings offers to delete them.

## How it fits together

- `services/sulubot` is its own program with its own PostgreSQL and Redis. SuluClip's database is never opened by it.
- The browser talks only to SuluClip, which passes requests on as the signed-in person. Each SuluClip account has its own workspace.
- SuluClip and SULUBOT sign every message to each other (HMAC-SHA256, valid 60 seconds, usable once).
- YouTube is used only through its official Data API, with Google's own sign-in.
- Chat text is only ever text: it can't run anything on the server, and the AI has no tools, keys or settings within reach.
- The containers have memory and processor limits and a low turn at the processor, so making videos comes first.

In `services/sulubot/src`: `core` (chat engine, web address, settings), `youtube`, `commands`, `moderation`, `timers`, `giveaways`, `loyalty`, `ai`, `automation`, `clip-events`, `overlays`, `security`, `database`, and `apps` (the three programs that start them).

## Work on it

    cd services/sulubot && pnpm install && pnpm generate && pnpm check
    pnpm test

The tests want PostgreSQL on port 55432 with an empty database `sulubot_test`, and Redis on 56379. They empty that database, and refuse to run on one whose name does not end in `_test`. YouTube is played by a stand-in (`test/google.ts`). SuluClip's side: `python tests/test_sulubot.py`.
