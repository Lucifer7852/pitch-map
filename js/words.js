/* Pitch Map: check the lyrics against the words actually sung (speech recognition, runs in the browser) */
const ASR_LIB="https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5/dist/transformers.min.js",ASR_MODEL="Xenova/whisper-tiny.en";
let asrPipe=null;const lyricBusy={};
async function hearWords(sg,onStatus){
  const v=await kvGet("voc:"+sg.id);if(!v||!v.pcm)throw new Error("The singing of this song is not stored in the app. Import it again first.");
  onStatus&&onStatus("Loading the speech model (about 40 MB the first time)…");
  if(!asrPipe){const T=await import(ASR_LIB);asrPipe=await T.pipeline("automatic-speech-recognition",ASR_MODEL,{dtype:"q8"});}
  const out=[],CH=28,total=v.pcm.length/v.sr;
  for(let s=0;s<total;s+=CH){onStatus&&onStatus("Listening to the words… "+Math.round(100*s/total)+"%");
    const a=Math.round(s*v.sr),b=Math.min(v.pcm.length,Math.round((s+CH+1.5)*v.sr)),n=Math.round((b-a)*16000/v.sr),x=new Float32Array(n);let pk=0;
    for(let i=0;i<n;i++){const p=a+i*v.sr/16000,j=Math.floor(p),f=p-j;x[i]=((v.pcm[j]||0)*(1-f)+(v.pcm[j+1]||0)*f)/32768;if(Math.abs(x[i])>pk)pk=Math.abs(x[i]);}
    if(pk<0.02)continue; // silence
    let r=null;try{r=await asrPipe(x,{return_timestamps:"word"});}catch(e){continue;}
    for(const c of (r.chunks||[])){const t=c.timestamp&&c.timestamp[0];if(t==null||t>=CH)continue;
      const w=c.text.toLowerCase().replace(/[^a-z']/g,"");if(w)out.push([w,+(s+t).toFixed(2)]);}
    await new Promise(q=>setTimeout(q,0));}
  return out;
}
function sameWord(a,b){if(a===b)return true;a=a.replace(/'/g,"");b=b.replace(/'/g,"");if(a===b)return true;
  if(Math.min(a.length,b.length)<4||Math.abs(a.length-b.length)>1)return false;
  if(a.length===b.length){let d=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])d++;return d<=1;}
  if(a.length>b.length){const t=a;a=b;b=t;}for(let i=0;i<b.length;i++)if(b.slice(0,i)+b.slice(i+1)===a)return true;return false;}
function scoreLyrics(sg,heard){
  const d=sg.lrcOffset||0,lines=[];let W=0,H=0;
  sg.lrc.forEach((L,i)=>{const want=L.text.toLowerCase().replace(/[^a-z' ]/g," ").split(/\s+/).filter(Boolean);
    const t0=L.t+d-2.5,t1=(i+1<sg.lrc.length?sg.lrc[i+1].t+d:L.t+d+15)+2.5;
    const pool=heard.filter(h=>h[1]>=t0&&h[1]<=t1).map(h=>h[0]);let hit=0;
    for(const w of want){const k=pool.findIndex(p=>sameWord(p,w));if(k>=0){hit++;pool.splice(k,1);}}
    W+=want.length;H+=hit;lines.push({t:L.t+d,n:want.length,hit});});
  return {pct:W?Math.round(100*H/W):0,lines};
}
async function checkLyrics(sg,quiet){
  if(lyricBusy[sg.id])return;lyricBusy[sg.id]=true;
  const say=t=>{if(song===sg){const m=document.getElementById("lyrMsg");if(m)m.textContent=t;}};
  try{
    const heard=await hearWords(sg,say);sg.heard=heard;
    if(quiet&&!sg.anch&&typeof realign==="function"){try{say("Placing the dots with the heard words…");await realign(sg,sg.lrc);}catch(e){}} // fresh import: redo the dots now that the word times are known
    const r=scoreLyrics(sg,heard);
    sg.lines.forEach(l=>{l.notes=(l.notes||[]).filter(nt=>!(nt.auto&&/^(words|fewer|no singing)/.test(nt.text)));});
    let flagged=0;
    r.lines.forEach(L=>{if(!(L.hit===0&&L.n>=4)&&!(L.n>=6&&L.hit/L.n<0.25))return; // only clear misses: the model mishears long held notes
      for(const row of sg.lines){if(!row.ts||!row.ts.length)continue;const last=row.te[row.te.length-1];if(L.t>last+0.3)continue;
        let bi=0;row.ts.forEach((t,i)=>{if(Math.abs(t-L.t-0.3)<Math.abs(row.ts[bi]-L.t-0.3))bi=i;});
        row.notes.push({i:bi,text:"words heard here differ: check",auto:true});flagged++;break;}});
    sg.lyricCheck={pct:r.pct,flagged,at:Date.now(),v:2};
    save();if(song===sg){render();say(lyricLine(sg));}
  }catch(e){if(!quiet)say("⚠ Lyrics check: "+(e.message||e));sg.lyricCheckErr=1;}
  lyricBusy[sg.id]=false;
}
function lyricLine(sg){const c=sg.lyricCheck;if(!c)return "";
  return "Lyrics check: "+c.pct+"% of the words were heard in the recording"+(c.pct<45?". These lyrics may not match this recording.":c.flagged?". "+c.flagged+" line"+(c.flagged===1?"":"s")+" marked in red to check.":". All lines look right.");}
(function(){const ra1=renderActions;renderActions=function(){ra1.apply(this,arguments);
  const box=document.getElementById("actions");if(!box||!song||!song.lrc)return;
  if(!document.getElementById("lyrBtn")){const b=document.createElement("button");b.className="btn";b.id="lyrBtn";b.textContent="✓ Check lyrics against the recording";b.onclick=()=>checkLyrics(song);
    const msg=document.getElementById("actMsg");if(msg&&msg.parentElement===box)box.insertBefore(b,msg);else box.appendChild(b);}
  let m=document.getElementById("lyrMsg");if(!m){m=document.createElement("div");m.id="lyrMsg";m.style.cssText="font-size:12px;color:var(--muted,#777);margin-top:4px;flex-basis:100%";box.appendChild(m);}
  if(song.lyricCheck&&!lyricBusy[song.id])m.textContent=lyricLine(song);
  // first time a song with stored singing is opened: check it quietly in the background
  if(!song.lyricCheck&&!song.lyricCheckErr&&!lyricBusy[song.id]&&song.v2){const sg=song;kvGet("voc:"+sg.id).then(v=>{if(v&&v.pcm&&song===sg&&!(typeof S!=="undefined"&&S.running))checkLyrics(sg,true);});}};
  try{renderActions();}catch(e){}})();
