/* The SULUBOT section of the dashboard. Loaded before the main page script and uses its helpers ($, esc, api, send, toast, ask, S).
   Everything goes to /api/sulubot/..., which SuluClip passes on: this file never sees a platform's keys. */
"use strict";
const SB = (() => {
  const PAGES = [["overview", "Overview", "◉"], ["chat", "Live chat", "✉"], ["youtube", "YouTube bot", "▶"], ["twitch", "Twitch bot", "◈"], ["discord", "Discord bot", "◆"], ["ai", "AI assistant", "✦"],
    ["commands", "Commands", "!"], ["builder", "Command builder", "✎"], ["moderation", "Moderation", "⛨"], ["timers", "Timers", "◷"], ["giveaways", "Giveaways", "★"], ["points", "SuluPoints", "●"],
    ["clips", "AutoClip", "✂"], ["alerts", "Stream alerts", "♪"], ["overlays", "OBS overlays", "▣"], ["automations", "Automations", "⚡"], ["tickets", "Tickets", "☰"], ["roles", "Reaction roles", "☺"],
    ["notify", "Live notices", "⚑"], ["analytics", "Analytics", "▤"], ["connections", "Connections", "⛓"], ["logs", "Bot logs", "≡"], ["settings", "Bot settings", "⚙"]];
  const NAME = {youtube: "YouTube", twitch: "Twitch", discord: "Discord"}, COLOR = {youtube: "#FF0000", twitch: "#9146FF", discord: "#5865F2"}, P = Object.keys(NAME);
  const ROLE = {everyone: "Everyone", subscriber: "Subscribers and up", vip: "VIPs and up", moderator: "Moderators and up", owner: "Only you"}, ACT = {off: "Off", log: "Only write it down", delete: "Delete it", warn: "Delete and warn", timeout: "Delete and time out", ban: "Delete and ban"};
  const EVENT = {follow: "New follower", sub: "New subscriber", gift: "Gifted subs", cheer: "Bits", superchat: "Super Chat", member: "New member", raid: "Raid", online: "You go live", offline: "The stream ends"};
  const st = {page: "overview", ws: "", me: null, set: null, on: null, es: null, chat: [], only: "", open: false, draft: null};
  const has = p => st.me?.perms.includes(p), root = () => document.querySelector("#sbot"), q = s => root()?.querySelector(s);
  const url = (p, extra = "") => `/api/sulubot/v1/${p}` + (st.ws || extra ? "?" + [st.ws ? "ws=" + encodeURIComponent(st.ws) : "", extra].filter(Boolean).join("&") : "");
  const get = (p, x) => api(url(p, x)), put = (p, b) => send(url(p), b, "PUT"), post = (p, b) => send(url(p), b), del = p => api(url(p), {method: "DELETE"});
  const when = t => new Date(t).toLocaleString([], {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"});
  const dot = p => p ? `<i class="sb-p" style="background:${COLOR[p] || "#FF8B33"}" title="${NAME[p] || "SuluClip"}"></i>` : `<i class="sb-p" title="SuluClip"></i>`;

  // ---- small building blocks
  const card = (title, help, body, foot = "") => `<section class="sb-card">${title ? `<h3>${title}</h3>` : ""}${help ? `<p class="sb-help">${help}</p>` : ""}${body}${foot ? `<div class="sb-foot">${foot}</div>` : ""}</section>`;
  const btn = (act, label, kind = "", data = "") => `<button type="button" class="sb-btn ${kind}" data-sb="${act}" ${data}>${label}</button>`;
  const empty = t => `<div class="sb-empty">${t}</div>`;
  /* A field: [key, label, type, options, help]. Types: text, area, num, check, sel, plats, lines */
  function field([k, label, type = "text", o, help], v) {
    const h = help ? `<small>${help}</small>` : "";
    if (type === "check") return `<label class="sb-sw"><input type="checkbox" data-f="${k}" data-t="check" ${v ? "checked" : ""}><i></i><span>${label}${h}</span></label>`;
    if (type === "plats") return `<div class="sb-f"><span>${label}</span><div class="sb-chips" data-f="${k}" data-t="plats">${(o || P).map(p => `<label><input type="checkbox" value="${p}" ${(v || []).includes(p) ? "checked" : ""}>${dot(p)}${NAME[p]}</label>`).join("")}</div>${h}</div>`;
    const inp = type === "sel" ? `<select data-f="${k}" data-t="sel">${Object.entries(o).map(([a, b]) => `<option value="${esc(a)}" ${String(v) === a ? "selected" : ""}>${esc(b)}</option>`).join("")}</select>`
      : type === "area" || type === "lines" ? `<textarea data-f="${k}" data-t="${type}" rows="${o || 3}">${esc(type === "lines" ? (v || []).join("\n") : v ?? "")}</textarea>`
      : `<input data-f="${k}" data-t="${type}" type="${type === "num" ? "number" : "text"}" value="${esc(v ?? "")}" ${o ? `min="${o[0]}" max="${o[1]}"` : ""}>`;
    return `<label class="sb-f"><span>${label}</span>${inp}${h}</label>`;
  }
  const fields = (list, v) => `<div class="sb-fields">${list.map(f => field(f, v[f[0]])).join("")}</div>`;
  function read(box) {
    const out = {};
    box.querySelectorAll("[data-f]").forEach(e => { const t = e.dataset.t; out[e.dataset.f] = t === "check" ? e.checked : t === "num" ? Number(e.value) : t === "plats" ? [...e.querySelectorAll("input:checked")].map(x => x.value) : t === "lines" ? e.value.split("\n").map(x => x.trim()).filter(Boolean) : e.value; });
    return out;
  }
  const form = (section, title, help, list, perm = "bot") => card(title, help, `<div data-section="${section}">${fields(list, st.set[section])}</div>`, has(perm) ? btn("saveset", "Save", "main", `data-s="${section}"`) : "");
  const list = (rows, row, none) => rows.length ? `<div class="sb-list">${rows.map(row).join("")}</div>` : empty(none);

  // ---- lists that can be added to
  const LISTS = {
    commands: {perm: "bot", one: "command", blank: {name: "", reply: "", aliases: [], role: "everyone", cooldown: 5, userCooldown: 10, platforms: [], enabled: true},
      f: [["name", "Name (without !)"], ["reply", "Answer", "area", 3, "You can use {user} {touser} {args} {1} {count} {points} and {random:one|two}"], ["aliases", "Other names, one per line", "lines", 2], ["role", "Who may use it", "sel", ROLE], ["cooldown", "Seconds between uses", "num", [0, 3600]], ["userCooldown", "Seconds per person", "num", [0, 3600]], ["platforms", "Only on (none ticked: everywhere)", "plats"], ["enabled", "On", "check"]],
      row: c => `<b>!${esc(c.name)}</b><span>${esc(c.reply)}</span><em>${c.uses} uses${c.enabled ? "" : " · off"}</em>`, none: "No commands yet. Add your first one, or start from an example in the Command builder."},
    timers: {perm: "bot", one: "timer", blank: {name: "", messages: [], everyMin: 15, minLines: 5, platforms: ["youtube", "twitch"], enabled: true},
      f: [["name", "Name"], ["messages", "Messages, one per line. They take turns.", "lines", 4], ["everyMin", "Every how many minutes", "num", [2, 1440]], ["minLines", "Only after this many new chat messages", "num", [0, 1000], "So the bot doesn't talk to an empty chat."], ["platforms", "Where", "plats"], ["enabled", "On", "check"]],
      row: t => `<b>${esc(t.name)}</b><span>${esc(t.messages[0] || "")}${t.messages.length > 1 ? ` (+${t.messages.length - 1})` : ""}</span><em>every ${t.everyMin} min${t.enabled ? "" : " · off"}</em>`, none: "No timers yet. A timer posts a message now and then, such as your Discord link."},
  };
  const editor = (k, v) => { const L = LISTS[k]; return card(v.id ? `Change this ${L.one}` : `New ${L.one}`, "", `<div data-edit="${k}" data-id="${v.id || ""}">${fields(L.f, v)}</div>`, btn("saverow", "Save", "main", `data-k="${k}"`) + btn("cancel", "Cancel") + (v.id ? btn("delrow", "Delete", "bad", `data-k="${k}" data-id="${v.id}"`) : "")); };
  async function listPage(k, head = "") {
    const L = LISTS[k], rows = await get(k); st.rows = rows;
    return head + (st.draft?.k === k ? editor(k, st.draft.v) : "") + card("", "", list(rows, r => `<button type="button" class="sb-row" data-sb="edit" data-k="${k}" data-id="${r.id}">${L.row(r)}</button>`, L.none), has(L.perm) ? btn("new", `New ${L.one}`, "main", `data-k="${k}"`) : "");
  }

  // ---- the pages
  const chart = (days, key, label) => {
    const by = {}; days.forEach(d => { by[d.day] = (by[d.day] || 0) + d[key]; });
    const last = Array.from({length: 14}, (_, i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10)), top = Math.max(1, ...last.map(d => by[d] || 0));
    return `<div class="sb-chart" role="img" aria-label="${label}, last 14 days">${last.map(d => `<div title="${d}: ${by[d] || 0}"><i style="height:${Math.round((by[d] || 0) / top * 100)}%"></i><span>${d.slice(8)}</span></div>`).join("")}</div>`;
  };
  const sum = (days, key, n = 14) => days.filter(d => d.day >= new Date(Date.now() - (n - 1) * 864e5).toISOString().slice(0, 10)).reduce((a, d) => a + d[key], 0);
  const stat = (n, l) => `<div class="sb-stat"><b>${typeof n === "number" ? n.toLocaleString() : n}</b><span>${l}</span></div>`;
  const evRow = e => `<div class="sb-row">${dot(e.platform)}<b>${esc(e.name)}</b><span>${esc(EVENT[e.kind] || e.kind)}${e.amount > 0 && e.kind !== "follow" ? ` · ${e.kind === "superchat" ? esc(e.text || e.amount) : e.amount}` : ""}</span><em>${when(e.at)}</em></div>`;
  const CLIP = {waiting: "Asked for", making: "Being made", obs: "Asked OBS", saved: "Saved by OBS", ready: "Ready", failed: "Not made"};
  const clipRow = r => `<div class="sb-row">${dot(r.platform)}<b>${esc(r.title || r.name)}</b><span>${CLIP[r.status] || r.status}${r.error ? `: ${esc(r.error)}` : ""}${r.review === "approved" ? " · shared" : r.review === "declined" ? " · not shared" : ""}</span><em>${r.length || r.seconds}s · ${esc(r.name)} · ${when(r.at)}</em>
    ${r.status === "ready" && r.job ? `<span class="sb-do">${btn("seeclip", "Watch", "", `data-j="${esc(r.job)}" data-c="${esc(r.clip)}"`)}${has("publish") ? (r.review === "waiting" || r.review === "none" ? btn("approve", "Approve and share", "main", `data-id="${r.id}"`) : "") + (r.review === "waiting" || r.review === "approved" ? btn("decline", r.review === "approved" ? "Take the link back" : "Don't share", "", `data-id="${r.id}"`) : "") : ""}</span>` : ""}</div>`;
  const conn = (c, p) => { const x = c.find(y => y.platform === p); return `<div class="sb-row"><i class="sb-p" style="background:${COLOR[p]}"></i><b>${NAME[p]}</b><span>${x ? `${esc(x.label)}${x.note ? ` · ${esc(x.note)}` : ""}` : "Not connected"}</span><em class="sb-${x?.status || "none"}">${{on: "On", waiting: "Waiting", connecting: "Connecting", error: "Problem", off: "Off"}[x?.status] || "—"}</em></div>`; };

  const PAGE = {
    async overview() {
      const o = await get("overview"), rec = o.suluclip?.recording || [];
      return `<div class="sb-stats">${stat(sum(o.days, "messages", 1), "messages today")}${stat(o.viewers, "people in 24 hours")}${stat(sum(o.days, "clips", 1), "clips from chat today")}${stat(o.waiting, "clips to approve")}</div>`
        + card("Platforms", "", P.map(p => conn(o.connections, p)).join(""), o.connections.length < 3 && has("connect") ? btn("page", "Connect a platform", "main", `data-p="connections"`) : "")
        + card("SuluClip", "", !o.suluclip ? empty("SuluClip isn't answering SuluBot.") : rec.length ? rec.map(r => `<div class="sb-row"><i class="sb-p" style="background:#E5323F"></i><b>${esc(r.name || r.title)}</b><span>Recording. Chat can ask for clips.</span><em>${Math.floor(r.seconds / 60)} min</em></div>`).join("") : empty("Nothing is being recorded. Chat can ask for clips once SuluClip records your stream."), rec.length && has("clip") ? btn("clip", "Clip last 30s", "main", `data-n="30"`) + btn("clip", "Last 60s", "", `data-n="60"`) : "")
        + card("Latest events", "", list(o.events, evRow, "Followers, subs, raids and Super Chats show up here."));
    },
    async chat() {
      openLive(); return `<section class="sb-card sb-chat"><div class="sb-tabs">${["", ...P].map(p => `<button type="button" data-sb="only" data-p="${p}" aria-pressed="${st.only === p}">${p ? dot(p) + NAME[p] : "All"}</button>`).join("")}</div><div class="sb-lines" id="sbLines" role="log" aria-label="Live chat"></div>
        ${has("chat") ? `<form class="sb-say" data-sbform="say"><input name="text" maxlength="500" placeholder="Write to chat" autocomplete="off" aria-label="Message"><div class="sb-chips">${P.map(p => `<label><input type="checkbox" name="p" value="${p}" ${p === "discord" ? "" : "checked"}>${dot(p)}${NAME[p]}</label>`).join("")}</div><button class="sb-btn main">Send</button></form>` : ""}</section>`;
    },
    youtube: () => platform("youtube", "The bot joins by itself when you go live on YouTube. YouTube gives each project a daily allowance, so the bot reads chat a little slower on long streams."), twitch: () => platform("twitch", "Follower, sub and raid events come from Twitch by themselves. Sub and Bits events need a Twitch Affiliate channel."),
    async discord() {
      const c = (await get("connections")).find(x => x.platform === "discord"); if (!c) return needs("discord");
      const r = await get("discord/rooms"), pick = (rows, none) => ({"": none, ...Object.fromEntries(rows.map(x => [x.id, (rows === r.text ? "# " : "") + x.name]))}); st.rooms = r;
      return card("Status", "", conn([c], "discord")) + card("Channels", "Where the bot writes in your server.", `<div id="sbDisc">${fields([["chat", "Messages from the dashboard and timers", "sel", pick(r.text, "Not set")], ["notify", "“You are live” notices", "sel", pick(r.text, "Not set")], ["clips", "New clips", "sel", pick(r.text, "Not set")], ["tickets", "Category for tickets", "sel", pick(r.folders, "No category")], ["staff", "Your team's role", "sel", pick(r.roles, "Not set"), "People with this role are moderators for the bot and can see tickets."]], c.meta)}</div>`, has("bot") ? btn("savedisc", "Save", "main") : "")
        + form("levels", "Levels", "People earn XP by chatting in Discord, at most once a minute.", [["on", "Levels on", "check"], ["tell", "Say it when someone reaches a new level", "check"]]);
    },
    async ai() {
      const o = await get("overview"); return form("ai", "SuluAI", "Answers <b>!ai your question</b> in chat. It uses the AI set up in SuluClip. It only sees the question: no keys, no account, no tools.", [["on", "SuluAI on", "check"], ["persona", "Personality", "sel", {punjabi: "Punjabi Gamer", friendly: "Friendly", calm: "Calm and polite"}], ["lang", "Language", "sel", {auto: "Same as the question", en: "English", pa: "Punjabi (ਗੁਰਮੁਖੀ)", rpa: "Roman Punjabi", hi: "Hindi", ur: "Urdu", rur: "Roman Urdu"}], ["role", "Who may ask", "sel", ROLE], ["perDay", "Most answers a day", "num", [1, 5000], "Counted apart from the AI use for videos."], ["userCooldown", "Seconds per person", "num", [5, 3600]], ["about", "What it should know about you", "area", 3, "For example your schedule, your games, your PC."]], "ai")
        + card("Today", "", `<div class="sb-stats">${stat(o.ai.today, `of ${st.set.ai.perDay} answers`)}${stat(o.ai.tokens, "tokens")}</div>${o.suluclip && !o.suluclip.ai ? empty("The AI isn't set up in SuluClip yet. Open AI in the menu.") : ""}`);
    },
    commands: () => listPage("commands", card("Built in", `These work already: ${(st.me.builtin || []).map(b => `<code>${esc(st.set.prefix + b)}</code>`).join(" ")}`, "")),
    async builder() {
      const v = st.build ||= {name: "hello", reply: "Sat Sri Akal {user}! Welcome to the stream ❤️", role: "everyone"}, T = [["Greeting", "hello", "Sat Sri Akal {user}! Welcome to the stream ❤️"], ["Discord link", "discord", "Join our Discord: https://discord.gg/yourlink"], ["Shoutout", "so", "Go follow {touser}, such a good streamer! 🔥"], ["Hug", "hug", "{user} gives {touser} a big hug 🤗"], ["Rules", "rules", "Be nice, no spam, no links. GG!"], ["Counter", "deaths", "Deaths so far: {count} 💀"], ["Lucky answer", "luck", "{user} your luck today: {random:100%|50%|Zero, veere 😂}"]];
      return card("Start from an example", "", `<div class="sb-btns">${T.map((t, i) => btn("tpl", t[0], "", `data-i="${i}"`)).join("")}</div>`) + card("Your command", "", `<div id="sbBuild">${fields([["name", "Name (without !)"], ["reply", "Answer", "area", 3], ["role", "Who may use it", "sel", ROLE]], v)}</div><div class="sb-btns">${["{user}", "{touser}", "{args}", "{1}", "{count}", "{points}", "{random:yes|no}"].map(x => btn("var", x, "", `data-v="${esc(x)}"`)).join("")}</div>`, has("bot") ? btn("savebuild", "Add command", "main") : "")
        + card("How it looks", "", `<div class="sb-lines still"><div class="sb-line">${dot("twitch")}<b>Ann</b> <span id="sbAsk"></span></div><div class="sb-line">${dot("twitch")}<b style="color:#FF8B33">SuluBot</b> <span id="sbSee"></span></div></div>`, "") + `<template id="sbT">${esc(JSON.stringify(T))}</template>`;
    },
    async moderation() {
      const log = await get("modlog"), a = k => [k, "", "sel", ACT];
      return form("mod", "Rules", "Moderators and you are never touched.", [["on", "Moderation on", "check"], ["exempt", "Also leave alone", "sel", {vip: "VIPs", subscriber: "Subscribers and VIPs", moderator: "Nobody else"}], ["words", "Banned words, one per line", "lines", 4], ["wordsDo", "Someone writes a banned word", "sel", ACT], ["linksDo", "Someone posts a link", "sel", ACT], ["allow", "Sites that are fine, one per line", "lines", 2], ["capsDo", "TOO MANY CAPITALS", "sel", ACT], ["capsPct", "How many capitals is too many (%)", "num", [50, 100]], ["repeatDo", "The same message again and again", "sel", ACT], ["repeatMax", "How many times in a minute", "num", [2, 10]], ["emojiDo", "Too many emoji", "sel", ACT], ["emojiMax", "Most emoji", "num", [3, 50]], ["longDo", "Very long messages", "sel", ACT], ["longMax", "Most letters", "num", [50, 2000]], ["warnings", "Warnings before a time out", "num", [1, 10]], ["timeoutSec", "Time out, in seconds", "num", [10, 86400]]])
        + card("What was done", "", list(log, r => `<div class="sb-row">${dot(r.platform)}<b>${esc(r.name)}</b><span>${esc(r.action)} · ${esc(r.rule)}${r.text ? `: “${esc(r.text.slice(0, 90))}”` : ""}</span><em>${when(r.at)}</em></div>`, "Nothing yet."));
    },
    timers: () => listPage("timers"),
    async giveaways() {
      const g = await get("giveaways"); return (has("bot") ? card("New giveaway", "People enter by typing the word in chat, once each. The winner is picked by pure chance.", `<div id="sbGive">${fields([["title", "What can be won"], ["keyword", "Word to type"], ["cost", "Costs this many points", "num", [0, 100000]], ["minutes", "Ends after how many minutes (0: when you draw)", "num", [0, 1440]]], {keyword: "!win", cost: 0, minutes: 0})}</div>`, btn("newgive", "Start", "main")) : "")
        + card("Your giveaways", "", list(g, x => `<div class="sb-row"><b>${esc(x.title)}</b><span>${x.status === "open" ? `Open · type <code>${esc(x.keyword)}</code>` : x.status === "done" ? `Won by ${x.winners.map(w => esc(w.name)).join(", ") || "nobody"}` : "Cancelled"}</span><em>${x.entries} in</em>${has("bot") && x.status !== "cancelled" && x.entries ? `<span class="sb-do">${btn("draw", x.winners.length ? "Draw one more" : "Draw a winner", "main", `data-id="${x.id}"`)}${x.status === "open" ? btn("stopgive", "Cancel", "", `data-id="${x.id}"`) : ""}</span>` : ""}</div>`, "No giveaways yet."));
    },
    async points() {
      const v = await get("viewers"); return form("points", "SuluPoints", "Points are for fun. They can't be bought or turned into money.", [["on", "Points on", "check"], ["name", "What they are called"], ["perMessage", "Points for chatting", "num", [0, 100]], ["everySec", "At most once every how many seconds", "num", [10, 3600]], ["games", "Games on (!gamble !roll !coinflip !8ball)", "check"], ["maxBet", "Most points in one bet", "num", [1, 100000]]])
        + card("Leaderboard", "", list(v.slice(0, 50), (x, i) => `<div class="sb-row"><em>${i + 1}</em>${dot(x.platform)}<b>${esc(x.name)}</b><span>${x.messages} messages${x.level ? ` · level ${x.level}` : ""}</span><em>${x.points.toLocaleString()}</em>${has("bot") ? `<span class="sb-do">${btn("givepts", "Give 100", "", `data-i="${i}"`)}</span>` : ""}</div>`, "Nobody has chatted yet.")) + (st.viewers = v, "");
    },
    async clips() {
      const [c, h] = await Promise.all([get("clips"), get("highlights")]); return card("Clips from chat", "Moderators type <code>!clip</code>, <code>!clip60</code>, <code>!clip90</code> or <code>!mark</code> while SuluClip records your stream. Nothing is shared until you say so.", list(c, clipRow, "No clips asked for yet."), has("clip") ? btn("clip", "Clip last 30s", "main", `data-n="30"`) : "")
        + card("Moments chat noticed", "Chat got loud here. It's a hint, not proof: look before you share. SuluClip's own AI checks these moments too.", list(h.filter(x => x.status === "new"), x => `<div class="sb-row"><b>${Math.floor(x.streamAt / 3600)}:${String(Math.floor(x.streamAt / 60) % 60).padStart(2, "0")}:${String(Math.floor(x.streamAt) % 60).padStart(2, "0")}</b><span>${esc((x.signals.why || []).join(", "))}</span><em>${x.score}</em>${has("clip") ? `<span class="sb-do">${btn("hl", "Make a clip", "main", `data-id="${x.id}" data-w="clip"`)}${btn("hl", "Skip", "", `data-id="${x.id}" data-w="skip"`)}</span>` : ""}</div>`, "Nothing yet."))
        + form("clips", "Who may clip", "", [["on", "Clips from chat on", "check"], ["role", "Who may use the clip commands", "sel", ROLE], ["cooldown", "Seconds between clips", "num", [5, 3600]], ["userCooldown", "Seconds per person", "num", [5, 3600]], ["perHour", "Most clips an hour", "num", [1, 60]]])
        + form("highlights", "Moments", "", [["on", "Watch chat for moments", "check"], ["score", "How sure to be (30: many hints, 100: very few)", "num", [30, 100]]])
        + form("announce", "Sharing finished clips", "Sharing makes a link that people can open without an account, for 30 days. You can take it back at any time.", [["on", "Tell people about new clips", "check"], ["needApproval", "Only after I approve each clip", "check", null, "Leave this on. Switched off, every clip made from chat is shared by itself."], ["everyClip", "Also clips that nobody asked for in chat", "check"], ["platforms", "Where", "plats"], ["creator", "Name shown as the creator"]]);
    },
    async alerts() { const o = await get("overview"); return card("Latest events", "Alerts show on stream through an <b>Alerts</b> overlay in OBS.", list(o.events, evRow, "Nothing yet."), btn("page", "Open overlays", "main", `data-p="overlays"`) + (has("obs") ? btn("testalert", "Send a test alert") : "")); },
    async overlays() {
      const o = await get("overlays"), K = {chat: "Chat", alerts: "Alerts", countdown: "Countdown", clip: "Latest clip", progress: "Clip progress", giveaway: "Giveaway winner", leaderboard: "Leaderboard", text: "Moving text"};
      return (st.fresh ? card(st.fresh.kind === "bridge" ? "Your OBS bridge key" : "Your new link", st.fresh.kind === "bridge" ? "Paste it into OBS-BRIDGE.bat on your streaming computer. It is shown only now." : "In OBS: Sources, +, Browser, and paste it. Width 800, height 600. It is shown only now, so add it to OBS first. Don't show it on stream.", `<div class="sb-copy"><input readonly type="password" value="${esc(st.fresh.link)}" aria-label="Link">${btn("copy", "Copy", "main")}</div>`) : "")
        + (has("obs") ? card("New overlay", "", `<div id="sbOver">${fields([["kind", "What it shows", "sel", K], ["name", "Name"]], {name: "My overlay"})}</div>`, btn("newover", "Make the link", "main")) : "")
        + card("Your overlays", "Switching one off makes its link stop at once.", list(o.filter(x => x.kind !== "bridge"), x => `<div class="sb-row"><b>${esc(x.name)}</b><span>${K[x.kind]}</span><em>${when(x.createdAt)}</em>${has("obs") ? `<span class="sb-do">${btn("deloverlay", "Switch off", "bad", `data-id="${x.id}"`)}</span>` : ""}</div>`, "No overlays yet."))
        + card("Countdown and text", "", `<div id="sbCount">${fields([["label", "Countdown title"], ["mins", "Minutes from now", "num", [0, 1440]], ["text", "Moving text"]], {label: st.set.countdown.label, mins: 10, text: st.set.overlayText})}</div>`, has("obs") ? btn("startcount", "Start the countdown", "main") + btn("settext", "Show the text") : "")
        + card("OBS on your computer", "A small program next to OBS lets chat save your replay buffer when SuluClip isn't recording. It calls out from your computer, so OBS is never open to the internet.", o.filter(x => x.kind === "bridge").map(x => `<div class="sb-row"><b>${esc(x.name)}</b><span>${x.settings.stream ? "May start and stop your stream" : "Replays only"}</span>${st.me.role === "owner" ? `<span class="sb-do">${btn("deloverlay", "Switch off", "bad", `data-id="${x.id}"`)}</span>` : ""}</div>`).join("") || empty("Not connected."), st.me.role === "owner" ? btn("newbridge", "Make a bridge key", "main") + btn("replay", "Save a replay now") + btn("obsstream", "Start stream", "", `data-w="start"`) + btn("obsstream", "Stop stream", "bad", `data-w="stop"`) : "");
    },
    async automations() {
      const rows = await get("automations"); st.rows = rows; const d = st.draft?.k === "automations" ? st.draft.v : null;
      const does = a => a.map(x => ({chat: "write in chat", discord: "write in Discord", clip: `clip ${x.seconds}s`, points: `give ${x.amount} points`, overlay: "show text", wait: `wait ${x.seconds}s`})[x.type]).join(", then "), whenT = t => t.type === "event" ? EVENT[t.match] : t.type === "keyword" ? `Someone writes “${esc(t.match)}”` : t.type === "clip_ready" ? "A clip is ready" : "Chat goes wild";
      const act = (x, i) => `<div class="sb-act" data-i="${i}"><select data-a="type" aria-label="What to do">${Object.entries({chat: "Write in chat", discord: "Write in a Discord channel", overlay: "Show text on stream", clip: "Make a clip", points: "Give points", wait: "Wait"}).map(([k, l]) => `<option value="${k}" ${x.type === k ? "selected" : ""}>${l}</option>`).join("")}</select>${x.type === "discord" ? `<input data-a="channel" placeholder="Channel ID" value="${esc(x.channel || "")}" aria-label="Channel ID">` : ""}${["chat", "discord", "overlay"].includes(x.type) ? `<input data-a="text" placeholder="Text. {user} and {amount} work here." value="${esc(x.text || "")}" aria-label="Text">` : x.type === "points" ? `<input data-a="amount" type="number" min="1" value="${x.amount || 100}" aria-label="Points">` : `<input data-a="seconds" type="number" min="1" value="${x.seconds || (x.type === "clip" ? 30 : 5)}" aria-label="Seconds">`}${btn("actdel", "✕", "", `data-i="${i}" aria-label="Remove"`)}</div>`;
      return (d ? card(d.id ? "Change this automation" : "New automation", "", `<div id="sbAuto">${fields([["name", "Name"], ["on", "When", "sel", {"event:follow": "New follower (Twitch)", "event:sub": "New subscriber", "event:gift": "Gifted subs", "event:cheer": "Bits", "event:superchat": "Super Chat", "event:member": "New YouTube member", "event:raid": "Raid", "event:online": "You go live", "event:offline": "The stream ends", keyword: "Someone writes a word", clip_ready: "A clip is ready", highlight: "Chat goes wild"}], ["match", "Which word (only for “someone writes”)"], ["minAmount", "Only from this amount (bits, viewers, money…)", "num", [0, 1000000]], ["cooldown", "Seconds before it can run again", "num", [1, 86400]], ["enabled", "On", "check"]], d)}<h4>Then</h4>${d.actions.map(act).join("")}</div>`, btn("actadd", "+ Add a step") + btn("saveauto", "Save", "main") + btn("cancel", "Cancel") + (d.id ? btn("delrow", "Delete", "bad", `data-k="automations" data-id="${d.id}"`) : "")) : "")
        + card("Your automations", "", list(rows, a => `<button type="button" class="sb-row" data-sb="editauto" data-id="${a.id}"><b>${esc(a.name)}</b><span>${whenT(a.trigger)} → ${does(a.actions)}</span><em>${a.runs} runs${a.enabled ? "" : " · off"}</em></button>`, "No automations yet. Example: when someone raids, thank them and show text on stream."), has("auto") ? btn("newauto", "New automation", "main") : "");
    },
    async tickets() {
      const c = (await get("connections")).find(x => x.platform === "discord"); if (!c) return needs("discord"); const [t, r] = await Promise.all([get("tickets"), get("discord/rooms")]);
      return card("Ticket button", "People press a button in Discord and get a private channel with you and your team.", `<div id="sbPanel">${fields([["channel", "Post the button in", "sel", Object.fromEntries(r.text.map(x => [x.id, "# " + x.name]))]], {})}</div>`, has("bot") ? btn("panel", "Post the button", "main") : "") + card("Tickets", "", list(t, x => `<div class="sb-row">${dot("discord")}<b>${esc(x.name)}</b><span>${x.status === "open" ? "Open" : "Closed"}</span><em>${when(x.at)}</em></div>`, "No tickets yet."));
    },
    async roles() {
      const c = (await get("connections")).find(x => x.platform === "discord"); if (!c) return needs("discord"); const [m, r] = await Promise.all([get("rolemenus"), get("discord/rooms")]);
      return (has("bot") ? card("New role menu", "People press a button to get a role, and again to give it back. Roles with moderator rights can't be offered.", `<div id="sbRoles">${fields([["title", "Title"], ["channelId", "Channel", "sel", Object.fromEntries(r.text.map(x => [x.id, "# " + x.name]))]], {title: "Pick your roles"})}<div class="sb-chips">${r.roles.map(x => `<label><input type="checkbox" value="${x.id}" data-l="${esc(x.name)}">${esc(x.name)}</label>`).join("")}</div></div>`, btn("newroles", "Post it", "main")) : "") + card("Your role menus", "", list(m, x => `<div class="sb-row">${dot("discord")}<b>${esc(x.title)}</b><span>${x.roles.map(y => esc(y.label)).join(", ")}</span><em>${x.messageId ? "Posted" : "Not posted: see Bot logs"}</em>${has("bot") ? `<span class="sb-do">${btn("delroles", "Remove", "bad", `data-id="${x.id}"`)}</span>` : ""}</div>`, "None yet."));
    },
    notify: async () => form("notify", "Live notices", "When you go live on YouTube or Twitch, the bot posts it in Discord, once per stream. Pick the channel under Discord bot.", [["on", "Live notices on", "check"], ["text", "Text", "text", null, "{name} is your channel, {title} the stream's title."]]),
    async analytics() {
      const o = await get("overview"); return `<div class="sb-stats">${stat(sum(o.days, "messages"), "messages in 14 days")}${stat(sum(o.days, "commands"), "commands used")}${stat(sum(o.days, "moderated"), "messages moderated")}${stat(sum(o.days, "clips"), "clips from chat")}</div>` + card("Messages a day", "", chart(o.days, "messages", "Messages a day")) + card("Clips from chat a day", "", chart(o.days, "clips", "Clips a day"))
        + card("By platform, 14 days", "", P.map(p => { const d = o.days.filter(x => x.platform === p); return `<div class="sb-row">${dot(p)}<b>${NAME[p]}</b><span>${sum(d, "commands")} commands · ${sum(d, "moderated")} moderated</span><em>${sum(d, "messages").toLocaleString()} messages</em></div>`; }).join(""));
    },
    async connections() {
      const c = await get("connections"), on = p => c.find(x => x.platform === p), ends = p => has("connect") ? btn("toggle", on(p).enabled ? "Switch off" : "Switch on", "", `data-p="${p}" data-on="${on(p).enabled ? 1 : 0}"`) + btn("disconnect", "Disconnect", "bad", `data-p="${p}"`) : "";
      const steps = {
        discord: ["Open <b>discord.com/developers/applications</b> and press New Application.", "Under <b>Bot</b>: switch on <b>Message Content Intent</b>, then press Reset Token and copy it.", "Paste it here. The next step gives you the link that invites the bot to your server."],
        twitch: ["Open <b>dev.twitch.tv/console/apps</b> and press Register Your Application.", "OAuth Redirect URL: <b>http://localhost</b>. Category: Chat Bot. Client Type: <b>Public</b>.", "Copy the Client ID and paste it here. No secret is needed."],
        youtube: ["Open <b>console.cloud.google.com</b>, make a project and switch on <b>YouTube Data API v3</b>.", "Under Google Auth Platform, add yourself as a test user, then make a client of type <b>TVs and Limited Input devices</b>.", "Copy the Client ID and the Client secret and paste them here."]};
      const setup = p => `<ol>${steps[p].map(s => `<li>${s}</li>`).join("")}</ol>` + (st.code?.p === p ? `<div class="sb-code"><span>Open <b>${esc(st.code.url)}</b> and type</span><b>${esc(st.code.code)}</b><small>Waiting for you to finish there…</small></div>` : st.guild && p === "discord" ? `<p class="sb-help">Invite the bot: <a href="${esc(st.guild.invite)}" target="_blank" rel="noopener">open the invite</a>, then pick your server.</p><div class="sb-btns">${st.guild.guilds.map(g => btn("guild", esc(g.name), "main", `data-g="${g.id}"`)).join("") || btn("guild", "I've invited it", "main", `data-g=""`)}</div>`
        : `<div id="sbKeys-${p}" class="sb-fields">${p === "discord" ? `<label class="sb-f"><span>Bot token</span><input type="password" data-f="token" data-t="text" autocomplete="off"></label>` : `<label class="sb-f"><span>Client ID</span><input data-f="clientId" data-t="text" autocomplete="off"></label>${p === "youtube" ? `<label class="sb-f"><span>Client secret</span><input type="password" data-f="clientSecret" data-t="text" autocomplete="off"></label>` : ""}`}</div>`);
      return P.map(p => { const x = on(p); return card(`${dot(p)}${NAME[p]}`, x ? "" : "", x ? conn(c, p) + (x.units ? `<p class="sb-help">YouTube allowance today: ${x.units.used.toLocaleString()} of ${x.units.max.toLocaleString()} units used.</p>` : "") : has("connect") ? setup(p) : empty("Only the owner can connect it."), x ? ends(p) : has("connect") && st.code?.p !== p && !(st.guild && p === "discord") ? btn("connect", "Connect", "main", `data-p="${p}"`) : st.code?.p === p ? btn("stopcode", "Cancel") : ""); }).join("") + card("", "Keys are locked before they are saved, never shown again, and never sent to this page.", "");
    },
    async logs() { const l = await get("logs"); return card("Bot logs", "The last 14 days. Keys are always hidden.", list(l, x => `<div class="sb-row"><i class="sb-p" style="background:${{error: "#E5323F", warn: "#F5A524"}[x.level] || "#3f3f46"}"></i><b>${esc(x.source)}</b><span>${esc(x.text)}</span><em>${when(x.at)}</em></div>`, "Nothing written down yet.")); },
    async settings() {
      let people = [], mem = []; if (has("bot")) [people, mem] = await Promise.all([api("/api/sulubot/people"), get("members")]); const others = people.filter(p => p.id !== S.status.user?.id);
      return card("Commands", "", `<div id="sbPre">${fields([["prefix", "Commands start with", "sel", {"!": "!", "?": "?", ".": ".", "$": "$"}]], st.set)}</div>`, has("bot") ? btn("saveprefix", "Save", "main") : "")
        + card("Your team", "Other SuluClip accounts can help run this bot. They use their own sign-in. Only you can connect platforms and start or stop your stream.", list(others, p => { const m = mem.find(x => x.userId === p.id); return `<div class="sb-row"><b>${esc(p.name)}</b><span></span>${st.me.role === "owner" ? `<select data-member="${p.id}" aria-label="Role of ${esc(p.name)}">${Object.entries({"": "No access", administrator: "Administrator", moderator: "Moderator: chat and clips", editor: "Editor: clips and sharing", member: "Member: may look"}).map(([k, l]) => `<option value="${k}" ${(m?.role || "") === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : `<em>${esc(m?.role || "No access")}</em>`}</div>`; }, "There are no other accounts here."))
        + (st.me.workspaces.length > 1 ? card("Whose bot", "", `<div class="sb-btns">${st.me.workspaces.map(w => btn("ws", esc(w.name), (st.ws || S.status.user?.id) === w.ws ? "main" : "", `data-ws="${esc(w.ws)}"`)).join("")}</div>`) : "");
    },
  };
  const needs = p => card(NAME[p], `Connect ${NAME[p]} first.`, "", btn("page", "Open Connections", "main", `data-p="connections"`));
  async function platform(p, about) { const c = (await get("connections")).filter(x => x.platform === p); return c.length ? card("Status", about, conn(c, p) + (c[0].units ? `<p class="sb-help">Allowance today: ${c[0].units.used.toLocaleString()} of ${c[0].units.max.toLocaleString()} units.</p>` : ""), btn("page", "Open live chat", "main", `data-p="chat"`)) : needs(p); }

  // ---- live chat
  function openLive() {
    if (st.es) { setTimeout(paintAll); return; }
    st.chat = []; const es = st.es = new EventSource("/api/sulubot/live" + (st.ws ? "?ws=" + encodeURIComponent(st.ws) : ""));
    es.onmessage = m => {
      const e = JSON.parse(m.data);
      if (e.type === "chat") { if (st.chat.some(x => x.id === e.id && x.platform === e.platform)) return; st.chat.push(e); if (st.chat.length > 300) st.chat.shift(); }
      else if (e.type === "event") st.chat.push({note: `${EVENT[e.kind] || e.kind}: ${e.name}`, platform: e.platform});
      else if (e.type === "mod") { const x = st.chat.find(y => y.id && y.id === e.id); if (x) x.gone = `${e.action} · ${e.rule}`; else return; paintAll(); return; }
      else if (e.type === "clip") st.chat.push({note: `Clip: ${CLIP[e.status] || e.status}${e.title ? `, ${e.title}` : ""}`, platform: ""});
      else return;
      paint();
    };
    setTimeout(paintAll);
  }
  let due = 0; const paint = () => { due ||= setTimeout(() => { due = 0; paintAll(); }, 40); };     // however busy chat is, at most 25 redraws a second
  function paintAll() {
    const box = q("#sbLines"); if (!box) return; const down = box.scrollHeight - box.scrollTop - box.clientHeight < 60, rows = st.chat.filter(m => !st.only || m.platform === st.only).slice(-150);
    box.innerHTML = rows.map(m => m.note ? `<div class="sb-line sb-note">${dot(m.platform)}${esc(m.note)}</div>` : `<div class="sb-line ${m.gone ? "gone" : ""} ${st.pick === m.id ? "pick" : ""}" data-m="${esc(m.id)}">${dot(m.platform)}<b class="r-${m.role}">${esc(m.name)}</b> <span>${esc(m.text)}</span>${m.gone ? `<em>${esc(m.gone)}</em>` : has("chat") && m.role !== "owner" ? `<span class="sb-mod">${["remove", "timeout", "ban"].map(a => `<button type="button" data-sb="act" data-w="${a}" data-id="${esc(m.id)}">${{remove: "Delete", timeout: "Time out", ban: "Ban"}[a]}</button>`).join("")}</span>` : ""}</div>`).join("") || empty("Waiting for the first message.");
    if (down) box.scrollTop = box.scrollHeight;
  }
  const closeLive = () => { st.es?.close(); st.es = null; };

  // ---- drawing
  let turn = 0;
  async function draw(page = st.page) {
    const box = root(); if (!box) return; const mine = ++turn; st.page = page; if (page !== "chat") closeLive();
    if (!box.firstChild) box.innerHTML = `<div class="sb-empty">Loading…</div>`;
    let html;
    try {
      if (!st.me) { st.on = await api("/api/sulubot/status"); if (st.on.on && st.on.up) [st.me, st.set] = await Promise.all([get("me"), get("settings")]); }
      html = !st.on.on ? card("SuluBot is ready to be switched on", "The chatbot for YouTube, Twitch and Discord isn't running on this SuluClip yet.", `<ol><li>On your own computer: double-click <b>SETUP-SULUBOT.bat</b>, then <b>START-SULUBOT.bat</b>.</li><li>On a server: run <b>SETUP-SULUBOT-VPS.sh</b>.</li></ol>`)
        : !st.on.up ? card("SuluBot isn't answering", "It may be starting. SuluClip itself works as usual.", "", btn("retry", "Try again", "main")) : (st.on.bot && st.on.jobs ? "" : `<div class="sb-warn">A part of SuluBot isn't running${st.on.bot ? "" : " (chat)"}${st.on.jobs ? "" : " (jobs)"}. Start SuluBot again.</div>`) + await (PAGE[page] || PAGE.overview)();
    } catch (e) { html = card("That didn't load", esc(e.message), "", btn("retry", "Try again", "main")); }
    if (mine !== turn || !root()) return;
    box.innerHTML = `<div class="sb-in">${html}</div>`; if (page === "chat") paintAll(); if (page === "builder") see();
  }
  function see() { const b = q("#sbBuild"); if (!b) return; const v = st.build = {...st.build, ...read(b)}; q("#sbAsk").textContent = `!${v.name} Bob`; q("#sbSee").textContent = v.reply.replace(/\{(random:[^{}]+|\w+)\}/g, (a, k) => k.startsWith("random:") ? k.slice(7).split("|")[0] : ({user: "Ann", touser: "Bob", args: "Bob", 1: "Bob", count: "7", points: "120", platform: "twitch"})[k] ?? a); }
  const readAuto = () => { const v = {...st.draft.v, ...read(q("#sbAuto"))}; v.actions = [...q("#sbAuto").querySelectorAll(".sb-act")].map(r => { const x = {}; r.querySelectorAll("[data-a]").forEach(i => { x[i.dataset.a] = i.type === "number" ? Number(i.value) : i.value; }); if (x.type === "chat") x.platforms = []; return x; }); return st.draft.v = v; };
  const again = async (msg, reload) => { if (msg) toast(msg, "ok"); if (reload) { st.me = null; } await draw(); };
  async function check() {
    const c = st.code; if (!c) return;
    try { const r = await post(`connect/${c.p}/check`, {}); if (st.code !== c) return; if (r.ok) { st.code = null; return again(`${NAME[c.p]} connected.`); } setTimeout(check, c.every * 1000 + 500); }
    catch (e) { if (st.code === c) { st.code = null; toast(e.message, "bad"); draw(); } }
  }
  const DO = {
    page: d => go("bot", d.p), retry: () => again("", true), cancel: () => { st.draft = null; draw(); }, only: d => { st.only = d.p; root().querySelectorAll("[data-sb=only]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.p === st.only))); paintAll(); },
    async saveset(d) { st.set = await put("settings", {[d.s]: read(q(`[data-section="${d.s}"]`))}); toast("Saved", "ok"); },
    async saveprefix() { st.set = await put("settings", read(q("#sbPre"))); toast("Saved", "ok"); },
    new: d => { st.draft = {k: d.k, v: {...LISTS[d.k].blank}}; draw(); $("#main").scrollTo(0, 0); }, edit: d => { if (!has(LISTS[d.k].perm)) return; st.draft = {k: d.k, v: st.rows.find(r => r.id === d.id)}; draw(); $("#main").scrollTo(0, 0); },
    async saverow(d) { const b = q("[data-edit]"), id = b.dataset.id, v = read(b); if (v.name && d.k === "commands") v.name = v.name.replace(/^!/, ""); id ? await put(`${d.k}/${id}`, v) : await post(d.k, v); st.draft = null; await again("Saved"); },
    async delrow(d) { if (!await ask("Delete this?", "It can't be brought back.", "Delete", true)) return; await del(`${d.k}/${d.id}`); st.draft = null; await again("Deleted"); },
    tpl: d => { const t = JSON.parse(q("#sbT").innerHTML.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"))[d.i]; st.build = {...st.build, name: t[1], reply: t[2]}; draw(); },
    var: d => { const a = q("#sbBuild textarea"); a.setRangeText(d.v, a.selectionStart, a.selectionEnd, "end"); a.focus(); see(); },
    async savebuild() { const v = read(q("#sbBuild")); await post("commands", {...LISTS.commands.blank, ...v, name: v.name.replace(/^!/, "")}); st.build = null; toast("Command added", "ok"); go("bot", "commands"); },
    async clip(d) { await post("clips", {seconds: Number(d.n)}); toast("Asked SuluClip for a clip.", "ok"); if (st.page === "clips") setTimeout(draw, 1200); },
    async approve(d) { if (!await ask("Share this clip?", "Anyone with the link can watch it for 30 days, and it is announced where you chose.", "Share it")) return; await post(`clips/${d.id}/approve`, {}); await again("Shared"); }, async decline(d) { await post(`clips/${d.id}/decline`, {}); await again("Done"); },
    seeclip: d => jobOf(d.j) ? openClip(d.j, d.c) : toast("That video isn't here any more.", "bad"), async hl(d) { await post(`highlights/${d.id}/${d.w}`, {}); await again(d.w === "clip" ? "Making the clip" : ""); },
    async act(d) { const m = st.chat.find(x => x.id === d.id); if (!m) return; if (d.w === "ban" && !await ask(`Ban ${m.name}?`, `They can't write in your ${NAME[m.platform]} chat any more, until you undo it there.`, "Ban", true)) return; await post("chat/act", {do: d.w, platform: m.platform, id: m.id, channel: m.channel, uid: m.uid, name: m.name, text: m.text.slice(0, 300)}); },
    async newgive() { await post("giveaways", read(q("#sbGive"))); await again("Giveaway started"); }, async draw(d) { const w = await post(`giveaways/${d.id}/draw`, {}); await again(`${w.name} won!`); }, async stopgive(d) { await del(`giveaways/${d.id}`); await again("Cancelled"); },
    async givepts(d) { const v = st.viewers[d.i]; await post("viewers/points", {platform: v.platform, uid: v.uid, name: v.name, delta: 100}); await again(`Gave ${v.name} 100`); },
    async testalert() { await post("overlays/test", {}); toast("Test alert sent to your overlays.", "ok"); }, async newover() { const v = read(q("#sbOver")), o = await post("overlays", v); st.fresh = {kind: v.kind, link: `${location.origin}/pub/sulubot/overlay/${o.token}`}; await again("Overlay made"); $("#main").scrollTo(0, 0); },
    async newbridge() { const stream = await askOpts("Connect OBS", "The bridge may save replays. Should it also be able to start and stop your stream when you press the button here?", {ok: "Make the key", radios: {value: "no", items: [{v: "no", label: "Replays only"}, {v: "yes", label: "Also start and stop my stream"}]}}); if (!stream) return; const o = await post("overlays", {name: "My streaming computer", kind: "bridge", settings: {stream: stream.pick === "yes"}}); st.fresh = {kind: "bridge", link: o.token}; await again("Key made"); $("#main").scrollTo(0, 0); },
    async deloverlay(d) { if (!await ask("Switch this off?", "Its link stops working at once.", "Switch off", true)) return; await del(`overlays/${d.id}`); st.fresh = null; await again("Switched off"); }, async copy() { await navigator.clipboard.writeText(st.fresh.link); toast("Copied", "ok"); },
    async startcount() { const v = read(q("#sbCount")); st.set = await put("settings", {countdown: {label: v.label, to: Date.now() + v.mins * 60000}}); toast("Countdown started", "ok"); }, async settext() { st.set = await put("settings", {overlayText: read(q("#sbCount")).text}); toast("Shown", "ok"); },
    async replay() { await post("obs/replay", {}); toast("Asked OBS to save the replay.", "ok"); }, async obsstream(d) { if (!await ask(d.w === "start" ? "Start your stream?" : "Stop your stream?", d.w === "start" ? "OBS goes live right away. Everyone can see it." : "OBS stops streaming right away.", d.w === "start" ? "Go live" : "Stop the stream", d.w === "stop")) return; await post("obs/stream", {do: d.w, sure: true}); toast("Asked OBS.", "ok"); },
    newauto: () => { st.draft = {k: "automations", v: {name: "", on: "event:raid", match: "", minAmount: 0, cooldown: 10, enabled: true, actions: [{type: "chat", text: "Thank you {user}! ❤️"}]}}; draw(); }, editauto: d => { if (!has("auto")) return; const a = st.rows.find(r => r.id === d.id), t = a.trigger; st.draft = {k: "automations", v: {...a, on: t.type === "event" ? `event:${t.match}` : t.type, match: t.type === "keyword" ? t.match : "", minAmount: a.conditions.minAmount || 0}}; draw(); $("#main").scrollTo(0, 0); },
    actadd: () => { readAuto().actions.push({type: "chat", text: ""}); draw(); }, actdel: d => { const v = readAuto(); v.actions.splice(Number(d.i), 1); draw(); },
    async saveauto() { const v = readAuto(), [type, match] = v.on.split(":"), b = {name: v.name, trigger: type === "event" ? {type, match} : type === "keyword" ? {type, match: v.match} : {type}, conditions: {minAmount: v.minAmount}, actions: v.actions, cooldown: v.cooldown, enabled: v.enabled}; v.id ? await put(`automations/${v.id}`, b) : await post("automations", b); st.draft = null; await again("Saved"); },
    async savedisc() { await put("discord/meta", read(q("#sbDisc"))); await again("Saved"); }, async panel() { await post("discord/tickets/panel", read(q("#sbPanel"))); toast("Posting the button in Discord.", "ok"); },
    async newroles() { const b = q("#sbRoles"), v = read(b), roles = [...b.querySelectorAll(".sb-chips input:checked")].map(x => ({id: x.value, label: x.dataset.l})); if (!roles.length) return toast("Tick at least one role.", "bad"); await post("rolemenus", {...v, roles}); toast("Posting it in Discord.", "ok"); setTimeout(draw, 1500); }, async delroles(d) { await del(`rolemenus/${d.id}`); await again("Removed. Delete the message in Discord too."); },
    async connect(d) { const v = read(q(`#sbKeys-${d.p}`)); if (d.p === "discord") { st.token = v.token; const r = await post("connect/discord", {token: v.token}); if (r.ok) { st.token = null; return again("Discord connected."); } st.guild = r; return draw(); } const c = await post(`connect/${d.p}/start`, v); st.code = {...c, p: d.p}; await draw(); setTimeout(check, c.every * 1000); },
    async guild(d) { const r = await post("connect/discord", {token: st.token, ...(d.g ? {guild: d.g} : {})}); if (r.ok) { st.token = st.guild = null; return again("Discord connected."); } st.guild = r; draw(); }, stopcode: () => { st.code = null; draw(); },
    async toggle(d) { await put(`connections/${d.p}`, {enabled: d.on !== "1"}); await again(); }, async disconnect(d) { if (!await ask(`Disconnect ${NAME[d.p]}?`, "Its keys are deleted here. Your commands and points stay.", "Disconnect", true)) return; await del(`connections/${d.p}`); await again("Disconnected"); },
    ws: d => { st.ws = d.ws === S.status.user?.id ? "" : d.ws; closeLive(); st.draft = null; again("", true); },
  };
  document.addEventListener("click", async e => {
    const b = e.target.closest?.("#sbot [data-sb]");
    if (!b) { const l = e.target.closest?.("#sbLines [data-m]"); if (l && matchMedia("(hover:none)").matches) { st.pick = st.pick === l.dataset.m ? "" : l.dataset.m; paintAll(); } return; } e.preventDefault(); if (b.disabled) return; b.disabled = true;
    try { await DO[b.dataset.sb]?.(b.dataset); } catch (x) { toast(x.message, "bad"); } finally { b.disabled = false; }
  });
  document.addEventListener("submit", async e => {
    if (!e.target.matches?.("[data-sbform=say]")) return; e.preventDefault(); const f = e.target, text = f.text.value.trim(), platforms = [...f.querySelectorAll("[name=p]:checked")].map(x => x.value);
    if (!text) return; if (!platforms.length) return toast("Tick where to send it.", "bad"); try { await post("chat", {text, platforms}); f.text.value = ""; } catch (x) { toast(x.message, "bad"); }
  });
  document.addEventListener("input", e => { if (e.target.closest?.("#sbBuild")) see(); });
  document.addEventListener("change", async e => {
    if (e.target.matches?.("#sbAuto .sb-act [data-a=type]")) { readAuto(); return draw(); }
    const u = e.target.dataset?.member; if (!u || !root()?.contains(e.target)) return;
    try { e.target.value ? await put(`members/${u}`, {role: e.target.value}) : await del(`members/${u}`); toast("Saved", "ok"); } catch (x) { toast(x.message, "bad"); draw(); }
  });
  return {
    PAGES, title: p => PAGES.find(x => x[0] === p)?.[1] || "Overview", page: p => PAGES.some(x => x[0] === p) ? p : "overview", at: () => st.page,
    open(page) { st.draft = null; if (page !== "overlays") st.fresh = null; const b = root(); if (b) { b.innerHTML = ""; draw(this.page(page)); } }, close: closeLive, toggle() { st.open = !st.open; try { localStorage.setItem("sb_open", st.open ? "1" : ""); } catch {} },
    nav(view, page) {
      try { st.open ||= !!localStorage.getItem("sb_open"); } catch {} const open = st.open || view === "bot";
      return `<button class="nav-item sb-head ${view === "bot" ? "here" : ""}" data-act="sbtoggle" aria-expanded="${open}" title="SuluBot"><span class="sb-logo" aria-hidden="true">S</span><span class="label">SuluBot</span><span class="sb-caret">${open ? "−" : "+"}</span></button>`
        + (open ? `<div class="sb-nav">${PAGES.map(([k, l, i]) => `<button class="nav-item ${view === "bot" && page === k ? "on" : ""}" data-act="go" data-v="bot" data-t="${k}" title="${l}"><span class="sb-ic" aria-hidden="true">${i}</span><span class="label">${l}</span></button>`).join("")}</div>` : "");
    },
  };
})();
