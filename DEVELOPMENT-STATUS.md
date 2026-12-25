# SuluBot in SuluClip: where it stands

SuluBot V1.0, 25 December 2026. Branch `feature/sulubot-integration`, made from `a034a87`. Not pushed, not merged, not on the server.

What the words mean:
- **Tested**: automatic tests or a real run on a practice copy.
- **Live-verified**: used with a real platform account or on the real server. **Nothing is live-verified yet.**
- **Blocked**: built, but needs something from the owner before it can be checked.
- **Not built**: doesn't exist. The app doesn't pretend it does.

## Built and tested

| Part | How it was tested |
| --- | --- |
| The service (API, bot, jobs), database and migrations | 46 automatic tests with a real PostgreSQL and Redis; started from an empty database |
| Signed link between SuluClip and SuluBot | Changed, repeated, old and unsigned requests are refused |
| Each account sees only its own things; roles for helpers | Automatic tests on both sides |
| Commands, moderation, timers, giveaways, points, levels, automations | Automatic tests |
| Clip from chat, start to finish | Practice stream: a moderator typed `!clip30`, SuluClip cut a real 1080x1920 clip in 54 seconds, it waited for approval, the link opened without signing in and stopped working when declined. Speech and AI answers were stand-ins |
| AI replies (`!ai`), highlight detection | Tested with a stand-in AI, including people trying to trick it. How good the Punjabi is depends on your AI and hasn't been judged |
| All 23 dashboard pages, computer and phone size | Opened and used in a real browser |
| OBS overlays: chat, alerts, leaderboard, countdown | Opened in a browser, not inside OBS |
| OBS bridge | Against a pretend OBS: saves a replay, refuses to start a stream without permission, stops when its key is switched off |
| Server scripts (set up, back up, restore, update, remove) | Against a pretend Docker; the backup and restore used a real PostgreSQL |
| SuluClip's own tests | 103 of 104 pass. `test_limits` can't run where this was built because the speech model is missing; it fails the same way without SuluBot |

## Blocked: needs the owner

| Part | What is needed |
| --- | --- |
| Discord: chat, tickets, reaction roles, announcements | A bot token |
| Twitch: chat, moderation, follow, sub, cheer and raid alerts | A Client ID, then a sign-in |
| YouTube: chat, moderation, member and Super Chat alerts | A Google client, then a sign-in |
| Running on the server | Approval, then `SETUP-SULUBOT-VPS.sh` |
| GitHub checks (`.github/workflows/sulubot.yml`) | Approval to push. They have never run |

All three connections have automatic tests against pretend versions of Discord, Twitch and YouTube. For Discord that covers chat, moderation, tickets and reaction roles. The real ones can still differ, so expect small fixes when the real ones are connected.

## Built, but not run

- **The Docker image.** There is no Docker where this was built. Its steps were done by hand in a clean folder, and the result started.
- **The Windows .bat files.** Checked with PowerShell on Linux against a pretend Docker, never on Windows.
- **The updated Windows installer.** SuluClip's installer packs everything in the repository, so the next release includes SuluBot's files. No new installer was made.

## Not built

- A separate Windows app (Tauri), tray icon and desktop notifications. SuluClip's own window shows the SuluBot section.
- Alerts for new YouTube subscribers, and for donation services.
- Kick chat.
- Browser tests kept in the repository. The page checks were done by hand with scripts.

## Different from the brief, on purpose

- **Server-sent events, not WebSocket**, for live updates. SuluClip's sign-in check doesn't cover WebSockets, so using them would have left a gap.
- **One package**, not many small ones. It still runs as three separate programs.
- **Clips from chat need a running recording**, as the brief asks: SuluBot never claims it can clip a stream nobody recorded.

## Known limits

- YouTube's daily allowance can run out on a long stream. SuluBot slows down as it gets low.
- While a Google project is in testing, YouTube has to be connected again every 7 days.
- About 700 MB of memory for the three programs, plus the database and Redis.
- The page showed 1 of 4 new chat lines once, just after a cold start. It didn't happen again in 4 cold starts and more than 50 other tries, so the cause isn't certain. The drawing was changed to not depend on the browser's frame timing.
- The separate "38-section SULUBOT specification" was never received. This follows the 21-section brief.
- The copy of SuluClip on the laptop wasn't looked at; the work is based on GitHub.

## Going back

- **Before merging:** nothing to do. The `main` branch is unchanged.
- **On the server:** `bash scripts/sulubot/remove.sh`. SuluBot's data stays, and the old `.env` is kept as `.env.before-sulubot-...`.
- **In the code:** SuluClip's own files changed by about 50 lines. Without `SULUBOT_URL` in `.env`, SuluBot is off.
