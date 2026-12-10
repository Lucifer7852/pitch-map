// Vocal separation in the browser with HTDemucs (via demucs-web + onnxruntime-web 1.23.2, JSEP build).
// The model (~170 MB) downloads once from Hugging Face and is kept in Chrome's cache.
// Tries the graphics chip (WebGPU) first; if that fails, falls back to the CPU (WASM) and remembers it.
import * as ort from '../vendor/ort/ort.min.mjs?v=3';
import { DemucsProcessor, CONSTANTS } from './demucs/index.js?v=3';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
// Multi-threading needs cross-origin isolation (provided by coi-serviceworker.js); otherwise one thread.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;

const MODEL_URL = CONSTANTS.DEFAULT_MODEL_URL;
const CACHE = 'pitchmap-models-v1';
const PREF = 'pitchmap.sepBackend';
let modelBytes = null, proc = null, procBackend = null, progressCb = () => {};

async function fetchModel(onStatus, onProg) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}
  if (cache) {
    const hit = await cache.match(MODEL_URL);
    if (hit) { onStatus('Loading the vocal-remover model…'); return new Uint8Array(await hit.arrayBuffer()); }
  }
  onStatus('Downloading the vocal-remover model (one time only, about 170 MB)…');
  let res;
  try { res = await fetch(MODEL_URL, { mode: 'cors' }); }
  catch (e) { throw new Error('Could not download the vocal-remover model. Check your internet connection and try again.'); }
  if (!res.ok) throw new Error('Could not download the vocal-remover model (' + res.status + ').');
  const total = +res.headers.get('Content-Length') || 172e6;
  const reader = res.body.getReader(), chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProg(Math.min(1, got / total));
    onStatus('Downloading the vocal-remover model (one time only): ' + Math.round(got / 1e6) + ' of ' + Math.round(total / 1e6) + ' MB');
  }
  const buf = new Uint8Array(got); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  if (cache) { try { await cache.put(MODEL_URL, new Response(buf.slice(0), { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) {} }
  return buf;
}

async function makeProc(backend, onStatus) {
  if (proc && procBackend === backend) return proc;
  if (proc && proc.session) { try { await proc.session.release(); } catch (e) {} }
  proc = null;
  onStatus(backend === 'webgpu' ? 'Starting the vocal remover on the graphics chip…' : 'Starting the vocal remover on the CPU (slower, but reliable)…');
  const p = new DemucsProcessor({
    ort, onProgress: x => progressCb(x),
    sessionOptions: backend === 'webgpu'
      ? { executionProviders: ['webgpu'], graphOptimizationLevel: 'basic' }
      : { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
  });
  await p.loadModel(modelBytes.slice().buffer);
  proc = p; procBackend = backend;
  return p;
}

export async function separateVocals(stereo44k, onStatus, onProg) {
  if (!modelBytes) modelBytes = await fetchModel(onStatus, onProg);
  const L = stereo44k.getChannelData(0), R = stereo44k.numberOfChannels > 1 ? stereo44k.getChannelData(1) : L;
  const mins = L.length / 44100 / 60;
  let pref = null; try { pref = localStorage.getItem(PREF); } catch (e) {}
  const order = (pref === 'wasm' || !('gpu' in navigator)) ? ['wasm'] : ['webgpu', 'wasm'];
  let lastErr = null;
  for (const backend of order) {
    try {
      const p = await makeProc(backend, onStatus);
      const label = backend === 'webgpu' ? '' : ' on the CPU (about ' + Math.max(1, Math.round(mins * (self.crossOriginIsolated ? 1.5 : 6))) + ' min)';
      progressCb = x => { onProg(x.progress); onStatus('Removing instruments' + label + '… ' + Math.round(x.progress * 100) + '% (keep this tab open)'); };
      onStatus('Removing instruments' + label + '… (keep this tab open)');
      const out = await p.separate(L, R);
      const v = out.vocals, mono = new Float32Array(v.left.length);
      let peak = 0;
      for (let i = 0; i < mono.length; i++) { mono[i] = (v.left[i] + v.right[i]) / 2; const a = Math.abs(mono[i]); if (a > peak) peak = a; }
      if (!(peak > 0) || !isFinite(peak)) throw new Error('The vocal remover returned silence.');
      return mono;
    } catch (e) {
      lastErr = e;
      console.warn('Vocal remover failed on ' + backend + ':', e);
      if (backend === 'webgpu') {
        try { localStorage.setItem(PREF, 'wasm'); } catch (_) {}
        onStatus('The graphics chip route failed, switching to the CPU…');
      }
    }
  }
  throw new Error('The vocal remover failed: ' + (lastErr && lastErr.message || lastErr) + '. You can untick "Remove instruments first" and try again.');
}
