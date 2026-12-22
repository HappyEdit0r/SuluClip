// The page: choosing a video, finding clips, fixing them and saving them.
import {open, readSound, render, ENV} from "./media.js";
import {STYLES, LAYOUTS, loadFont, fontsOf, plan, frame} from "./draw.js";
import {models, pick, listen, loudest, LANGS} from "./ai.js";

const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const time = s => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(Math.floor(s % 60)).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const store = (box, k, v) => { try { if (v === undefined) return box.getItem(k); v === null ? box.removeItem(k) : box.setItem(k, v); } catch { return null; } };
const S = {m: null, pcm: null, env: null, clips: [], on: -1, sel: null, job: null, saving: false, url: ""};
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;

/* ---------- the key */
const saved = () => ({key: store(sessionStorage, "sc_key") || store(localStorage, "sc_key") || "", model: store(localStorage, "sc_model") || ""});
let ai = saved();
function keyLook() {
  $("keyBtn").classList.toggle("has", !!ai.key); $("keyBtn").lastElementChild.textContent = ai.key ? "AI key ready" : "Add AI key";
  $("keyDrop").hidden = !ai.key;
  $("goNote").textContent = ai.key ? "Gemini hears the sound of the video. Google may charge your key for it." : "Without an AI key, SuluClip picks the loudest moments and can't write captions.";
}
$("keyBtn").onclick = () => { $("key").value = ai.key; $("remember").checked = !!store(localStorage, "sc_key"); $("keyErr").textContent = ""; $("keyDlg").showModal(); if (ai.key && $("model").disabled) fillModels(ai.key).catch(() => {}); };
$("keyClose").onclick = () => $("keyDlg").close();
$("keyDrop").onclick = () => { ai = {key: "", model: ""}; for (const b of [sessionStorage, localStorage]) store(b, "sc_key", null); store(localStorage, "sc_model", null); $("key").value = ""; $("model").disabled = true; $("model").replaceChildren(el("option", {textContent: "Check the key first"})); keyLook(); editor(); $("keyDlg").close(); };
async function fillModels(key) {
  const list = await models(key);
  if (!list.length) throw new Error("This key has no Gemini model that can listen.");
  $("model").replaceChildren(...list.slice(0, 12).map(n => el("option", {value: n, textContent: n})));
  $("model").disabled = false; if (list.includes(ai.model)) $("model").value = ai.model;
}
$("model").onchange = () => { ai.model = $("model").value; store(localStorage, "sc_model", ai.model); };
$("keyForm").onsubmit = async e => {
  e.preventDefault(); const key = $("key").value.trim(), b = $("keySave");
  if (!key) return void ($("keyErr").textContent = "Paste your key first.");
  b.disabled = true; b.textContent = "Checking"; $("keyErr").textContent = "";
  try {
    await fillModels(key); ai = {key, model: $("model").value};
    store(sessionStorage, "sc_key", key); store(localStorage, "sc_key", $("remember").checked ? key : null); store(localStorage, "sc_model", ai.model);
    keyLook(); editor(); $("keyDlg").close();
  } catch (x) { $("keyErr").textContent = x.message; }
  b.disabled = false; b.textContent = "Check and save";
};

/* ---------- opening a video */
const drop = $("drop");
$("file").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) begin(f); };
for (const [n, on] of [["dragover", 1], ["dragleave", 0], ["drop", 0]]) addEventListener(n, e => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); drop.classList.toggle("over", !!on); if (n === "drop" && !S.m && e.dataTransfer.files[0]) begin(e.dataTransfer.files[0]); });
let opening = false;
async function begin(file) {
  if (opening) return; opening = true;
  $("openErr").textContent = ""; drop.querySelector("b").textContent = "Opening";
  try {
    const m = await open(file);
    if (m.duration < 5) throw new Error("This video is shorter than 5 seconds.");
    if (m.duration > 5 * 3600) throw new Error("This video is longer than 5 hours, more than a browser can hold. Cut it in parts, or use the Windows app.");
    S.m = m; S.clips = []; S.on = -1; S.sel = null; S.pcm = null; S.env = null;
    S.url = URL.createObjectURL(file); $("vid").src = S.url;
    $("fname").textContent = file.name; $("fmeta").textContent = `${time(m.duration)}, ${m.width} × ${m.height}`;
    page(true); marks(); list(); editor(); wave(); $("findErr").textContent = m.noSound === "none" ? "This video has no sound, so there is nothing to listen to. You can still mark moments yourself." : m.noSound ? "This browser can't read this video's sound. You can still mark moments yourself, but they will be silent." : "";
    await run("Reading the sound", async (p, stopped) => { const r = await readSound(m, p, stopped); S.pcm = r.pcm; S.env = r.env; });
    wave();
  } catch (x) { $(S.m ? "findErr" : "openErr").textContent = x.name === "AbortError" ? "" : x.message; }
  opening = false; drop.querySelector("b").textContent = "Choose a video";
}
function page(work) {
  $("work").hidden = !work; $("start").hidden = work;
  document.querySelectorAll("[data-homeonly],[data-home]").forEach(n => n.hidden = work); scrollTo(0, 0);
}
$("another").onclick = () => {
  if (S.clips.length && !confirm("Leave this video? Its clips are gone unless you saved them.")) return;
  S.job?.abort(); $("vid").pause(); $("vid").removeAttribute("src"); $("vid").load(); URL.revokeObjectURL(S.url); S.m?.input.dispose();
  Object.assign(S, {m: null, pcm: null, env: null, clips: [], on: -1}); page(false);
};
addEventListener("beforeunload", e => { if (S.clips.some(c => !c.done)) e.preventDefault(); });

/* ---------- something is being done */
async function run(text, work) {
  const c = new AbortController(); S.job = c;
  $("busy").hidden = false; $("go").disabled = true; $("busyText").textContent = text; $("busyBar").style.width = "0";
  try { return await work((p, t) => { $("busyBar").style.width = Math.round(p * 100) + "%"; if (t) $("busyText").textContent = t; }, () => c.signal.aborted, c.signal); }
  finally { S.job = null; $("busy").hidden = true; $("go").disabled = !S.pcm || !S.m?.audio; editor(); }
}
$("stop").onclick = () => S.job?.abort();

/* ---------- the sound, with the clips on it */
function wave() {
  const c = $("wave"), w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return;
  c.width = w * d; c.height = h * d; const x = c.getContext("2d"); x.scale(d, d); x.fillStyle = S.env ? "#A08B7E" : "#4A3A31";
  const bars = Math.floor(w / 4), top = S.env ? Math.max(.02, ...Array.from({length: bars}, (_, i) => peak(i, bars))) : 1;
  for (let i = 0; i < bars; i++) { const v = S.env ? Math.max(3, (peak(i, bars) / top) ** .7 * (h - 6)) : 3; x.fillRect(i * 4, (h - v) / 2, 2.5, v); }
}
const peak = (i, n) => { let v = 0; const a = Math.floor(i * S.env.length / n), b = Math.max(a + 1, Math.floor((i + 1) * S.env.length / n)); for (let j = a; j < b; j++) if (S.env[j] > v) v = S.env[j]; return v; };
function marks() {
  const pc = t => t / S.m.duration * 100 + "%";
  $("marks").replaceChildren(...S.clips.map((c, i) => { const b = el("button", {type: "button", className: "mark", onclick: () => choose(i), title: c.hook || c.title || `Clip ${i + 1}`}, el("span", {textContent: i + 1})); b.style.left = pc(c.start); b.style.width = pc(c.end - c.start); b.setAttribute("aria-pressed", i === S.on); b.setAttribute("aria-label", `Clip ${i + 1}, ${time(c.start)} to ${time(c.end)}`); return b; }),
    ...(S.sel ? [(() => { const b = el("i", {className: "mark sel"}); b.style.left = pc(S.sel[0]); b.style.width = pc(S.sel[1] - S.sel[0]); return b; })()] : []));
  const long = S.sel ? S.sel[1] - S.sel[0] : 0, b = $("addSel");
  b.hidden = !S.sel; b.textContent = `Make a clip of these ${Math.round(long)} seconds`;
}
let from = null;
const at = e => { const r = $("waveBox").getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * S.m.duration; };
$("waveBox").onpointerdown = e => { if (e.target.closest("button")) return; from = at(e); S.sel = null; $("waveBox").setPointerCapture(e.pointerId); };
$("waveBox").onpointermove = e => { if (from === null) return; const t = at(e); S.sel = Math.abs(t - from) * $("waveBox").clientWidth / S.m.duration > 4 ? [Math.min(from, t), Math.min(Math.max(from, t), Math.min(from, t) + 180)] : null; marks(); };
$("waveBox").onpointerup = e => {
  if (from === null) return; const t = at(e); from = null;
  if (!S.sel) S.sel = [Math.max(0, t - 15), Math.min(S.m.duration, t + 15)];         // a tap: thirty seconds around it
  if (S.sel[1] - S.sel[0] < 3) S.sel[1] = Math.min(S.m.duration, S.sel[0] + 3);
  marks();
};
$("addSel").onclick = async () => { const [a, b] = S.sel; S.sel = null; S.clips.push(make({start: +a.toFixed(2), end: +b.toFixed(2)})); choose(S.clips.length - 1); if (ai.key && S.m.audio && S.pcm) await write(S.clips.at(-1)); };
new ResizeObserver(() => { if (S.m) wave(); }).observe($("waveBox"));

/* ---------- finding */
const make = c => ({hook: "", title: "", tags: [], phrases: [], score: null, style: store(localStorage, "sc_style") in STYLES ? store(localStorage, "sc_style") : "bounce", layout: S.m.width <= S.m.height ? "crop" : "blur", pan: .5, cam: S.clips.find(x => x.cam)?.cam || null, captions: true, ...c});
const wish = () => { const [min, max] = $("len").value.split("-").map(Number); return {min, max, count: +$("count").value, lang: $("lang").value, focus: $("focus").value.trim(), name: S.m.file.name}; };
$("lang").append(...Object.entries(LANGS).map(([value, textContent]) => el("option", {value, textContent}))); $("lang").value = store(localStorage, "sc_lang") || ""; $("lang").onchange = () => { store(localStorage, "sc_lang", $("lang").value); editor(); };
$("findForm").onsubmit = async e => {
  e.preventDefault(); if (S.job || !S.pcm) return;
  if (S.clips.length && !confirm("Look again? The clips you have now are replaced.")) return;
  $("findErr").textContent = ""; const o = wish(), m = S.m;
  try {
    await run("Listening for moments", async (p, stopped, signal) => {
      const found = ai.key ? await pick({...ai, signal}, S.pcm, m.duration, o, (x, t) => p(x * .6, t)) : loudest(S.env, S.pcm, m.duration, o, ENV);
      if (!found.length) throw new Error(ai.key ? "Nothing stood out in this video. Say what to look for, or drag across the sound to mark a moment yourself." : "Nothing in this video is much louder than the rest. Drag across the sound to mark a moment yourself, or add an AI key.");
      S.clips = found.map(make); choose(0);
      if (ai.key) for (const [i, c] of S.clips.entries()) {
        p(.6 + .4 * i / S.clips.length, `Writing captions, clip ${i + 1} of ${S.clips.length}`);
        try { await fill(c, o, signal); } catch (x) { if (x.name === "AbortError" || /key|allowance/.test(x.message)) throw x; c.err = x.message; }
        if (c === S.clips[S.on]) refresh(); else { list(); marks(); }
      }
    });
  } catch (x) { if (x.name !== "AbortError") $("findErr").textContent = x.message; }
};
async function fill(c, o, signal, cut = true) { Object.assign(c, await listen({...ai, signal}, S.pcm, S.m.duration, c, o, cut)); c.err = c.phrases.length ? "" : "Nobody talks in this clip, so it has no captions."; c.done = false; }
async function write(c) {
  if (S.job) return; $("findErr").textContent = "";
  try { await run("Writing captions", (p, s, signal) => { p(.3); return fill(c, wish(), signal, false); }); } catch (x) { if (x.name !== "AbortError") $("findErr").textContent = x.message; }
  if (c === S.clips[S.on]) refresh();
}
function list() {
  $("list").replaceChildren(...(S.clips.length ? [el("h2", {textContent: S.clips.length === 1 ? "1 clip" : `${S.clips.length} clips`})] : []), ...S.clips.map((c, i) => {
    const b = el("button", {type: "button", className: "item", onclick: () => choose(i)}, el("span", {className: "n", textContent: i + 1}), el("b", {textContent: c.hook || c.title || "Clip without a heading"}),
      c.score != null && c.phrases.length ? el("em", {textContent: c.score, title: "How likely a stranger keeps watching, as the AI sees it"}) : null, el("small", {textContent: `${time(c.start)}, ${Math.round(c.end - c.start)} seconds${c.done ? ", saved" : ""}`}));
    b.setAttribute("aria-pressed", i === S.on); return b;
  }));
}

/* ---------- playing */
const vid = $("vid"), view = $("view").getContext("2d", {alpha: false}), cur = () => S.clips[S.on];
let pl = null;
const ICON = {play: "M8 5v14l11-7z", pause: "M7 5h4v14H7zM13 5h4v14h-4z"};
const icon = n => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", 22); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", ICON[n]); p.setAttribute("fill", "currentColor"); s.append(p); return s; };
async function choose(i) { S.on = i; vid.pause(); vid.currentTime = cur().start; $("work").querySelector(".play").hidden = false; refresh(); }
async function refresh() { marks(); list(); editor(); await replan(); }
async function replan() { const c = cur(); if (!c) return; await Promise.all(fontsOf(c).map(loadFont)).catch(() => {}); if (c === cur()) { pl = plan(c); paint(); } }
function paint() {
  const c = cur(); if (!c || !pl) return; const t = Math.max(0, vid.currentTime - c.start);
  frame(view, vid.readyState > 1 ? vid : null, c, pl, vid.paused && t < .3 ? .3 : t);
  $("seek").value = t / (c.end - c.start) * 1000; $("clock").textContent = `${time(t)} / ${time(c.end - c.start)}`; $("head").style.left = vid.currentTime / S.m.duration * 100 + "%";
}
(function loop() { const c = cur(); if (c && S.m && !vid.paused) { if (vid.currentTime >= c.end - .02) { vid.pause(); vid.currentTime = c.start; } paint(); } requestAnimationFrame(loop); })();
vid.onseeked = vid.onloadeddata = paint;
vid.onplay = vid.onpause = () => { $("playBtn").replaceChildren(icon(vid.paused ? "play" : "pause")); $("playBtn").ariaLabel = vid.paused ? "Play" : "Pause"; };
$("playBtn").append(icon("play")); $("playBtn").onclick = () => { const c = cur(); if (!c) return; if (vid.currentTime < c.start - .1 || vid.currentTime >= c.end - .1) vid.currentTime = c.start; vid.paused ? vid.play().catch(() => { $("findErr").textContent = "This browser can't play this video here, but it can still make the clip."; }) : vid.pause(); };
$("seek").oninput = e => { const c = cur(); if (c) vid.currentTime = c.start + e.target.value / 1000 * (c.end - c.start); };

/* ---------- fixing and saving */
function editor() {
  const box = $("edit"), c = cur(); $("go").textContent = S.clips.length ? "Look again" : "Find clips"; $("go").classList.toggle("again", !!S.clips.length); $("seek").disabled = $("playBtn").disabled = !c;
  if (!c) return box.replaceChildren(el("p", {className: "none", textContent: S.m ? "Your clip's heading, captions and style show up here." : ""}));
  const change = (again = true) => { c.done = false; list(); again ? replan() : paint(); };
  const field = (t, n) => el("label", {textContent: t}, n);
  const hook = el("input", {value: c.hook, maxLength: 70, placeholder: "No heading", oninput: () => { c.hook = hook.value; change(); }});
  const chips = el("div", {className: "chips"}, ...Object.entries(STYLES).map(([k, s]) => { const b = el("button", {type: "button", textContent: s.name, onclick: () => { c.style = k; store(localStorage, "sc_style", k); change(); [...chips.children].forEach(x => x.setAttribute("aria-pressed", x === b)); }}); b.setAttribute("aria-pressed", c.style === k); return b; }));
  chips.setAttribute("role", "group"); chips.ariaLabel = "Caption style";
  const lay = el("select", {onchange: () => { if (lay.value === "cam" && !c.cam) { lay.value = c.layout; return camera(c); } c.layout = lay.value; change(false); editor(); }}, ...Object.entries(LAYOUTS).map(([value, textContent]) => el("option", {value, textContent, selected: c.layout === value})));
  const pan = el("input", {type: "range", min: 0, max: 100, value: c.pan * 100, oninput: () => { c.pan = pan.value / 100; c.done = false; paint(); }});
  const trim = (t, k) => { const v = el("b", {textContent: time(c[k]) + "." + Math.floor(c[k] * 10 % 10)}), move = d => { const n = Math.max(0, Math.min(S.m.duration, c[k] + d)), len = k === "start" ? c.end - n : n - c.start; if (len < 3 || len > 180) return; c[k] = +n.toFixed(2); vid.currentTime = k === "start" ? c.start : Math.max(c.start, c.end - 2); c.done = false; refresh(); };
    return el("div", {className: "trim"}, el("span", {textContent: t}), v, ...[-.5, .5].map(d => { const b = el("button", {type: "button", className: "ghost dark", textContent: d < 0 ? "−½ s" : "+½ s", onclick: () => move(d)}); b.ariaLabel = `${t} half a second ${d < 0 ? "earlier" : "later"}`; return b; })); };
  const inside = c.phrases.filter(p => p.end > c.start && p.start < c.end);
  const caps = inside.length ? el("div", {className: "caps"}, ...inside.map(p => { const i = el("input", {value: p.text, oninput: () => { p.text = i.value; change(); }}); i.ariaLabel = `Caption at ${time(p.start - c.start)}`; if (/[\u0600-\u06FF]/.test(p.text)) i.dir = "rtl"; return el("div", {}, el("button", {type: "button", textContent: time(p.start - c.start), title: "Go here", onclick: () => { vid.currentTime = Math.max(c.start, p.start + .05); }}), i); })) : null;
  const again = ai.key && S.m.audio && S.pcm ? el("button", {type: "button", className: "ghost dark", disabled: !!S.job, textContent: `${inside.length ? "Write captions again" : "Write captions"}${$("lang").value ? " in " + LANGS[$("lang").value] : ""}`, onclick: () => write(c)}) : null;
  const save = el("button", {type: "button", className: "btn primary", disabled: S.saving, textContent: "Save clip as MP4", onclick: () => download(c, save, bar)}), bar = el("div", {className: "bar", hidden: true}, el("i"));
  const post = [c.title || c.hook, c.tags.map(t => "#" + t).join(" ")].filter(Boolean).join("\n");
  const copy = post ? el("button", {type: "button", className: "ghost dark", textContent: "Copy title and hashtags", onclick: async () => { try { await navigator.clipboard.writeText(post); copy.textContent = "Copied"; } catch { copy.textContent = "This browser didn't allow copying"; } }}) : null;
  box.replaceChildren(el("div", {className: "grp"}, save, bar, el("p", {className: "err", id: "saveErr", role: "alert"}), copy), field("Heading", hook), el("div", {className: "grp"}, el("h2", {textContent: "Style"}), chips),
    el("div", {className: "grp"}, field("Picture", lay), c.layout !== "blur" && S.m.width / S.m.height > .58 ? field("Which part to show", pan) : null, c.layout === "cam" ? el("button", {type: "button", className: "ghost dark", textContent: "Move the facecam box", onclick: () => camera(c)}) : null),
    el("div", {className: "grp"}, el("h2", {textContent: "Cut"}), trim("Starts", "start"), trim("Ends", "end")),
    el("div", {className: "grp"}, el("h2", {textContent: "Captions"}), c.err ? el("p", {className: "note", textContent: c.err}) : null, !inside.length && !c.err ? el("p", {className: "note", textContent: ai.key ? "No captions yet." : "Captions need an AI key, because the AI is what listens to the words."}) : null, caps, again));
}
async function download(c, b, bar) {
  if (S.saving) return; S.saving = true; vid.pause(); b.disabled = true; bar.hidden = false; const err = () => $("saveErr"); err().textContent = "";
  try {
    await Promise.all(fontsOf(c).map(loadFont)); const copy = structuredClone(c), p = plan(copy);
    const r = await render(S.m, copy.start, copy.end, (x, img, t) => frame(x, img, copy, p, t), v => { bar.firstChild.style.width = v * 100 + "%"; b.textContent = `Making the clip, ${Math.round(v * 100)}%`; }, () => !S.m);
    const name = (c.hook || c.title || `Clip ${S.clips.indexOf(c) + 1}`).replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim().slice(0, 60) || "SuluClip";
    const a = el("a", {href: URL.createObjectURL(r.blob), download: name + ".mp4"}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    c.done = true; S.last = r; S.saving = false; list(); editor();
    if (r.codec !== "avc") err().textContent = "Saved. This browser can't write the most common video kind (H.264), so some apps may refuse the file. Chrome or Edge on Windows or Mac can.";
  } catch (x) { S.saving = false; if (S.m) { editor(); if (x.name !== "AbortError") err().textContent = "The clip couldn't be made: " + x.message; } }
}

/* ---------- the facecam */
let cam = null, camFor = null, camFrom = null;
function camera(c) {
  camFor = c; cam = c.cam; const p = $("camPic"); p.width = Math.min(1280, S.m.width); p.height = p.width * S.m.height / S.m.width; p.getContext("2d").drawImage(vid, 0, 0, p.width, p.height); camLook(); $("camDlg").showModal();
}
function camLook() { const s = $("camSel").style; $("camSave").disabled = !cam; s.display = cam ? "block" : "none"; if (cam) { s.left = cam.x * 100 + "%"; s.top = cam.y * 100 + "%"; s.width = cam.w * 100 + "%"; s.height = cam.h * 100 + "%"; } }
const camAt = e => { const r = $("camPic").getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
const camEl = $("camPic").parentElement;
camEl.onpointerdown = e => { camFrom = camAt(e); camEl.setPointerCapture(e.pointerId); };
camEl.onpointermove = e => { if (!camFrom) return; const [x, y] = camAt(e), [a, b] = camFrom, w = Math.abs(x - a), h = Math.abs(y - b); cam = w > .04 && h > .04 ? {x: Math.min(a, x), y: Math.min(b, y), w, h} : null; camLook(); };
camEl.onpointerup = () => { camFrom = null; };
$("camClose").onclick = () => $("camDlg").close();
$("camSave").onclick = () => { camFor.cam = cam; camFor.layout = "cam"; camFor.done = false; $("camDlg").close(); editor(); paint(); };

/* ---------- the sample clip on the home page: drawn by the same code as the real ones */
(async () => {
  const lines = ["Wait, wait, look at", "the clock. We have", "nine seconds left", "and he just walks", "away from it?", "No way he did that!"], c = {start: 0, end: 11, hook: "Nine seconds left and he does this", style: "bounce", layout: "crop", phrases: lines.map((text, i) => ({text, start: .5 + i * 1.7, end: 2 + i * 1.7}))};
  const x = $("demo").getContext("2d", {alpha: false}), pic = new OffscreenCanvas(108, 192), g = pic.getContext("2d"), full = new OffscreenCanvas(1080, 1920), f = full.getContext("2d", {alpha: false});
  let p = null; const set = async k => { c.style = k; await Promise.all(fontsOf(c).map(loadFont)); p = plan(c); [...$("demoStyles").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.k === k)); if (still) draw(2.6); };
  $("demoStyles").append(...["bounce", "hype", "box", "karaoke", "word"].map(k => el("button", {type: "button", textContent: STYLES[k].name, onclick: () => set(k)}))); [...$("demoStyles").children].forEach((b, i) => { b.dataset.k = ["bounce", "hype", "box", "karaoke", "word"][i]; });
  const draw = t => {
    g.fillStyle = "#2A3B52"; g.fillRect(0, 0, 108, 192);
    for (const [r, col, sx, sy, sp] of [[70, "#C2562D", 30, 60, .5], [60, "#F0A35B", 90, 130, .37], [50, "#5C7FA3", 60, 190, .61]]) { const gx = sx + Math.sin(t * sp) * 22, gy = sy + Math.cos(t * sp * 1.3) * 18, q = g.createRadialGradient(gx, gy, 0, gx, gy, r); q.addColorStop(0, col); q.addColorStop(1, col + "00"); g.fillStyle = q; g.fillRect(0, 0, 108, 192); }
    frame(f, pic, c, p, t); x.imageSmoothingQuality = "high"; x.drawImage(full, 0, 0, 540, 960);
  };
  await set("bounce").catch(() => {});
  const t0 = performance.now(); let last = 0;
  (function loop(now) { if (!still && p && !$("start").hidden && now - last > 30) { last = now; draw(((now - t0) / 1000) % 11); } requestAnimationFrame(loop); })(t0);
})();

// The Windows download is only offered when its page can really be opened by everyone.
fetch("https://api.github.com/repos/kanwarjotsahota01-a11y/SuluClip/releases/latest").then(r => { $("winGet").hidden = !r.ok; }).catch(() => {});
keyLook(); $("go").disabled = true;
if (!("VideoEncoder" in window)) $("openErr").textContent = "This browser can't make video files. Use the newest Chrome, Edge or Safari.";
