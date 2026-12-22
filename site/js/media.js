// Reading a video that stays on this device, its sound, and writing finished clips. (Mediabunny and the browser's own codecs.)
import {Input, ALL_FORMATS, BlobSource, AudioBufferSink, CanvasSink, Output, Mp4OutputFormat, OggOutputFormat, BufferTarget,
        CanvasSource, AudioBufferSource, canEncodeAudio, canEncodeVideo} from "../vendor/mediabunny.js";

export const RATE = 16000;                 // the sound kept for finding moments: mono, 16 kHz
export const ENV = 10;                     // loudness values per second
export const W = 1080, H = 1920, FPS = 30;

export async function open(file) {
  const input = new Input({source: new BlobSource(file), formats: ALL_FORMATS});
  if (!await input.canRead()) throw new Error("This file isn't a video this browser can read. Try an MP4, MOV or WebM file.");
  const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
  if (!video) throw new Error("There is no picture in this file, only sound.");
  if (!await video.canDecode()) throw new Error("This browser can't play this kind of video. Chrome and Edge know the most kinds, or save it as an ordinary MP4 (H.264) first.");
  const duration = await input.computeDuration();
  const width = await video.getDisplayWidth(), height = await video.getDisplayHeight();
  const heard = audio && await audio.canDecode() ? audio : null;
  return {file, input, video, audio: heard, noSound: !audio ? "none" : !heard ? "unreadable" : "", duration, width, height};
}

// The whole sound as 16 kHz mono, and how loud each tenth of a second is.
export async function readSound(m, progress, stopped) {
  const total = Math.ceil(m.duration * RATE), pcm = new Int16Array(total), env = new Float32Array(Math.ceil(m.duration * ENV) + 1);
  if (!m.audio) return {pcm, env};
  const sums = new Float64Array(env.length), counts = new Uint32Array(env.length);
  let shown = 0;
  for await (const {buffer, timestamp} of new AudioBufferSink(m.audio).buffers()) {
    if (stopped()) throw new DOMException("Stopped", "AbortError");
    const n = buffer.length, ch = Math.min(2, buffer.numberOfChannels), a = buffer.getChannelData(0), b = ch > 1 ? buffer.getChannelData(1) : a;
    const step = buffer.sampleRate / RATE, first = Math.round(timestamp * RATE), out = Math.floor(n / step);
    for (let i = 0; i < out; i++) {
      const from = Math.floor(i * step), to = Math.max(from + 1, Math.min(n, Math.floor((i + 1) * step)));
      let v = 0;
      for (let j = from; j < to; j++) v += a[j] + b[j];
      v /= 2 * (to - from);
      const at = first + i;
      if (at < 0 || at >= total) continue;
      pcm[at] = Math.max(-32768, Math.min(32767, v * 32767));
      const e = (at * ENV / RATE) | 0;
      sums[e] += v * v; counts[e]++;
    }
    if (performance.now() - shown > 120) { shown = performance.now(); progress(Math.min(1, timestamp / m.duration)); await new Promise(r => setTimeout(r)); }
  }
  for (let i = 0; i < env.length; i++) env[i] = counts[i] ? Math.sqrt(sums[i] / counts[i]) : 0;
  return {pcm, env};
}

function wav(pcm) {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2)), s = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); s(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, 1, true); out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  s(36, "data"); out.setUint32(40, pcm.length * 2, true);
  new Int16Array(out.buffer, 44).set(pcm);
  return out.buffer;
}

let opus;
export async function canPackSound() { return opus ??= await canEncodeAudio("opus", {numberOfChannels: 1, sampleRate: 48000, bitrate: 32000}).catch(() => false); }

// A stretch of the sound, packed small for the AI: Ogg Opus where the browser can write it, otherwise WAV.
export async function soundFor(pcm, from, to) {
  const part = pcm.subarray(Math.max(0, Math.round(from * RATE)), Math.min(pcm.length, Math.round(to * RATE)));
  if (!await canPackSound()) return {mime: "audio/wav", data: wav(part)};
  const target = new BufferTarget(), out = new Output({format: new OggOutputFormat(), target});
  const src = new AudioBufferSource({codec: "opus", bitrate: 32000});
  out.addAudioTrack(src);
  await out.start();
  const size = RATE * 5;
  for (let i = 0; i < part.length; i += size) {               // Opus wants 48 kHz: each sample stands for three, smoothed
    const p = part.subarray(i, i + size), buf = new AudioBuffer({length: p.length * 3, numberOfChannels: 1, sampleRate: 48000}), d = buf.getChannelData(0);
    for (let j = 0; j < p.length; j++) {
      const a = p[j] / 32768, b = (j + 1 < p.length ? p[j + 1] : p[j]) / 32768;
      d[j * 3] = a; d[j * 3 + 1] = a + (b - a) / 3; d[j * 3 + 2] = a + (b - a) * 2 / 3;
    }
    await src.add(buf);
  }
  await out.finalize();
  return {mime: "audio/ogg", data: target.buffer};
}

export const toBase64 = buf => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([buf]));
});

// The quietest moment between two times: where a cut is least heard.
export function quiet(pcm, lo, hi) {
  const step = RATE / 50; let best = Infinity, at = (lo + hi) / 2;
  for (let i = Math.max(0, Math.floor(lo * 50)); i < hi * 50; i++) {
    let s = 0; const from = i * step;
    if (from + step > pcm.length) break;
    for (let j = 0; j < step; j += 4) s += pcm[from + j] ** 2;
    if (s < best) { best = s; at = i / 50 + .01; }
  }
  return at;
}

export async function videoKind() {
  for (const codec of ["avc", "hevc", "vp9", "av1"]) if (await canEncodeVideo(codec, {width: W, height: H, bitrate: 8e6}).catch(() => false)) return codec;
  throw new Error("This browser can't write video files. Use the newest Chrome, Edge or Safari.");
}

let aac;
async function soundKind(channels, rate) {
  const ok = c => canEncodeAudio(c, {numberOfChannels: channels, sampleRate: rate, bitrate: 160000}).catch(() => false);
  if (await ok("aac")) return "aac";
  try { aac ??= import("../vendor/aac-encoder.js").then(x => x.registerAacEncoder()); await aac; if (await ok("aac")) return "aac"; } catch { /* Opus then */ }
  return await ok("opus") ? "opus" : "";
}

// One finished clip as an MP4. draw(ctx, picture, seconds into the clip) paints a frame.
export async function render(m, start, end, draw, progress, stopped) {
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext("2d", {alpha: false});
  const codec = await videoKind(), target = new BufferTarget();
  const out = new Output({format: new Mp4OutputFormat({fastStart: "in-memory"}), target});
  const pictures = new CanvasSource(canvas, {codec, bitrate: 9e6, keyFrameInterval: 2});
  out.addVideoTrack(pictures, {frameRate: FPS});
  let sound = null, voice = null;
  if (m.audio) {
    const parts = [];
    for await (const p of new AudioBufferSink(m.audio).buffers(start, end)) parts.push(p);
    if (parts.length) {
      const {sampleRate, numberOfChannels} = parts[0].buffer, ch = Math.min(2, numberOfChannels), kind = await soundKind(ch, sampleRate);
      if (kind) {
        sound = new AudioBuffer({length: Math.ceil((end - start) * sampleRate), numberOfChannels: ch, sampleRate});
        for (const {buffer, timestamp} of parts) for (let c = 0; c < ch; c++) {
          let at = Math.round((timestamp - start) * sampleRate), d = buffer.getChannelData(c);
          if (at < 0) { d = d.subarray(-at); at = 0; }
          if (at < sound.length) sound.getChannelData(c).set(d.subarray(0, sound.length - at), at);
        }
        voice = new AudioBufferSource({codec: kind, bitrate: 160000});
        out.addAudioTrack(voice);
      }
    }
  }
  await out.start();
  const frames = Math.round((end - start) * FPS), scale = Math.min(1, 1920 / Math.max(m.width, m.height));
  const sink = new CanvasSink(m.video, {width: Math.round(m.width * scale), height: Math.round(m.height * scale), fit: "fill", poolSize: 2});
  const times = function* () { for (let i = 0; i < frames; i++) yield start + i / FPS; };
  let i = 0, last = null, shown = 0;
  try {
    if (voice) { voice.add(sound).then(() => voice.close()); }
    for await (const got of sink.canvasesAtTimestamps(times())) {
      if (stopped()) throw new DOMException("Stopped", "AbortError");
      last = got?.canvas || last;
      draw(ctx, last, i / FPS);
      await pictures.add(i / FPS, 1 / FPS);
      i++;
      if (performance.now() - shown > 100) { shown = performance.now(); progress(i / frames); await new Promise(r => setTimeout(r)); }
    }
    pictures.close();
    await out.finalize();
  } catch (e) { await out.cancel().catch(() => {}); throw e; }
  return {blob: new Blob([target.buffer], {type: "video/mp4"}), codec, sound: !!voice};
}
