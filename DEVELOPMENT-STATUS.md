# SULUBOT in SuluClip: where it stands

SULUBOT V1.0 MAX ULTIMATE, YouTube Live only, 25 December 2026. Branch `feature/sulubot-integration`.

**On the server:** the version with Auto best clips and auto clean (`b8f82f9`). SuluClip's colors on SULUBOT and invited clip makers, below, come with the next update, once the owner approves it.

What the words mean:
- **Tested**: automatic tests, or a real run on a practice copy against a pretend Google.
- **Live-verified**: used with a real YouTube channel. So far only this: the owner connected the real streaming channel, and SULUBOT noticed when the same channel was picked twice. **The bot in a real chat is not live-verified yet.**
- **Blocked**: built, but needs something from the owner before it can be checked.

## Removed

Discord and Twitch are out of SULUBOT: their code, pages, menu items, addresses, sign-ins, commands, tests, tickets, role menus, levels, live notices and the discord.js package. There never were separate containers for them. SuluClip's own clipping of Twitch and Kick streams is unchanged.

**Nothing that was saved is deleted.** The update switches off what was made for Discord or Twitch alone, and leaves the rows and tables. Bot Settings offers the owner to delete the saved sign-ins, tickets and role menus. A copy of the old code is in the git tag `backup/sulubot-multiplatform` and in the backup file outside the repository.

## Built and tested

| Part | How it was tested |
| --- | --- |
| Two channels: yours reads the chat, SULUBOT's own writes in it. Google sign-in by code, keys locked, renewed by themselves | Automatic tests, and the whole wizard in a real browser, against a pretend Google |
| Finds the livestream, joins, leaves, comes back after errors, stops when Google ended the sign-in | Automatic tests. In the rehearsal it joined 71 seconds after going live |
| Moderator check, "Make it a moderator", connection test | Automatic tests and the rehearsal |
| All the default commands that were asked for and some more, own commands, `!addcom` `!editcom` `!delcom`, random answers, cooldowns, roles, export and import | Automatic tests |
| Timers: only while live, only when chat moves, never two in one minute | Automatic tests |
| Spam protection: 10 rules, rehearsal, review list, undo, regulars, blocked people, one-time link permission | Automatic tests |
| Super Chat, Super Sticker, member, milestone and gift events; welcome messages; automations | Automatic tests |
| Giveaways, points, time in chat, song requests | Automatic tests. YouTube's player inside the overlay couldn't be loaded where this was built |
| SuluAI `!ai` and `!translate` | With a stand-in AI, including people trying to trick it. How good the Punjabi is hasn't been judged |
| SuluClip's own look on every SULUBOT page | All 21 pages opened on a computer and a phone, three on a tablet, and searched for leftover black and red. SuluClip's own page changed in one place: the "Best" label on clips, which was red and is orange |
| Clips from chat only for the owner and invited people | Automatic tests, and in the rehearsal: an uninvited moderator was ignored, and after the invite the same command made a clip |
| Auto best clips: SULUBOT says "live", the recording starts, the AI cuts, the three best are marked | Automatic tests, and a rehearsal with a pretend YouTube, a made-up livestream and a stand-in AI: recording began 91 seconds after going live, and clips were cut while it ran. **Not tried with the real YouTube or the real AI** |
| Auto clean: full videos after 15 hours, clips after 24 hours, Keep, each account for itself | Automatic tests with the clock moved forward. Kept, planned, shared and unfinished clips stay, and so does the other account |
| `!clip`, `!clip30/60/90`, `!highlight`, `!mark`, `!lastclip`, `!clipstatus` | Automatic tests on both sides. The cutting itself is SuluClip's and wasn't changed |
| Full-screen dashboard with 21 pages, on a computer and a phone | Opened and used in a real browser. Not on a real iPhone or Android phone |
| 13 kinds of OBS overlay | Opened in a browser, not inside OBS |
| Updating a database of the first version | Tried: commands, points and sign-ins stay |
| Server setup when SULUBOT is there already: backs up first, goes back when the new one fails | Against a pretend Docker, both ways |
| `TEST-SULUBOT.bat` and the other .bat files | With PowerShell on Linux and a pretend Docker, not on Windows |

67 automatic tests pass for the bot, and `tests/test_sulubot.py` passes for SuluClip's side. SuluClip's own tests: 106 of 107 pass. The other one, `test_limits`, needs the speech model, which is missing where this was built; it failed the same way before SULUBOT.

## Blocked: needs the owner

| Part | What is needed |
| --- | --- |
| The bot in a real YouTube chat | The Google client (type TVs and Limited Input devices), and signing in both channels |
| The SULUBOT channel | A second YouTube channel. If it has its own Google account, add that account as a test user too |
| Recording a real YouTube live from the server | One real stream. YouTube often refuses servers like this one; the AutoClip page says so if it does. Then Twitch or Kick at the same time is the way round |
| Deleting spam in real chat | SULUBOT as a moderator |
| GitHub and the server | Approval |
| GitHub's own checks (`.github/workflows/sulubot.yml`) | They run on a pull request; there is none yet |

The real YouTube can differ from the pretend one, so expect small fixes at the first real stream. The part to watch is YouTube's newer way of sending chat as it happens; if it doesn't answer as its documentation says, SULUBOT changes to the older way by itself.

## Known limits

- **YouTube's daily allowance** is 10,000 units. A chat message costs 20, a time out or ban 200. SULUBOT spreads its reading over the hours you stream and stops before the end.
- **7 days.** While the Google project is in testing, both channels have to sign in again every week.
- YouTube tells bots nothing about new subscribers, who is only watching, or which game is played. So there is no subscriber alert, `!watchtime` counts time spent chatting, and `!game` says what you wrote.
- A chat message can have 200 letters.
- Scams and harassment are guessed from the words. A guess can delete or time out if you choose that, but never ban.
- Clips from chat need a running SuluClip recording, or OBS with the bridge.
- With SuluClip on your own computer, OBS can keep about six overlays open at once.
- Live updates use server-sent events, not WebSocket: SuluClip's sign-in check doesn't cover WebSockets.
- The Docker image wasn't built here, because there is no Docker. The first version's image, with the same steps, runs on the server.
- No new Windows installer was made.

## Going back

- **On the server:** the setup goes back by itself when the new one doesn't start. To switch SULUBOT off: `bash scripts/sulubot/remove.sh`. Its data stays.
- **In the code:** the tag `backup/sulubot-multiplatform`. `main` is unchanged.
