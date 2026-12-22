// Captions written on this device: free, no key, no sound leaves the browser. Best for English.
import {RATE} from "./media.js";

export const SPOKEN = {en: "English", hi: "Hindi", ur: "Urdu", pa: "Punjabi", es: "Spanish", pt: "Portuguese", fr: "French", de: "German", it: "Italian", id: "Indonesian", tr: "Turkish", vi: "Vietnamese"};
export const ROUGH = ["hi", "ur", "pa"];           // the small model knows these badly
let worker = null, next = 0;

function transcribe(sound, language, say, signal) {
  worker ??= new Worker(new URL("./hear-worker.js", import.meta.url), {type: "module"});
  const w = worker, id = ++next;
  return new Promise((ok, no) => {
    let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => end(no, new Error("The speech model stopped answering. Check your internet connection, then try again."), true), 240000); };
    const end = (f, v, kill) => { clearTimeout(timer); signal?.removeEventListener("abort", stop); w.onmessage = w.onerror = null; if (kill) { w.terminate(); if (worker === w) worker = null; } f(v); };
    const stop = () => end(no, new DOMException("Stopped", "AbortError"), true);
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, {once: true}); alive();
    w.onerror = e => end(no, new Error("The speech model couldn't start in this browser." + (e.message ? " " + e.message : "")), true);
    w.onmessage = ({data: d}) => {
      alive();
      if (d.type === "loading") say(`Getting the speech model, ${Math.round(d.part * 100)}% (once)`);
      else if (d.type === "hearing") say("Writing captions on this device");
      else if (d.id !== id) return;
      else if (d.type === "done") end(ok, d.words);
      else if (console.warn("Speech model:", d.why)) return;
      else end(no, new Error(/failed to fetch(?! dynamically)|networkerror|could not locate|50\d/i.test(d.why) ? "The speech model couldn't be downloaded. Check your internet connection, then try again." : "The speech model stopped: " + d.why.slice(0, 160)), true);
    };
    w.postMessage({id, sound, language}, [sound.buffer]);
  });
}

// The words said around a clip, in short phrases, each word on its own moment.
export async function hear(pcm, dur, clip, language, say, signal) {
  const from = Math.max(0, clip.start - 1), to = Math.min(dur, clip.end + 1.5), part = pcm.subarray(Math.round(from * RATE), Math.round(to * RATE));
  let top = 0; for (let i = 0; i < part.length; i += 7) top = Math.max(top, Math.abs(part[i]));
  if (top < 150) return [];                              // silence: the model would make words up
  const gain = Math.min(8, .9 / (top / 32768)), sound = new Float32Array(part.length);
  for (let i = 0; i < part.length; i++) sound[i] = part[i] / 32768 * gain;
  const words = []; let last = 0;
  for (const {w, s, e} of await transcribe(sound, language, say, signal)) {
    if (!w || /^[[(♪*]/.test(w) || !Number.isFinite(s)) continue;
    const a = Math.max(last, s), b = Math.max(a + .08, Number.isFinite(e) ? e : a + .3);
    words.push({w, s: from + a, e: Math.min(to, from + b)}); last = b;
  }
  return phrased(words);
}
export function phrased(words) {
  const out = []; let g = [];
  words.forEach((w, i) => {
    g.push(w); const n = words[i + 1];
    if (g.length >= 4 || !n || n.s - w.e > .5 || /[.!?…।]$/.test(w.w)) { out.push({text: g.map(x => x.w).join(" "), start: g[0].s, end: g.at(-1).e, words: g}); g = []; }
  });
  return out;
}
