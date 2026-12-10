// Vocal separation in the browser with HTDemucs (via demucs-web + onnxruntime-web).
// The model (~170 MB) downloads once from Hugging Face and is kept in Chrome's cache.
import * as ort from '../vendor/ort/ort.webgpu.min.mjs';
import { DemucsProcessor, CONSTANTS } from './demucs/index.js';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
// GitHub Pages can't send the headers multi-threading needs, so use one CPU thread as fallback.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 4) : 1;

const MODEL_URL = CONSTANTS.DEFAULT_MODEL_URL;
const CACHE = 'pitchmap-models-v1';
let proc = null;

async function fetchModel(onStatus, onProg) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}
  if (cache) {
    const hit = await cache.match(MODEL_URL);
    if (hit) { onStatus('Loading the vocal-remover model…'); return await hit.arrayBuffer(); }
  }
  onStatus('Downloading the vocal-remover model (one time only, about 170 MB)…');
  let res;
  try { res = await fetch(MODEL_URL); }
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
  return buf.buffer;
}

export async function separateVocals(stereo44k, onStatus, onProg) {
  if (!proc) {
    const model = await fetchModel(onStatus, onProg);
    onStatus('Starting the vocal remover…');
    let progressCb = () => {};
    proc = new DemucsProcessor({ ort, onProgress: p => progressCb(p) });
    try { await proc.loadModel(model); }
    catch (e) { proc = null; throw new Error('The vocal remover could not start in this browser: ' + e.message); }
    proc._setProgress = f => { progressCb = f; };
  }
  const L = stereo44k.getChannelData(0), R = stereo44k.numberOfChannels > 1 ? stereo44k.getChannelData(1) : L;
  const mins = (L.length / 44100 / 60).toFixed(1);
  onStatus('Removing instruments from ' + mins + ' min of audio… (keep this tab open)');
  proc._setProgress(p => { onProg(p.progress); onStatus('Removing instruments… ' + Math.round(p.progress * 100) + '%'); });
  const out = await proc.separate(L, R);
  const v = out.vocals, mono = new Float32Array(v.left.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (v.left[i] + v.right[i]) / 2;
  return mono;
}
