// Drawing a clip: the layout, the captions and the heading. The preview and the finished file use the same code.
import {W, H} from "./media.js";

const FONTS = {"Poppins ExtraBold": "Poppins-ExtraBold", "Poppins Black": "Poppins-Black", "Anton": "Anton-Regular", "Luckiest Guy": "LuckiestGuy-Regular",
  "Bangers": "Bangers-Regular", "Lilita One": "LilitaOne-Regular", "Titan One": "TitanOne-Regular", "Bebas Neue": "BebasNeue-Regular",
  "Mukta Mahee ExtraBold": "MuktaMahee-ExtraBold", "Noto Arabic ExtraBold": "NotoSansArabic-ExtraBold"};
const loading = {};
export const loadFont = name => loading[name] ??= new FontFace(name, `url(/fonts/${FONTS[name]}.woff2)`).load().then(f => { document.fonts.add(f); });

const base = {font: "Poppins ExtraBold", anim: "pop", color: "#FFFFFF", hi: "#FFF000", outline: 7, size: 92, per: 3, upper: true, pop: 1.12};
export const STYLES = {
  bounce: {name: "Bounce", ...base},
  hype: {name: "Hype", ...base, font: "Anton", size: 118, hi: "#FF3C3C", per: 2, pop: 1.14},
  clean: {name: "Clean", ...base, size: 72, hi: "#FFD76B", outline: 5, upper: false, per: 4, pop: 1.05},
  box: {name: "Box", ...base, anim: "box", font: "Poppins Black", size: 84, hi: "#FF2E63", outline: 5},
  fill: {name: "Fill", ...base, anim: "fill", font: "Titan One", size: 86, hi: "#4ADE80", outline: 9, upper: false, per: 4},
  word: {name: "One word", ...base, font: "Luckiest Guy", size: 138, hi: "#FFE600", outline: 9, per: 1, pop: 1.08},
  gamer: {name: "Gamer", ...base, font: "Bangers", size: 112, hi: "#22D3EE", outline: 10},
  karaoke: {name: "Karaoke", ...base, anim: "fill", font: "Lilita One", size: 96, hi: "#FFC300", outline: 9, per: 4, upper: false},
  cinema: {name: "Cinematic", ...base, anim: "none", font: "Bebas Neue", size: 88, outline: 4, per: 5},
};
export const LAYOUTS = {blur: "Whole picture, blurred edges", crop: "Fill the screen", cam: "Gameplay with facecam on top"};

const SCRIPTS = [[/[\u0A00-\u0A7F]/, "Mukta Mahee ExtraBold"], [/[\u0600-\u06FF\u0750-\u077F]/, "Noto Arabic ExtraBold"], [/[\u0900-\u097F]/, "Poppins ExtraBold"]];
const fontFor = (text, own) => SCRIPTS.find(([rx]) => rx.test(text))?.[1] || own;
export const fontsOf = clip => {
  const text = clip.phrases.map(p => p.text).join(" ");
  return [...new Set(["Poppins ExtraBold", STYLES[clip.style].font, fontFor(text, "Poppins ExtraBold"), fontFor(clip.hook || "", "Poppins ExtraBold")])];
};

// Each phrase's words over its own time, by their length; then shown a few at a time.
export function wordsOf(phrases) {
  const out = [];
  for (const p of phrases) {
    if (p.words) { out.push(...p.words.map(w => ({w: w.w, s: w.s - (p.shift || 0), e: w.e - (p.shift || 0)}))); continue; }      // each word's own moment is known
    const parts = p.text.trim().split(/\s+/).filter(Boolean), total = parts.reduce((n, w) => n + w.length + 1, 0);
    let at = p.start;
    for (const w of parts) { const d = (p.end - p.start) * (w.length + 1) / total; out.push({w, s: at, e: at + d}); at += d; }
  }
  return out;
}
export function groupsOf(words, per) {
  const out = []; let g = [];
  words.forEach((w, i) => {
    g.push(w);
    const next = words[i + 1];
    if (g.length >= per || !next || next.s - w.e > .5 || /[.!?…।]$/.test(w.w)) { out.push(g); g = []; }
  });
  return out.map((g, i) => ({words: g, s: g[0].s, e: Math.min(out[i + 1]?.[0].s ?? Infinity, g.at(-1).e + .35)}));
}

const round = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const cover = (c, img, sx, sy, sw, sh, x, y, w, h, px = .5, py = .5) => {      // that part of the picture, filling a box
  const k = Math.max(w / sw, h / sh), cw = w / k, ch = h / k;
  c.drawImage(img, sx + (sw - cw) * px, sy + (sh - ch) * py, cw, ch, x, y, w, h);
};
const small = new OffscreenCanvas(27, 48), sctx = small.getContext("2d"), mid = new OffscreenCanvas(108, 192), mctx = mid.getContext("2d");

function picture(c, img, clip) {
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
  if (!img) return;
  const iw = img.videoWidth || img.width, ih = img.videoHeight || img.height;
  if (!iw || !ih) return;
  if (clip.layout === "crop") return cover(c, img, 0, 0, iw, ih, 0, 0, W, H, clip.pan ?? .5);
  if (clip.layout === "cam" && clip.cam) {
    const top = Math.round(H * .36), b = clip.cam;
    cover(c, img, 0, 0, iw, ih, 0, top, W, H - top, clip.pan ?? .5);
    cover(c, img, b.x * iw, b.y * ih, b.w * iw, b.h * ih, 0, 0, W, top);
    c.fillStyle = "#000"; c.fillRect(0, top - 4, W, 8);
    return;
  }
  sctx.imageSmoothingQuality = mctx.imageSmoothingQuality = c.imageSmoothingQuality = "high";     // small, then large again: a blur every browser has
  cover(sctx, img, 0, 0, iw, ih, 0, 0, 27, 48);
  mctx.drawImage(small, 0, 0, 108, 192);
  c.drawImage(mid, -40, -40, W + 80, H + 80);
  c.fillStyle = "rgba(0,0,0,.28)"; c.fillRect(0, 0, W, H);
  const k = Math.min(W / iw, H / ih), w = iw * k, h = ih * k;
  c.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}

function heading(c, text, y, t) {
  const font = fontFor(text, "Poppins ExtraBold"), rtl = /[\u0600-\u06FF]/.test(text);
  let size = 62, lines;
  const wrap = () => { const o = [[]]; for (const w of text.split(/\s+/)) { if (o.at(-1).length && c.measureText([...o.at(-1), w].join(" ")).width > 860) o.push([]); o.at(-1).push(w); } return o.map(l => l.join(" ")); };
  for (;;) { c.font = `${size}px "${font}", "Poppins ExtraBold", sans-serif`; lines = wrap(); if (lines.length <= 2 && lines.every(l => c.measureText(l).width <= 900) || size <= 40) break; size -= 4; }
  const lh = size * 1.28, w = Math.max(...lines.map(l => c.measureText(l).width)) + 72, h = lh * lines.length + 40, grow = Math.min(1, .8 + t * 1.4);
  c.save(); c.translate(W / 2, y); c.scale(grow, grow); c.globalAlpha = Math.min(1, t * 8);
  c.fillStyle = "#FFF"; round(c, -w / 2, -h / 2, w, h, 26); c.fill();
  c.fillStyle = "#14100E"; c.textAlign = "center"; c.textBaseline = "middle"; c.direction = rtl ? "rtl" : "ltr";
  lines.forEach((l, i) => c.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + size * .04));
  c.restore();
}

function caption(c, g, st, y, t) {
  const all = g.words.map(w => w.w).join(" "), font = fontFor(all, st.font), own = font !== st.font, rtl = /[\u0600-\u06FF]/.test(all);
  const show = w => st.upper && !own ? w.toLocaleUpperCase() : w;
  let size = own ? Math.min(st.size, 96) : st.size, widths, gap, lines;
  c.textBaseline = "alphabetic"; c.lineJoin = "round"; c.direction = "ltr"; c.textAlign = "left";
  for (;;) {
    c.font = `${size}px "${font}", "Poppins ExtraBold", sans-serif`; gap = size * .42;
    widths = g.words.map(w => c.measureText(show(w.w)).width);
    lines = [[]]; let x = 0;
    widths.forEach((w, i) => { if (x && x + gap + w > 940) { lines.push([]); x = 0; } lines.at(-1).push(i); x += (x ? gap : 0) + w; });
    if ((lines.length <= 2 && widths.every(w => w <= 940)) || size < 40) break;
    size -= 6;
  }
  const now = g.words.findLastIndex(w => t >= w.s - .04), lh = size * 1.25;
  lines.forEach((line, li) => {
    const total = line.reduce((n, i) => n + widths[i], 0) + gap * (line.length - 1), by = y + (li - (lines.length - 1) / 2) * lh + size * .34;
    let x = W / 2 + (rtl ? total / 2 : -total / 2);
    for (const i of line) {
      const w = widths[i], left = rtl ? x - w : x, on = i === now, txt = show(g.words[i].w);
      const since = Math.max(0, t - g.words[i].s), k = on && (st.anim === "pop" || st.per === 1) ? 1 + (st.pop - 1) * Math.min(1, since / .09) : 1;
      c.save(); c.translate(left + w / 2, by - size * .34); c.scale(k, k); c.translate(-w / 2, size * .34);
      if (st.anim === "box" && on) { c.fillStyle = st.hi; round(c, -size * .16, -size * .92, w + size * .32, size * 1.2, size * .2); c.fill(); }
      c.strokeStyle = "#000"; c.lineWidth = st.outline * 2; c.strokeText(txt, 0, 0);
      c.fillStyle = (st.anim === "pop" && on) || (st.anim === "fill" && i <= now) ? st.hi : st.color;
      c.fillText(txt, 0, 0); c.restore();
      x += rtl ? -(w + gap) : w + gap;
    }
  });
}

// Everything that doesn't change from frame to frame, worked out once.
export const plan = clip => ({groups: groupsOf(wordsOf(clip.phrases.map(p => ({...p, start: p.start - clip.start, end: p.end - clip.start, shift: clip.start}))), STYLES[clip.style].per)});
export function frame(c, img, clip, pl, t) {
  picture(c, img, clip);
  const cam = clip.layout === "cam" && clip.cam;
  if (clip.hook) heading(c, clip.hook, cam ? H * .36 : clip.layout === "crop" ? 330 : 420, t);
  const g = clip.captions !== false && pl.groups.find(g => t >= g.s - .04 && t < g.e);
  if (g) caption(c, g, STYLES[clip.style], cam ? 1240 : 1400, t);
}
