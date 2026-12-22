// Speech to text on this device: OpenAI's Whisper (MIT), run by Transformers.js. In a worker, so the page stays alive.
import {pipeline, env} from "../vendor/speech/transformers.js";
env.allowLocalModels = false;
env.useWasmCache = false;          // it would start the engine from a blob: address, which this site forbids; the browser caches the file anyway
env.backends.onnx.wasm.wasmPaths = {mjs: "/vendor/speech/ort-wasm-simd-threaded.mjs", wasm: "/vendor/speech/ort-wasm-simd-threaded.wasm"};
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)) : 1;
env.backends.onnx.wasm.proxy = false;
let ready;
const load = () => ready ??= (() => {
  const files = {};
  return pipeline("automatic-speech-recognition", "onnx-community/whisper-base_timestamped", {device: "wasm", dtype: "q8", progress_callback: p => {
    if (p.status !== "progress" || !p.total) return;
    files[p.file] = [p.loaded, p.total];
    const all = Object.values(files), got = all.reduce((n, f) => n + f[0], 0), total = Math.max(77e6, all.reduce((n, f) => n + f[1], 0));
    postMessage({type: "loading", part: Math.min(1, got / total)});
  }}).catch(e => { ready = null; throw e; });
})();
onmessage = async ({data: {id, sound, language}}) => {
  try {
    const hear = await load(); postMessage({type: "hearing"});
    const out = await hear(sound, {language, task: "transcribe", return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5});
    postMessage({type: "done", id, words: (out.chunks || []).map(c => ({w: c.text.trim(), s: c.timestamp[0], e: c.timestamp[1]}))});
  } catch (e) { postMessage({type: "failed", id, why: String(e?.message || e)}); }
};
