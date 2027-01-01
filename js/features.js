/* Pitch Map features v2: media kept in the app, synced lyrics, even rows, sing-through, karaoke.
   Loaded after the main inline script and shares its globals. */
let srcDir=null,srcOK=false,srcFiles=[];

/* ---------- media kept inside the app (IndexedDB) ---------- */
async function kvDel(k){const db=await idb();return new Promise(r=>{const t=db.transaction("kv","readwrite");t.objectStore("kv").delete(k);t.oncomplete=r;t.onerror=r;});}
const mediaUrl={}; // key -> object URL
async function mediaGetUrl(key){
  if(mediaUrl[key])return mediaUrl[key];
  let b=null;try{b=await kvGet(key);}catch(e){}
  if(!b)return null;
  return mediaUrl[key]=URL.createObjectURL(b);
}
async function mediaPut(key,blob){delete mediaUrl[key];try{await kvSet(key,blob);}catch(e){console.warn("media save failed",e);}}
async function decodeBlob(b){return await new OfflineAudioContext(2,1,44100).decodeAudioData(await b.arrayBuffer());}
// original recording: this session's cache, then the app's own storage, then the save folder
getAudio=async function(id,file){
  if(audioCache[id])return audioCache[id];
  try{const b=await kvGet("rec:"+id);if(b){audioCache[id]=await decodeBlob(b);return audioCache[id];}}catch(e){}
  if(!dirOK||!file)return null;
  try{const ad=await dir.getDirectoryHandle("recordings");const f=await (await ad.getFileHandle(file)).getFile();
    audioCache[id]=await decodeBlob(f);return audioCache[id];}catch(e){return null;}
};

/* ---------- syllables ---------- */
function syllabify(word){
  const m=word.match(/^([^A-Za-z]*)([A-Za-z']+)(.*)$/);if(!m)return [word];
  const pre=m[1],core=m[2],post=m[3],w=core.toLowerCase();
  const isV=i=>i>=0&&i<w.length&&("aeiou".includes(w[i])||(w[i]==="y"&&i>0));
  let g=[];for(let i=0;i<w.length;i++){if(isV(i)){let j=i;while(isV(j))j++;g.push([i,j]);i=j-1;}}
  const silent=new Set();
  const drop=k=>{silent.add(g[k][0]);g.splice(k,1);};
  if(g.length>1){const k=g.length-1,a=g[k][0];
    if(g[k][1]===w.length&&g[k][1]-a===1&&w[a]==="e"&&!(w[a-1]==="l"&&!isV(a-2)&&a>=2))drop(k);} // silent final e (not "-ble")
  if(g.length>1&&/[^td]ed$/.test(w)){const k=g.length-1;if(g[k][0]===w.length-2&&g[k][1]-g[k][0]===1)drop(k);}
  if(g.length>1&&/[^sxzhc]es$/.test(w)){const k=g.length-1;if(g[k][0]===w.length-2&&g[k][1]-g[k][0]===1)drop(k);}
  for(let k=g.length-2;k>=1;k--){const a=g[k][0]; // silent e before a suffix: sure-ly, love-ly, care-ful
    if(g[k][1]-a===1&&w[a]==="e"&&!isV(a-1)&&/^(ly|ful|less|ness|ment)$/.test(w.slice(a+1)))drop(k);}
  if(g.length<=1)return [word];
  const cuts=[];
  for(let k=0;k<g.length-1;k++){const a=g[k][1],b=g[k+1][0];let c;
    const se=[...silent].find(x=>x>=a&&x<b);
    if(se!==undefined)c=se+1;
    else if(b-a<=1)c=a;
    else if(b-a===2&&w[a]===w[a+1]&&/^(ing|er|est|y)/.test(w.slice(b)))c=b; // fall-ing
    else if(/^(th|sh|ch|ph|wh|ck)/.test(w.slice(a,b))&&b-a===2)c=a;
    else c=a+1;
    cuts.push(c);}
  const parts=[];let p=0;for(const c of cuts){parts.push(core.slice(p,c));p=c;}parts.push(core.slice(p));
  parts[0]=pre+parts[0];parts[parts.length-1]+=post;
  return parts.filter(Boolean);
}
function sylsOfLine(text){const out=[];text.trim().split(/\s+/).filter(Boolean).forEach(w=>{
  if(w.includes("-"))w.split("-").filter(Boolean).forEach(x=>out.push(x));else syllabify(w).forEach(x=>out.push(x));});return out;}

/* ---------- time-synced lyrics (lrclib.net) ---------- */
function parseLRC(txt){
  const out=[];(txt||"").split(/\n/).forEach(l=>{const m=l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if(m&&m[3].trim()&&!/^[♪\s()]*$/.test(m[3]))out.push({t:+m[1]*60+ +m[2],text:m[3].replace(/\([^)]*\)/g,"").trim()});});
  return out.filter(x=>x.text);
}
async function findSynced(title,artist,dur){
  const q=new URLSearchParams({track_name:title});if(artist)q.set("artist_name",artist);
  const r=await fetch("https://lrclib.net/api/search?"+q);if(!r.ok)throw new Error("Lyrics search failed ("+r.status+")");
  const list=(await r.json()).filter(x=>x.syncedLyrics||x.plainLyrics);
  if(!list.length)return null;
  const sc=x=>(x.syncedLyrics?0:1000)+(dur?Math.abs(x.duration-dur):0);
  list.sort((a,b)=>sc(a)-sc(b));
  const best=list[0];
  return {name:best.trackName,artist:best.artistName,duration:best.duration,synced:!!best.syncedLyrics,
    lines:best.syncedLyrics?parseLRC(best.syncedLyrics):null,plain:best.plainLyrics||""};
}

/* ---------- lines <-> one flat song, and even rows ---------- */
function flattenSong(sg){
  const F={syl:[],p:[],tc:[],ts:[],te:[],trace:[],beats:[],marks:[],notes:[],corr:[],pron:{},rowStarts:[],timed:true};
  sg.lines.forEach(ln=>{const o=F.syl.length,n=ln.syl.length;F.rowStarts.push(o);
    const timed=ln.tc&&ln.tc.length===n;if(!timed)F.timed=false;
    for(let i=0;i<n;i++){F.syl.push(ln.syl[i]);F.p.push(ln.p[i]);
      if(timed){F.tc.push(ln.tc[i]);
        F.ts.push(ln.ts?ln.ts[i]:(i===0?ln.t0:(ln.tc[i-1]+ln.tc[i])/2));
        F.te.push(ln.te?ln.te[i]:(i===n-1?ln.t1:(ln.tc[i]+ln.tc[i+1])/2));}}
    (ln.trace||[]).forEach(x=>F.trace.push(x));
    (ln.beats||[]).forEach(b=>F.beats.push(b+o));
    (ln.marks||[]).forEach(m=>F.marks.push({...m,a:m.a+o,b:m.b+o}));
    (ln.notes||[]).forEach(x=>F.notes.push({...x,i:x.i+o}));
    (ln.corr||[]).forEach(x=>F.corr.push({...x,i:x.i+o}));
    for(const k in (ln.pron||{}))F.pron[+k+o]=ln.pron[k];});
  const seen=new Set();F.trace=F.trace.filter(x=>!seen.has(x[0])&&seen.add(x[0])).sort((a,b)=>a[0]-b[0]);
  return F;
}
function sliceFlat(F,a,b){
  const inR=i=>i>=a&&i<b,pron={};for(const k in F.pron)if(inR(+k))pron[+k-a]=F.pron[k];
  const ln={syl:F.syl.slice(a,b),p:F.p.slice(a,b),
    beats:F.beats.filter(inR).map(i=>i-a),
    marks:F.marks.filter(m=>m.b>=a&&m.a<b).map(m=>({...m,a:Math.max(m.a,a)-a,b:Math.min(m.b,b-1)-a})),
    notes:F.notes.filter(x=>inR(x.i)).map(x=>({...x,i:x.i-a})),
    corr:F.corr.filter(x=>inR(x.i)).map(x=>({...x,i:x.i-a})),pron};
  if(F.timed){ln.tc=F.tc.slice(a,b);ln.ts=F.ts.slice(a,b);ln.te=F.te.slice(a,b);ln.t0=F.ts[a];ln.t1=F.te[b-1];
    ln.trace=F.trace.filter(([t])=>t>=ln.t0-0.15&&t<=ln.t1+0.15);}
  return ln;
}
// Rows of even density: about `target` syllables each, breaking only where a phrase starts.
function packRows(F,bounds,target=10,max=13){
  const n=F.syl.length,B=[...new Set([0,...bounds.filter(x=>x>0&&x<n),n])].sort((x,y)=>x-y);
  let chunks=[];for(let i=0;i<B.length-1;i++)chunks.push([B[i],B[i+1]]);
  const splitBig=([a,b])=>{if(b-a<=max)return [[a,b]];let bk=-1,best=-1e9;
    for(let k=a+3;k<=b-3;k++){let sc=F.timed?(F.ts[k]-F.te[k-1])*3+(F.tc[k]-F.tc[k-1]):0;sc-=Math.abs(k-(a+b)/2)/(b-a)*0.6;if(sc>best){best=sc;bk=k;}}
    if(bk<0)bk=Math.floor((a+b)/2);return [...splitBig([a,bk]),...splitBig([bk,b])];};
  chunks=chunks.flatMap(splitBig);
  const rows=[];let cur=null;
  for(const c of chunks){
    const longRest=cur&&F.timed&&F.ts[c[0]]-F.te[cur[1]-1]>8;
    if(cur&&!longRest&&c[1]-cur[0]<=max&&cur[1]-cur[0]<target-2)cur[1]=c[1];else{if(cur)rows.push(cur);cur=[...c];}}
  if(cur)rows.push(cur);
  for(let i=rows.length-1;i>0;i--){ // no tiny rows
    const len=rows[i][1]-rows[i][0],pl=rows[i-1][1]-rows[i-1][0];
    const rest=F.timed?F.ts[rows[i][0]]-F.te[rows[i-1][1]-1]:0;
    if(len<4&&len+pl<=max+2&&rest<8){rows[i-1][1]=rows[i][1];rows.splice(i,1);}}
  return rows.map(([a,b])=>sliceFlat(F,a,b));
}
function repackSong(sg,extraBounds){
  const F=flattenSong(sg);
  const bounds=[...(extraBounds||F.rowStarts),...lyricPhrases(F.syl).map(ph=>ph[0])];
  sg.lines=packRows(F,bounds);sg.v2=true;
}

/* ---------- note finding with synced lyrics ---------- */
function lrcOffset(sm,hop,lrc){ // how far the recording is shifted against the synced lyrics
  const v=t=>{const i=Math.round(t/hop);return i>=0&&i<sm.length&&sm[i]!=null?1:0;};
  let best=0,bs=-1e9;
  for(let d=-4;d<=4.001;d+=0.05){let s=0;
    for(const L of lrc){for(let t=0.05;t<=1.2;t+=0.05)s+=v(L.t+d+t);for(let t=0.05;t<=0.5;t+=0.05)s-=1.5*v(L.t+d-t);}
    s-=Math.abs(d)*2;if(s>bs){bs=s;best=d;}}
  return +best.toFixed(2);
}
function analyseSynced(sm,hop,lrc,durSec){
  let segs=fixSegments(segment(sm,hop));
  if(!segs.length)throw new Error("No sung notes found. Try a clearer recording.");
  const d=lrcOffset(sm,hop,lrc),found=segs.length;
  const F={syl:[],p:[],tc:[],ts:[],te:[],trace:[],beats:[],marks:[],notes:[],corr:[],pron:{},timed:true},bounds=[];
  const pitches=[];
  lrc.forEach((L,i)=>{
    const syl=sylsOfLine(L.text);if(!syl.length)return;
    const w0=L.t+d-0.3,w1=(i+1<lrc.length?lrc[i+1].t+d:Math.min(L.t+d+15,durSec||1e9))-0.3;
    let inW=segs.filter(g=>{const c=(g.t0+g.t1)/2;return c>=w0&&c<w1;});
    // drop stragglers long after the phrase has ended (backing vocals, leftover instruments)
    while(inW.length>syl.length&&inW.length>1&&inW[inW.length-1].t0-inW[inW.length-2].t1>2.5)inW.pop();
    let fit;
    if(inW.length)fit=fitTo(inW,syl.length);
    else{const span=Math.min(w1-w0-0.3,syl.length*0.6),prev=pitches.length?pitches[pitches.length-1]:null;
      fit=syl.map((_,k)=>({t0:w0+0.3+span*k/syl.length,t1:w0+0.3+span*(k+1)/syl.length,pitch:prev,guess:true}));}
    bounds.push(F.syl.length);
    lyricPhrases(syl).forEach(ph=>bounds.push(F.syl.length+ph[0]));
    fit.forEach((g,k)=>{F.syl.push(syl[k]);pitches.push(g.pitch);F.ts.push(+g.t0.toFixed(3));F.te.push(+g.t1.toFixed(3));F.tc.push(+((g.t0+g.t1)/2).toFixed(3));});
  });
  const known=pitches.filter(x=>x!=null);
  const base=Math.round(median(known))-5;
  F.p=pitches.map(x=>x==null?5:Math.round(x)-base);
  for(let f=0;f<sm.length;f++)if(sm[f]!=null)F.trace.push([+(f*hop).toFixed(3),+(sm[f]-base).toFixed(2)]);
  return {lines:packRows(F,bounds),base,found,N:F.syl.length,offset:d};
}
// Re-align a song that is already imported, from its stored pitch curve
function trackOf(sg){
  const pts=new Map();sg.lines.forEach(l=>(l.trace||[]).forEach(([t,m])=>{if(m!=null)pts.set(t,m+sg.baseMidi);}));
  const ts=[...pts.keys()].sort((a,b)=>a-b);if(ts.length<10)return null;
  let hop=sg.hopSec;if(!hop){const dd=[];for(let i=1;i<Math.min(ts.length,400);i++)dd.push(ts[i]-ts[i-1]);hop=median(dd);}
  const n=Math.round(ts[ts.length-1]/hop)+2,raw=new Array(n).fill(null);
  ts.forEach(t=>{const i=Math.round(t/hop);if(i<n)raw[i]=pts.get(t);});
  return {raw,hop};
}
async function vocalTrack(sg){ // best source: the stored vocals; else the stored curve
  try{const v=await kvGet("voc:"+sg.id);
    if(v&&v.pcm){const x=new Float32Array(v.pcm.length);for(let i=0;i<x.length;i++)x[i]=v.pcm[i]/32768;
      const {midi,hopSec}=await detectPitch(x,v.sr,()=>{});return {raw:smooth(midi),hop:hopSec,full:true};}}catch(e){}
  const t=trackOf(sg);return t?{raw:t.raw,hop:t.hop,full:false}:null;
}
async function realign(sg,lrc){
  const tr=await vocalTrack(sg);if(!tr)throw new Error("This song has no stored pitch curve.");
  const r=analyseSynced(tr.raw,tr.hop,lrc,sg.dur);
  sg.lines=r.lines;sg.baseMidi=r.base;sg.hopSec=tr.hop;sg.v2=true;sg.lrc=lrc;sg.lrcOffset=r.offset;
  sg.lyrics=lrc.map(l=>l.text).join("\n");
  sg.meta="Lined up with time-synced lyrics · drag wrong dots with “Fix dot”";
  return r;
}

/* ---------- import (replaces the first version) ---------- */
let lrcState=null; // {text, lines} fetched for the lyrics box
(function upgradeImportDialog(){
  const t=document.getElementById("imTitle");
  const a=document.createElement("input");a.type="text";a.id="imArtist";a.placeholder="Artist (helps find the lyrics), e.g. Elvis Presley";a.style.marginTop="6px";
  t.insertAdjacentElement("afterend",a);
  const ta=document.getElementById("imLyrics");
  ta.placeholder="Leave empty and the app looks up the lyrics for you. Or paste them here (one sung line per row).";
  const lab=ta.previousElementSibling&&ta.previousElementSibling.previousElementSibling;
  if(lab&&lab.tagName==="LABEL")lab.textContent="Lyrics";
  const b=document.createElement("button");b.className="btn";b.id="imFind";b.textContent="Find lyrics automatically";b.style.cssText="margin-bottom:6px;margin-right:8px";
  document.getElementById("imReuse").insertAdjacentElement("beforebegin",b);
  b.onclick=async()=>{const st=document.getElementById("status");
    if(!t.value.trim()){st.textContent="Type the song title first.";return;}
    st.textContent="Looking up lyrics…";
    try{const r=await findSynced(t.value.trim(),a.value.trim(),pendingFile&&pendingFile._dur);
      if(!r){st.textContent="No lyrics found. Check the title and artist, or paste the lyrics.";return;}
      if(r.synced){ta.value=r.lines.map(l=>l.text).join("\n");lrcState={text:ta.value.trim(),lines:r.lines};st.textContent="Found time-synced lyrics for “"+r.name+"” by "+r.artist+".";}
      else{ta.value=r.plain;lrcState=null;st.textContent="Found lyrics (without timings) for “"+r.name+"”.";}
    }catch(e){st.textContent="⚠ "+e.message;}};
})();
async function runImportV2(){
  const status=document.getElementById("status"),prog=document.getElementById("prog"),ta=document.getElementById("imLyrics");
  const setP=p=>prog.firstChild.style.width=(p*100)+"%";
  const pick=document.getElementById("imSrc");
  if(pick&&pick.value&&srcDir){try{pendingFile=await (await srcDir.getFileHandle(pick.value)).getFile();}catch(e){status.textContent="⚠ Couldn't open that file from your songs folder.";return;}}
  if(!pendingFile){status.textContent="Choose a recording first.";return;}
  const title=document.getElementById("imTitle").value.trim()||pendingFile.name.replace(/\.[^.]+$/,""),artist=document.getElementById("imArtist").value.trim();
  const go=document.getElementById("imGo");go.disabled=true;prog.style.display="block";
  try{
    status.textContent="Reading audio…";
    const raw=await pendingFile.arrayBuffer();
    const buf=await new OfflineAudioContext(2,1,44100).decodeAudioData(raw.slice(0));
    let lrc=null,lyr=ta.value.trim();
    if(lrcState&&lrcState.text===lyr)lrc=lrcState.lines;
    else if(!lyr){status.textContent="Looking up lyrics…";
      let r=null;try{r=await findSynced(title,artist,buf.duration);}catch(e){}
      if(r&&r.synced){lrc=r.lines;lyr=r.lines.map(l=>l.text).join("\n");ta.value=lyr;}
      else if(r&&r.plain){lyr=r.plain;ta.value=lyr;}
      else throw new Error("Couldn't find the lyrics automatically. Paste them in the box and try again.");}
    let det=buf;
    if(document.getElementById("imSep").checked){
      const {separateVocals}=await import("./separate.js?v=4");
      const voc=await separateVocals(buf,t=>status.textContent=t,setP);
      det=new AudioBuffer({length:voc.length,sampleRate:44100,numberOfChannels:1});det.copyToChannel(voc,0);}
    status.textContent="Finding the notes…";
    const {x,sr}=toMono(det);
    const {midi,hopSec}=await detectPitch(x,sr,setP);
    const sm=smooth(midi);
    const id="s"+Date.now();let s;
    if(lrc){const r=analyseSynced(sm,hopSec,lrc,buf.duration);
      s={id,title,artist,meta:"Lined up with time-synced lyrics · drag wrong dots with “Fix dot”",baseMidi:r.base,lines:r.lines,hopSec,lrc,lrcOffset:r.offset,v2:true};}
    else{const r=analyse(sm,hopSec,parseLyrics(lyr).length?[parseLyrics(lyr).flat()]:[]);
      s={id,title,artist,meta:`Auto-detected from your recording (${r.found} notes found for ${r.N} syllables) · drag wrong dots with “Fix dot”`,baseMidi:r.base,lines:r.lines,hopSec};
      repackSong(s,parseLyrics(lyr).reduce((acc,l)=>{acc.push((acc.length?acc[acc.length-1]:0)+l.length);return acc;},[0]));}
    s.lyrics=lyr;s.dur=buf.duration;
    if(songs.some(q=>q.title===s.title))s.title+=" (new)";
    const pcm=new Int16Array(x.length);for(let i=0;i<x.length;i++)pcm[i]=Math.max(-32768,Math.min(32767,Math.round(x[i]*32768)));
    await mediaPut("voc:"+id,{sr,pcm});await mediaPut("rec:"+id,new Blob([raw],{type:pendingFile.type||"audio/mp4"}));
    audioCache[id]=buf;
    s.audioFile=id+"-"+pendingFile.name.replace(/[^\w.\-]+/g,"_");pendingAudio[s.audioFile]=raw;
    songs.push(s);song=s;save();render();
    modal.style.display="none";status.textContent="";prog.style.display="none";lrcState=null;pendingFile=null;
    drop.textContent="Drop an audio file here, or click to choose (mp3, m4a, mp4, wav)";drop.classList.remove("has");
    window.__lastImport={ok:true,id:s.id};
  }catch(err){console.error(err);status.textContent="⚠ "+(err.message||err);window.__lastImport={ok:false,err:String(err.message||err)};}
  go.disabled=false;
}
document.getElementById("imGo").onclick=runImportV2;

/* ---------- sing straight through, with optional backing ---------- */
const S={running:false,stop:false,msg:"",rowScores:{}};
let micEC=null;
async function getMicFor(headphones){ // echo cancelling on when the backing plays through speakers
  const ec=!headphones;
  if(mic&&micEC===ec)return mic;
  const a=ctx();await a.resume();
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:ec,noiseSuppression:false,autoGainControl:false}});
  const src=a.createMediaStreamSource(stream),an=a.createAnalyser();an.fftSize=4096;src.connect(an);
  mic={an,buf:new Float32Array(an.fftSize),sr:a.sampleRate};micEC=ec;return mic;
}
function timeline(sg){ // per row: note start times, centres and end. Songs without timings get an even pulse.
  let cur=0;
  return sg.lines.map(ln=>{const n=ln.syl.length;
    if(ln.tc&&ln.tc.length===n){
      const st=ln.ts||ln.tc.map((c,i)=>i===0?ln.t0:(ln.tc[i-1]+c)/2);
      return {st,c:ln.tc,end:ln.t1,t0:st[0]};}
    const st=[],c=[];for(let i=0;i<n;i++){st.push(cur+i*0.55);c.push(cur+i*0.55+0.275);}
    const r={st,c,end:cur+n*0.55,t0:cur};cur=r.end+1.2;return r;});
}
function rowX(c,g,t){
  const n=c.length;if(n===1)return g.xOf(0)+(t-c[0])*60;
  if(t<=c[0])return g.xOf(0)-(c[0]-t)/Math.max(0.15,c[1]-c[0])*g.step;
  for(let i=1;i<n;i++)if(t<=c[i])return g.xOf(i-1)+(t-c[i-1])/Math.max(0.05,c[i]-c[i-1])*g.step;
  return g.xOf(n-1)+(t-c[n-1])/Math.max(0.15,c[n-1]-c[n-2])*g.step;
}
async function backingFor(sg,mode){
  if(mode==="kar"&&sg.kar){const u=await mediaGetUrl("kar:"+sg.id);if(u)return {url:u,off:karLagAt(sg.kar,0),kar:sg.kar};}
  if(mode==="orig"||mode==="kar"){let u=audioUrl[sg.id]||await mediaGetUrl("rec:"+sg.id);
    if(!u&&sg.audioFile&&dirOK){try{const ad=await dir.getDirectoryHandle("recordings");u=URL.createObjectURL(await (await ad.getFileHandle(sg.audioFile)).getFile());audioUrl[sg.id]=u;}catch(e){}}
    if(u&&mode==="orig")return {url:u,off:0};}
  return null;
}
async function singSong(startRow,opt){
  if(S.running){S.stop=true;return;}
  const loopLine=!!(opt&&opt.loop);S.loop=loopLine;S.lastLoop=loopLine;S.takes=[];
  if(P.running)return;
  const sg=song,T=timeline(sg);startRow=Math.max(0,Math.min(startRow||0,T.length-1));
  const hp=document.getElementById("sbHead").checked;
  try{await getMicFor(hp);}catch(e){S.msg="Chrome needs microphone access. Click the mic icon in the address bar to allow it.";renderSingBar(true);return;}
  const speed=+document.getElementById("sbSpeed").value,mode=document.getElementById("sbBack").value;
  let bk=await backingFor(sg,mode);
  if(typeof leakPrepare==="function")await leakPrepare(sg,bk&&bk.kar?"kar":mode,bk);
  // key change: the notes move by the whole shift, the backing by the same shift brought within half an octave (a backing moved a full octave sounds wrong, and is the same key anyway)
  let kf=1;const ks=typeof keyAudioShift==="function"?keyAudioShift(sg):0;
  if(bk&&ks&&typeof keyUrl==="function"){S.msg="Moving the song into your key…";renderSingBar(true);const u=await keyUrl(sg,bk.kar?"kar":"orig",ks);if(u){bk={...bk,url:u};kf=Math.pow(2,ks/12);}else{S.msg="Could not change the key of the backing. Set Key back to Original.";renderSingBar(true);return;}}
  S.running=true;S.stop=false;S.rowScores={};S.msg="Get ready…";{const o=document.getElementById("slowTip");if(o)o.remove();}renderSingBar(true);
  let startT=Math.max(bk?-bk.off:0,T[startRow].t0-3);
  let au=null,now;
  if(bk){au=new Audio(bk.url);au.preservesPitch=true;au.playbackRate=speed/kf;au.volume=+document.getElementById("sbVol").value;
    S.au=au;S.kf=kf;au.currentTime=Math.max(0,startT+(bk.kar?karLagAt(bk.kar,startT):bk.off))/kf;
    try{await au.play();}catch(e){au=null;}}
  let p0=performance.now();
  if(au)now=bk.kar?()=>karSongTime(bk.kar,au.currentTime*kf):()=>au.currentTime*kf-bk.off;
  else now=()=>startT+(performance.now()-p0)/1000*speed;
  const anyOct=false;
  let r=-1,layer=null,head=null,label=null,prev=null,stat=null,all={on:0,v:0,f:0};
  let done=0,live=null,hl=[],smp=[],rowRes=[],dg=null,trG=null,trQ=[],trLast=null,bx=[],tx=null,tip=null,tipL=null;S.log=[];S.late=[];
  // A delay that is the same on every line comes from the setup (mic, speakers), not from the singer: it is learned and taken out, and remembered for this mic.
  const autoKey="pitchmap.auto."+(typeof micLabel!=="undefined"?micLabel:"");let latAdj=0;try{const v=parseFloat(localStorage.getItem(autoKey));if(0&&isFinite(v))latAdj=Math.max(-0.2,Math.min(0.6,v));}catch(e){}
  S.autoLag=latAdj;const lateAll=[];
  let rec=null;const recCh=[];S.recT0=null;S.recP0=null;S.take=null; // keep the sound of this attempt (on this computer only) so a wrong judgement can be checked afterwards
  try{if(typeof micStream!=="undefined"&&micStream&&micStream.active&&window.MediaRecorder){rec=new MediaRecorder(micStream,{audioBitsPerSecond:64000});rec.ondataavailable=e=>{if(e.data&&e.data.size)recCh.push(e.data);};}}catch(e){rec=null;}
  const LAT=typeof scoreLag==="function"?scoreLag():0.09,HL=typeof headLag==="function"?headLag():0;
  const tol=+(document.getElementById("sbTol")||{value:1}).value;
  // His decision (2026-12-30): the right note in another octave is a wrong note. Nothing is folded.
  // The usual octave of the attempt is only worked out to tell him about it afterwards.
  let octK=null;const octS=[];
  const setOct=()=>{if(octS.length>=25){const q=octS.slice().sort((x,y)=>x-y);octK=12*Math.round(q[Math.floor(q.length/2)]/12);}};
  const fold=d=>d;
  const winOf=(R,k)=>[R.st[k],k+1<R.st.length?R.st[k+1]:R.end+0.3];
  // What did the mic hear for word k of row rr? dl = how late (+) or early (-) the singer is running.
  // "Heard" is judged apart from "in tune": a word sung a little early, late or short still counts, at the pitch it was sung.
  const evalSyl=(rr,k,dl)=>{const R=T[rr],ln=sg.lines[rr],[s,e]=winOf(R,k),tg=sg.baseMidi+shown(ln,k),core=[];
    for(const q of smp){const u=q[0]-dl;if(u<s)continue;if(u>e)break;core.push(fold(q[1]-tg));} // only what was sung in the word's own time; nothing is picked because it happens to fit the note
    if(core.length<3)return null;core.sort((x,y)=>x-y);const d=core[Math.floor(core.length/2)];let dev=0;for(const v of core)dev+=Math.abs(v-d);dev/=core.length;
    const need=Math.max(4,(e-s)*60*0.15);
    return {d,n:core.length,dev,unsure:core.length<need||dev>1.3};}; // too little sound, or the pitch wandered too much to call: shown as "not sure", never as right
  // The verdict for each word is a coloured bar under the word itself. The voice is the line drawn over the notes.
  const drawRow=()=>{const g=geo[r],ln=sg.lines[r];if(!g||!ln||!dg)return;while(dg.firstChild)dg.removeChild(dg.firstChild);
    rowRes.forEach((res,k)=>{if(res===undefined||!bx[k])return;const b=bx[k];
      if(res){const dv=res.d,ad=Math.abs(dv),col=res.unsure?"#94a3b8":ad<=tol?"#16a34a":ad<=tol+1?"#f59e0b":"#e5484d";
        const c=el("rect",{x:b.x1,y:b.ty+5,width:Math.max(6,b.x2-b.x1),height:4,rx:2,fill:col},dg);
        // one dot per word: the best single estimate of the note that was sung on it (the middle of everything heard during the word). It appears when the word is over and then stays put.
        const sung=shown(ln,k)+dv;if(sung>=g.lo-0.5&&sung<=g.hi+0.5){const dt=el("circle",{cx:b.xm,cy:g.yOf(sung),r:6,fill:col,stroke:"#fff","stroke-width":2},dg);
          el("title",{},dt).textContent="You sang about "+noteName(Math.round(sung))+(res.unsure?" (not sure)":"");}
        else el("path",{d:sung>g.hi?`M${b.xm-5} ${g.yOf(g.hi)+2}l5 -7l5 7z`:`M${b.xm-5} ${g.yOf(g.lo)-2}l5 7l5 -7z`,fill:col},dg); // sung above or below what this row shows
        el("title",{},c).textContent=res.unsure?"Not sure: too short or too wobbly to judge, so it is not counted":(ad<=tol?"On the note":(dv>0?"About "+ad.toFixed(1)+" notes too high":"About "+ad.toFixed(1)+" notes too low"));}
      else el("line",{x1:b.x1,x2:Math.max(b.x1+6,b.x2),y1:b.ty+7,y2:b.ty+7,stroke:"#94a3b8","stroke-width":2,"stroke-dasharray":"3 3"},dg);});
    if(rowRes.late)el("text",{x:W-RIGHT,y:g.H-6,"text-anchor":"end","font-size":11,fill:"#64748b"},dg).textContent="you were about "+Math.abs(rowRes.late).toFixed(1)+" s "+(rowRes.late>0?"late":"early")+" on this line";};
  const settle=upto=>{const n=sg.lines[r]?sg.lines[r].syl.length:0;let ch=false;for(;done<upto&&done<n;done++){rowRes[done]=evalSyl(r,done,0);ch=true;}if(ch)drawRow();};
  document.querySelectorAll(".singlayer").forEach(e=>e.remove());
  const finishRow=()=>{if(r>=0&&stat&&sg.lines[r]){let n=sg.lines[r].syl.length;if(S.stop&&T[r]){n=T[r].st.filter(s=>s<(S.tt||0)-0.4).length;} // stopped part-way: only the words that had come up count
      // the whole line is in: see if the singer ran early or late as a whole, and judge the line at their own timing
      setOct();
      // did the singer run early or late on this line? Judged only by how steady each word's pitch is at that timing, never by whether the notes come out right
      const score=dl=>{const res=[];let c=0;for(let k=0;k<n;k++){const e=evalSyl(r,k,dl);res.push(e);c+=e?Math.min(3,e.dev):3;}return {res,c:c/Math.max(1,n)+Math.abs(dl)*0.5};};
      let best=score(0),bdl=0;const base=best.c;for(let dl=-0.3;dl<=0.501;dl+=0.05){if(Math.abs(dl)<0.01)continue;const q=score(dl);if(q.c<best.c){best=q;bdl=dl;}}
      if(best.c>base-0.25){best=score(0);bdl=0;}
      rowRes=best.res;if(Math.abs(bdl)>=0.25)rowRes.late=+bdl.toFixed(2);done=n;drawRow();
      if(best.res.filter(e=>e&&!e.unsure).length>=3){S.late.push(+bdl.toFixed(2));lateAll.push(+bdl.toFixed(2));}
      if(S.late.length>=3){const q=S.late.slice().sort((x,y)=>x-y),md=q[Math.floor(q.length/2)];
        if(0&&Math.abs(md)>=0.08){latAdj=Math.max(-0.2,Math.min(0.6,latAdj+md*0.8));S.autoLag=latAdj;try{localStorage.setItem(autoKey,latAdj.toFixed(3));}catch(e){}S.late=[];}
        else if(S.late.length>6)S.late.shift();}
      rowRes.forEach((e,k)=>{stat.f++;all.f++;if(e){all.h=(all.h||0)+1;if(!e.unsure){stat.v++;all.v++;if(Math.abs(e.d)<=tol){stat.on++;all.on++;}}}S.log.push([r,k,e?+e.d.toFixed(2):null,e?e.n:0,e&&e.unsure?1:0,e?+e.dev.toFixed(2):null]);});
      if(stat.v>=Math.max(2,stat.f*0.3))S.rowScores[r]=Math.round(100*stat.on/stat.v);}
    if(S.take&&S.take.a!=null&&S.take.b==null&&S.recP0){S.take.b=(performance.now()-S.recP0)/1000;S.lastTake={...S.take,id:sg.id,ks};}
    if(head){head.remove();head=null;}if(tip){tip.remove();tipL.remove();tip=null;tipL=null;}if(label){label.remove();label=null;}};
  while(!S.stop){
    const t=now();
    if(loopLine&&r===startRow&&t>T[startRow].end+0.6){ // the line is over: show the take, go back and sing it again, until Stop
      finishRow();const sc=S.rowScores[startRow];S.takes.push(sc==null?null:sc);r=-1;smp.length=0;
      startT=Math.max(bk?-bk.off:0,T[startRow].t0-2.2);
      if(au){try{au.currentTime=Math.max(0,startT+(bk.kar?karLagAt(bk.kar,startT):bk.off))/kf;}catch(e){}}else p0=performance.now();
      await new Promise(q=>setTimeout(q,60));continue;}
    if(t>T[T.length-1].end+0.6||(au&&au.ended))break;
    if(S.nudged){S.nudged=false;if(au&&sg.kar){bk.off=sg.kar.offset;}}
    let nr=r<0?startRow:r;while(!loopLine&&nr+1<T.length&&t>=T[nr+1].t0-Math.min(1.2,Math.max(0.3,(T[nr+1].t0-T[nr].end)/2)))nr++;
    if(nr!==r){finishRow();r=nr;const g=geo[r];stat={on:0,v:0,f:0};prev=null;rowRes=[];done=0;dg=null;trG=null;trQ=[];trLast=null;bx=[];tx=null;
      if(g){g.svg.querySelectorAll(".singlayer").forEach(e=>e.remove());layer=el("g",{class:"singlayer"},g.svg);
        // The singing view. Time runs left to right: every note is a block as long as the note lasts, with its word above it.
        // It covers the sheet for this line, so only the notes, the words, the moving line and the voice are on screen.
        const R0=T[r],lnr=sg.lines[r],ta=R0.st[0]-0.35,tb=R0.end+0.35;tx=q=>LEFT+(q-ta)/(tb-ta)*(W-RIGHT-LEFT);
        el("rect",{x:LEFT-9,y:0,width:W-LEFT+9,height:g.H,fill:"#fff"},layer);
        for(let s=g.lo;s<=g.hi;s++){const pc=(((Math.round(sg.baseMidi+s))%12)+12)%12,black=[1,3,6,8,10].includes(pc);
          el("rect",{x:LEFT-8,y:g.yOf(s)-ST/2,width:W-RIGHT-LEFT+8,height:ST,fill:black?"#e9edf4":"#f6f7fa"},layer);
          el("line",{x1:LEFT-8,x2:W-RIGHT,y1:g.yOf(s)+ST/2,y2:g.yOf(s)+ST/2,stroke:pc===0?"var(--staffStrong)":"#fff","stroke-width":pc===0?1.2:1},layer);}
        // the original singer's whole pitch line for this row, faint and behind everything, there from the start
        if(lnr.trace&&lnr.trace.length){let d="",pv=null;for(const [q,m] of lnr.trace){if(q<ta||q>tb||m<g.lo-0.5||m>g.hi+0.5){pv=null;continue;}
            d+=((pv&&q-pv[0]<=0.09&&Math.abs(m-pv[1])<=2.5)?"L":"M")+tx(q).toFixed(1)+" "+g.yOf(m).toFixed(1);pv=[q,m];}
          if(d)el("path",{d,fill:"none",stroke:"#7c3aed","stroke-width":2,"stroke-linejoin":"round","stroke-linecap":"round",opacity:.5},layer);}
        hl=[];let prevRight=-99,prevTy=LYR;
        lnr.syl.forEach((w,i)=>{const s0=R0.st[i],nx=R0.st[i+1]!=null?R0.st[i+1]:R0.end,e0=Math.max(s0+0.08,Math.min(nx,(lnr.te&&lnr.te[i]!=null)?lnr.te[i]:nx));
          const x1=tx(s0),x2=Math.max(x1+5,tx(e0)-2),sh=shown(lnr,i);
          el("rect",{x:x1,y:g.yOf(sh+tol),width:x2-x1,height:2*tol*ST,rx:3,fill:"var(--dot)",opacity:.1},layer);
          el("rect",{x:x1,y:g.yOf(sh)-ST/2,width:x2-x1,height:ST,rx:3,fill:"var(--dot)",opacity:.5},layer);
          const ty=(x1<prevRight+6&&prevTy===LYR)?LYR-17:LYR;
          const t0=el("text",{x:x1,y:ty,"text-anchor":"start",class:"syl","font-size":14},layer);t0.textContent=w;let bb;try{bb=t0.getBBox();}catch(e){bb={x:x1,y:ty-12,width:w.length*8,height:16};}
          prevRight=bb.x+bb.width;prevTy=ty;bx[i]={x1,x2:Math.max(x2,x1+Math.min(bb.width,30)),ty,xm:(x1+x2)/2};
          el("line",{x1,x2:x1,y1:ty+3,y2:g.yOf(sh)-ST/2,stroke:"var(--dot)","stroke-width":1,opacity:.25},layer);
          // the word fills with colour over the time its note lasts
          const id="hl"+r+"_"+i+"_"+Date.now()%100000,cp=el("clipPath",{id},layer),rc=el("rect",{x:bb.x-1,y:bb.y-3,width:0,height:bb.height+6},cp);
          const o=el("text",{x:x1,y:ty,"text-anchor":"start",class:"syl","font-size":14,"clip-path":"url(#"+id+")",style:"fill:#2563eb;pointer-events:none"},layer);o.textContent=w;
          hl[i]={rc,w:bb.width+2,x0:bb.x-1,s:s0,e:Math.max(e0,s0+0.12),p:-1};});
        trG=el("g",{},layer);dg=el("g",{},layer);
        tipL=el("line",{"stroke-width":3,"stroke-linecap":"round",visibility:"hidden"},layer);tip=el("circle",{r:5,stroke:"#fff","stroke-width":1.5,visibility:"hidden"},layer);
        head=el("line",{y1:LYR-32,y2:g.H-8,stroke:"var(--ink)","stroke-width":1.5,opacity:.75},layer);
        label=el("text",{x:LEFT,y:16,"font-size":13,"font-weight":700,fill:"var(--dot)"},layer);
        g.svg.parentElement.scrollIntoView({behavior:"smooth",block:"center"});}
      S.msg=loopLine?("Looping line "+(r+1)+" · take "+(S.takes.length+1)+(S.takes.length?" · so far: "+S.takes.map(v=>v==null?"–":v+"%").join(", "):"")):"Line "+(r+1)+" of "+T.length;renderSingBar();
      S.take={row:r,a:null,b:null};}
    const g=geo[r],ln=sg.lines[r],R=T[r];
    if(g&&head){
      const x=Math.max(LEFT-8,Math.min(W-RIGHT,tx?tx(t-HL):LEFT));
      if(typeof LEAK!=="undefined"){const lv=document.getElementById("sbLvlIn");if(lv)lv.style.width=Math.min(100,Math.round((LEAK.rms||0)*900))+"%";}

      const lead=R.t0-t;label.textContent=lead>0.2?(lead>3.2?"":"Sing in "+Math.ceil(lead/ (1))+"…"):"";
      const tt=t-LAT-latAdj;S.tt=tt;
      // the moving line marks the newest sound from the mic (not where the song is): the voice line always runs right up to it
      const hx=Math.max(LEFT-8,Math.min(W-RIGHT,tx?tx(tt):LEFT));head.setAttribute("x1",hx);head.setAttribute("x2",hx);let tipOn=false;
      // each word starts where its note starts, and lights up exactly as far as the moving line has reached: the edge of the colour is the line itself
      for(const h of hl){if(!h)continue;const pr=Math.max(0,Math.min(h.w,hx-h.x0));if(pr!==h.p){h.p=pr;h.rc.setAttribute("width",pr.toFixed(1));}}if(rec&&rec.state==="inactive"&&S.recT0==null){try{rec.start(1000);S.recT0=t;S.recP0=performance.now();}catch(e){rec=null;}}
      if(S.take&&S.take.a==null&&S.recP0&&tt>=R.st[0]-0.3)S.take.a=(performance.now()-S.recP0)/1000;
      const resting=tt<R.st[0]-0.5||tt>R.end+0.7;
      if(typeof leakTick==="function")leakTick(au?au.currentTime*kf:null,au?au.volume:0,resting);
      if(tt>=R.st[0]-0.45&&tt<=R.end+0.75){ // listen a little before and after the line too, for words sung early or late
        const m=livePitch();
        if(m!=null){smp.push([tt,m]);if(smp.length>3000)smp.splice(0,1000);
          let i=0;while(i+1<R.st.length&&tt>=R.st[i+1])i++;if(tt>=R.st[0]&&tt<=R.end){octS.push(m-(sg.baseMidi+shown(ln,i)));if(octS.length>6000)octS.splice(0,2000);}const diff=fold(m-(sg.baseMidi+shown(ln,i)));
          // The voice, as one line over the notes. Each point is the middle of the last three readings, so a single stray reading (a false octave jump) is not drawn; a real jump starts a new piece of line.
          // Its colour says how close it is to the note of the word due at that moment: the same rule as the score, shown as it happens.
          if(trQ.length&&tt-trQ[trQ.length-1][0]>0.25)trQ=[];trQ.push([tt,m]);if(trQ.length>3)trQ.shift();
          if(trQ.length===3&&trQ[2][0]-trQ[0][0]<0.3&&tx&&trG){const md=[trQ[0][1],trQ[1][1],trQ[2][1]].sort((p,q)=>p-q)[1],pt=trQ[1][0],rel=md-sg.baseMidi;
            if(rel>=g.lo-0.5&&rel<=g.hi+0.5){const px=Math.max(LEFT-8,Math.min(W-RIGHT,tx(pt))),py=g.yOf(rel);
              // the line only stops for a real silence (a quarter of a second or more). A leap between two notes without a pause is joined by a thin grey stroke, so the line stays whole.
              if(trLast&&pt-trLast[0]<=0.25){let j=0;while(j+1<R.st.length&&pt>=R.st[j+1])j++;
                const ad=Math.abs(rel-shown(ln,j)),inWord=pt>=R.st[0]&&pt<=R.end,leap=Math.abs(md-trLast[1])>2.5;
                el("line",{x1:trLast[2],y1:trLast[3],x2:px,y2:py,stroke:leap?"#94a3b8":!inWord?"#64748b":ad<=tol?"#16a34a":ad<=tol+1?"#f59e0b":"#e5484d","stroke-width":leap?1.5:3,"stroke-linecap":"round"},trG);}
              trLast=[pt,md,px,py];}
            else trLast=null;}
          // the tip: from the last steady point straight to this very reading, with a dot on the moving line at the exact pitch right now
          {const rel=m-sg.baseMidi;if(trLast&&tt-trLast[0]<=0.25&&Math.abs(m-trLast[1])<=2.5&&rel>=g.lo-0.5&&rel<=g.hi+0.5&&tip){const py=g.yOf(rel);let j=0;while(j+1<R.st.length&&tt>=R.st[j+1])j++;
            const ad=Math.abs(rel-shown(ln,j)),col=(tt<R.st[0]||tt>R.end)?"#64748b":ad<=tol?"#16a34a":ad<=tol+1?"#f59e0b":"#e5484d";
            tipL.setAttribute("x1",trLast[2]);tipL.setAttribute("y1",trLast[3]);tipL.setAttribute("x2",hx);tipL.setAttribute("y2",py);tipL.setAttribute("stroke",col);
            tip.setAttribute("cx",hx);tip.setAttribute("cy",py);tip.setAttribute("fill",col);tipOn=true;}}
        }
        if(tip){tip.setAttribute("visibility",tipOn?"visible":"hidden");tipL.setAttribute("visibility",tipOn?"visible":"hidden");}
        let k=done;while(k<R.st.length&&tt>=winOf(R,k)[1]+0.3)k++;if(k>done)settle(k); // a word is settled a moment after it ends, so a late start still counts
      }
    }
    await new Promise(q=>requestAnimationFrame(q));
  }
  finishRow();if(au){au.pause();}S.au=null;
  const total=all.v>=3?Math.round(100*all.on/all.v):null;
  S.msg=total==null?(all.f>5?"I could not hear you. Sing closer to the mic, or check Chrome is using the right microphone.":"Stopped"):(S.stop?"Stopped. ":"Done! ")+total+"% of your notes on pitch · heard "+(all.h||0)+" of "+all.f+" words"+((all.h||0)>all.v?" ("+((all.h||0)-all.v)+" too unclear to judge)":"")+(octK?" · most of it was sung about an octave "+(octK<0?"below":"above")+" the song, which counts as wrong":"")+(Math.abs(latAdj)>=0.05?" · timing corrected by "+latAdj.toFixed(2)+" s for this mic and speaker setup":"");
  // under 75%: a pop-up in the bottom right corner suggests the next slower speed
  {const old=document.getElementById("slowTip");if(old)old.remove();
    if(total!=null&&total<75&&speed>0.41&&all.v>=5){const nx=[0.9,0.8,0.7,0.6,0.5,0.4].find(v=>v<speed-0.01),d=document.createElement("div");d.id="slowTip";
      d.style.cssText="position:fixed;right:18px;bottom:18px;z-index:9999;max-width:300px;background:#111827;color:#fff;padding:14px 16px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.3);font:14px system-ui";
      d.innerHTML='<div style="font-weight:700;margin-bottom:4px">'+total+'% on pitch</div><div style="margin-bottom:10px">That is under 75%. Try the song slower: the notes stay the same, you just get more time to land each one.</div><button id="slowGo" style="background:#2f6bff;color:#fff;border:0;border-radius:8px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer">Set speed to '+Math.round(nx*100)+'%</button> <button id="slowNo" style="background:transparent;color:#cbd5e1;border:0;padding:7px 8px;font:inherit;cursor:pointer">Not now</button>';
      document.body.appendChild(d);
      d.querySelector("#slowGo").onclick=()=>{const s=document.getElementById("sbSpeed");if(s){s.value=String(nx);s.dispatchEvent(new Event("change"));}d.remove();};
      d.querySelector("#slowNo").onclick=()=>d.remove();}}
  S.running=false;S.stop=false;renderSingBar();
  // keep the last attempt of each song, so it can be looked at afterwards
  try{if(rec&&rec.state!=="inactive"){await new Promise(q=>{rec.onstop=q;rec.stop();});if(recCh.length)await kvSet("attrec:"+sg.id,new Blob(recCh,{type:rec.mimeType}));}}catch(e){}
  try{const L=typeof LEAK!=="undefined"?LEAK:{};await kvSet("att:"+sg.id,{at:Date.now(),title:sg.title,mic:typeof micLabel!=="undefined"?micLabel:"",roundTrip:typeof roundTrip==="function"?roundTrip():null,measured:typeof roundTrip==="function"?isFinite(parseFloat(localStorage.getItem("pitchmap.lag."+(micLabel||"default")))):null,
    octK,recT0:S.recT0,micEvt:typeof micEvt!=="undefined"?micEvt.slice(-15):null,micLost:typeof micLost!=="undefined"?micLost:"",headLag:HL,mode,vol:au?au.volume:null,speed,tol,anyOct,msg:S.msg,rows:S.rowScores,leakK:L.k,floor:L.floor,gated:L.gated,unpitched:L.unpitched,octFix:L.octFix,calls:L.calls,late:lateAll,autoLag:latAdj,rmsP:L.hist?L.hist.slice():null,log:S.log});}catch(e){}
}
singLine=function(li){singSong(li);};

/* ---------- karaoke track ---------- */
function onsetEnv(buf,maxSec){ // 100 values per second: how suddenly the sound gets louder
  const sr=buf.sampleRate,h=Math.round(sr/100),n=Math.floor(Math.min(buf.length,(maxSec||1e9)*sr)/h),nc=buf.numberOfChannels;
  const ch=[];for(let c=0;c<nc;c++)ch.push(buf.getChannelData(c));
  const e=new Float32Array(n);
  for(let i=0;i<n;i++){let s=0;const o=i*h;for(let k=0;k<h;k+=2){let v=0;for(let c=0;c<nc;c++)v+=ch[c][o+k];s+=v*v;}e[i]=Math.log(1e-7+s);}
  const o=new Float32Array(n);let mean=0;for(let i=1;i<n;i++){o[i]=Math.max(0,e[i]-e[i-1]);mean+=o[i];}mean/=n;
  for(let i=0;i<n;i++)o[i]-=mean;return o;
}
function bestLag(a,b,maxLag){ // b ≈ a shifted later by the returned number of frames
  const vals=new Float32Array(2*maxLag+1);let best=0,bv=-1e18;
  for(let L=-maxLag;L<=maxLag;L++){let s=0;const i0=Math.max(0,-L),i1=Math.min(a.length,b.length-L);
    for(let i=i0;i<i1;i++)s+=a[i]*b[i+L];s/=Math.max(1,i1-i0);vals[L+maxLag]=s;if(s>bv){bv=s;best=L;}}
  let m=0,sd=0;for(const v of vals)m+=v;m/=vals.length;for(const v of vals)sd+=(v-m)*(v-m);sd=Math.sqrt(sd/vals.length)||1;
  return {lag:best,z:(bv-m)/sd};
}
async function addKaraoke(file){
  const sg=song,info=document.getElementById("actMsg");
  info.textContent="Reading the karaoke track…";
  const kb=await decodeBlob(file);
  await mediaPut("kar:"+sg.id,file);
  sg.kar={name:file.name,offset:0,auto:false,dur:kb.duration};
  const ob=await getAudio(sg.id,sg.audioFile);
  if(ob){info.textContent="Lining the karaoke track up with the song…";await new Promise(r=>setTimeout(r,30));
    const ma=monoAt(ob,11025),mb=monoAt(kb,11025),r=karaokeMap(chromaOf(ma.x,ma.sr),chromaOf(mb.x,mb.sr));
    if(r){sg.kar.offset=r.offset;sg.kar.z=r.z;sg.kar.auto=r.z>=3;sg.kar.v=2;
      if(r.map)sg.kar.map=r.map; // the karaoke runs a little faster or slower: follow it through the song
      else{ // same speed: sharpen the timing on the beats, close to the harmony match
        const A=onsetEnv(ob,150),B=onsetEnv(kb,150+Math.max(0,r.offset)+5),c=Math.round(r.offset*100);let bl=c,bv=-1e18;
        for(let L=c-25;L<=c+25;L++){let s=0;const i0=Math.max(0,-L),i1=Math.min(A.length,B.length-L);for(let i=i0;i<i1;i++)s+=A[i]*B[i+L];s/=Math.max(1,i1-i0);if(s>bv){bv=s;bl=L;}}
        sg.kar.offset=+(bl/100).toFixed(2);}}}
  if(sg.audioFile||dirOK){sg.kar.file=sg.id+"-karaoke-"+file.name.replace(/[^\w.\-]+/g,"_");pendingAudio[sg.kar.file]=await file.arrayBuffer();}
  save();render();
  sg.back="kar";document.getElementById("sbBack").value="kar";
}
function nudgeKar(d){if(!song.kar)return;song.kar.offset=+(song.kar.offset+d).toFixed(2);song.kar.adj=+((song.kar.adj||0)+d).toFixed(2);song.kar.auto=true;S.nudged=true;
  if(S.au&&S.running){S.au.currentTime=Math.max(0,S.au.currentTime+d);}save();renderActions();renderSingBar();}

/* ---------- extra controls ---------- */
(function ui(){
  const css=document.createElement("style");css.textContent=`
  .actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:2px 0 14px}
  .actions .btn{padding:6px 11px}.actions .msg{color:var(--muted);font-size:12px}
  #singbar{position:fixed;left:236px;right:16px;bottom:14px;z-index:16;background:#fff;border-radius:14px;box-shadow:0 10px 40px #0003;padding:12px 44px 12px 16px;display:none;gap:14px;align-items:center;flex-wrap:wrap;font-size:13px}
  #singbar select{font:inherit;border:1px solid var(--line);border-radius:6px;padding:3px}
  #singbar .sm{font-weight:700;color:var(--dot);font-size:14px}
  #singbar .nud button{border:1px solid var(--line);background:#fff;border-radius:6px;padding:2px 7px;cursor:pointer;font:inherit}`;
  document.head.appendChild(css);
  const act=document.createElement("div");act.className="actions";act.id="actions";
  document.getElementById("legend").insertAdjacentElement("beforebegin",act);
  const kin=document.createElement("input");kin.type="file";kin.accept="audio/*,video/mp4";kin.id="karIn";kin.style.display="none";document.body.appendChild(kin);
  kin.onchange=async()=>{if(kin.files[0]){try{await addKaraoke(kin.files[0]);}catch(e){document.getElementById("actMsg").textContent="⚠ Couldn't read that file: "+e.message;}kin.value="";}};
  const bar=document.createElement("div");bar.id="singbar";bar.innerHTML=`
    <button class="btn primary" id="sbGo">■ Stop</button>
    <span class="sm" id="sbMsg"></span>
    <label>Backing <select id="sbBack"><option value="kar">Karaoke track</option><option value="orig">Original song</option><option value="none">None</option></select></label>
    <label>Volume <input type="range" id="sbVol" min="0" max="1" step="0.05" value="0.7" style="width:80px;vertical-align:middle"></label>
    <label>Speed <select id="sbSpeed"><option value="1">100%</option><option value="0.9">90%</option><option value="0.8">80%</option><option value="0.7">70%</option><option value="0.6">60%</option><option value="0.5">50%</option><option value="0.4">40%</option></select></label>
    <label title="With headphones the mic hears only you, which gives the most accurate check"><input type="checkbox" id="sbHead"> I'm wearing headphones</label>
    <label title="How close to the note you must be for a green dot">Strictness <select id="sbTol"><option value="1.5">Relaxed</option><option value="1" selected>Normal</option><option value="0.6">Strict</option></select></label>
    <span title="How loud the mic hears you right now" style="display:inline-block;width:46px;height:8px;border:1px solid var(--line);border-radius:4px;overflow:hidden;vertical-align:middle"><span id="sbLvlIn" style="display:block;height:100%;width:0;background:#16a34a"></span></span>
    <span class="nud" id="sbNud"></span>
    <span id="sbRows"></span>
    <button class="bx" id="sbClose" title="Close">✕</button>`;
  document.body.appendChild(bar);
  document.getElementById("sbTol").onchange=()=>{if(!S.running)render();}; // the bands around the notes follow Strictness
  document.getElementById("sbGo").onclick=()=>{if(S.running)S.stop=true;else singSong(S.lastRow||0,S.lastLoop?{loop:true}:null);};
  document.getElementById("sbClose").onclick=()=>{S.stop=true;bar.style.display="none";setTimeout(()=>document.querySelectorAll(".singlayer").forEach(e=>e.remove()),300);};
  document.getElementById("sbVol").oninput=e=>{if(S.au)S.au.volume=+e.target.value;};
})();
function renderSingBar(show){
  const bar=document.getElementById("singbar");if(show)bar.style.display="flex";
  if(bar.style.display==="none")return;
  document.getElementById("bar").style.display="none";
  document.getElementById("sbGo").textContent=S.running?"■ Stop":"▶ Sing again";
  document.getElementById("sbMsg").textContent=S.msg||"";
  const nud=document.getElementById("sbNud");nud.innerHTML="";
  if(song.kar&&document.getElementById("sbBack").value==="kar"){
    const mk=(t,d,tip)=>{const b=document.createElement("button");b.textContent=t;b.title=tip;b.onclick=()=>nudgeKar(d);nud.appendChild(b);};
    nud.append("Karaoke timing ");mk("◀ earlier",-0.05,"Karaoke plays 0.05 s earlier");nud.append(" ");mk("later ▶",0.05,"Karaoke plays 0.05 s later");}
  const rows=document.getElementById("sbRows");rows.innerHTML="";
  Object.entries(S.rowScores).forEach(([k,v])=>{const sp=document.createElement("span");sp.className="att "+(v>=80?"good":"");sp.textContent="Line "+(+k+1)+": "+v+"%";rows.appendChild(sp);});
}
function renderActions(){
  const act=document.getElementById("actions");if(!act)return;act.innerHTML="";
  const btn=(t,fn,primary)=>{const b=document.createElement("button");b.className="btn"+(primary?" primary":"");b.textContent=t;b.onclick=fn;act.appendChild(b);return b;};
  btn("🎤 Sing the whole song",()=>{S.lastRow=0;singSong(0);},true);
  btn(song.kar?"🎵 Replace karaoke track…":"🎵 Add karaoke track…",()=>document.getElementById("karIn").click());
  if(typeof srcOK!=="undefined"&&srcOK&&srcFiles.length){const sel=document.createElement("select");sel.style.cssText="font:inherit;border:1px solid var(--line);border-radius:8px;padding:6px 8px;max-width:260px";
    const o0=document.createElement("option");o0.value="";o0.textContent="…or karaoke from your songs folder";sel.appendChild(o0);
    srcFiles.forEach(f=>{const o=document.createElement("option");o.value=f;o.textContent=f;sel.appendChild(o);});
    sel.onchange=async()=>{if(!sel.value)return;try{const k=await (await srcDir.getFileHandle(sel.value)).getFile();await addKaraoke(k);}catch(e){document.getElementById("actMsg").textContent="⚠ "+e.message;}};
    act.appendChild(sel);}
  const m=document.createElement("span");m.className="msg";m.id="actMsg";
  if(song.kar)m.textContent="Karaoke: "+song.kar.name+(song.kar.auto?" · lined up automatically"+(song.kar.map?" (follows its slightly different speed)":""):" · not lined up yet: use the timing buttons while singing");
  act.appendChild(m);
  document.querySelectorAll("#lines .lplay").forEach((pb,li)=>{const b=[...pb.querySelectorAll("button")].find(x=>x.textContent.includes("Sing"));
    if(b){b.textContent="🎤 Sing from here";b.title="Sing from this line to the end of the song";b.onclick=()=>{S.lastRow=li;singSong(li);};
      if(!pb.querySelector(".loopb")){const lb=document.createElement("button");lb.className="loopb";lb.textContent="🔁 Loop this line";lb.title="Sing just this line again and again until you press Stop";lb.onclick=()=>{S.lastRow=li;singSong(li,{loop:true});};pb.appendChild(lb);}}});
  const sb=document.getElementById("sbBack");
  if(sb){[...sb.options].forEach(o=>{if(o.value==="kar")o.disabled=!song.kar;});
    // a song with a karaoke track plays it by default; a choice you make yourself is kept for that song
    if(!sb.onchange)sb.onchange=()=>{song.back=sb.value;save();try{renderSingBar();}catch(e){}};
    const want=song.back||(song.kar?"kar":"orig");
    sb.value=(want==="kar"&&!song.kar)?"orig":want;}
}
{const _render=render;render=function(){_render();try{renderActions();}catch(e){console.warn(e);}};}

/* ---------- one-time tidy-up of songs imported with the first version ---------- */
(function migrate(){
  let changed=false;
  songs.forEach(sg=>{if(!sg.v2&&sg.lines.length&&sg.lines.every(l=>l.tc&&l.tc.length===l.syl.length)&&sg.id!=="demo"){try{repackSong(sg);changed=true;}catch(e){console.warn(e);}}});
  if(changed)save();
  render();
})();

/* ---------- songs folder: pick it once, then import songs and karaoke tracks from a list ---------- */
const AUDIO_RE=/\.(mp3|m4a|mp4|wav|aac|flac|ogg|opus|webm|aiff?)$/i;
async function scanSrc(){
  srcFiles=[];if(!srcOK)return;
  try{for await(const [name,h] of srcDir.entries())if(h.kind==="file"&&AUDIO_RE.test(name)&&!name.startsWith("."))srcFiles.push(name);}catch(e){srcOK=false;}
  srcFiles.sort((a,b)=>a.localeCompare(b));
}
async function chooseSrc(){
  try{srcDir=await window.showDirectoryPicker({id:"pitchmap-songs",mode:"read"});}catch(e){return;}
  await kvSet("srcdir",srcDir);srcOK=true;await scanSrc();renderSrc();
}
async function reconnectSrc(){if(srcDir&&await srcDir.requestPermission({mode:"read"})==="granted"){srcOK=true;await scanSrc();renderSrc();}}
function renderSrc(){
  const box=document.getElementById("srcBox");if(!box)return;box.innerHTML="";
  const add=(t,cls)=>{const d=document.createElement("div");if(cls)d.className=cls;d.textContent=t;box.appendChild(d);};
  const btn=(t,fn)=>{const b=document.createElement("button");b.textContent=t;b.onclick=fn;box.appendChild(b);};
  if(!("showDirectoryPicker" in window)){add("Needs Chrome on a Mac.","warn");return;}
  if(!srcDir){add("Pick your Singing App folder once. Song and karaoke files in its Songs folder then show up in a list.");btn("Choose Singing App folder…",chooseSrc);}
  else{const nm=document.createElement("div");nm.innerHTML="📁 <b></b>";nm.querySelector("b").textContent=srcDir.name;box.appendChild(nm);
    if(!srcOK){add("Chrome needs your OK again to read it.","warn");btn("Reconnect",reconnectSrc);}
    else{add("✓ "+srcFiles.length+" audio file"+(srcFiles.length===1?"":"s"),"ok");btn("Refresh",async()=>{await scanSrc();renderSrc();});}
    btn("Change folder…",chooseSrc);}
  // import dialog list
  let sel=document.getElementById("imSrc");
  if(!sel){sel=document.createElement("select");sel.id="imSrc";sel.style.cssText="margin-top:6px;font:inherit;border:1px solid var(--line);border-radius:8px;padding:6px 8px;width:100%";
    document.getElementById("drop").insertAdjacentElement("afterend",sel);
    sel.onchange=()=>{const t=document.getElementById("imTitle");if(sel.value&&!t.value)t.value=guessTitle(sel.value).title;const a=document.getElementById("imArtist");if(sel.value&&!a.value)a.value=guessTitle(sel.value).artist;};}
  sel.style.display=srcOK&&srcFiles.length?"":"none";sel.innerHTML="";
  const o0=document.createElement("option");o0.value="";o0.textContent="…or pick from your songs folder";sel.appendChild(o0);
  srcFiles.forEach(f=>{const o=document.createElement("option");o.value=f;o.textContent=f;sel.appendChild(o);});
  try{renderActions();}catch(e){}
}
function guessTitle(name){ // "Artist - Title (Official Audio) [id].mp4" -> {artist,title}
  let n=name.replace(/\.[^.]+$/,"").replace(/\[[^\]]*\]/g,"").replace(/\((official|lyrics?|audio|video|karaoke|instrumental|hd|hq|remaster)[^)]*\)/ig,"").replace(/\b(karaoke|instrumental)( version)?\b/ig,"").replace(/_/g," ").replace(/\s+/g," ").trim();
  const m=n.split(/\s+[-–—]\s+/);
  return m.length>=2?{artist:m[0].trim(),title:m.slice(1).join(" - ").trim()}:{artist:"",title:n};
}
// Import straight from the songs folder (also handy for testing): returns the new song or throws
async function importFromFolder(fileName,opts){
  opts=opts||{};if(!srcOK)throw new Error("Songs folder not connected");
  const f=await (await srcDir.getFileHandle(fileName)).getFile();
  const g=guessTitle(fileName);
  pendingFile=f;document.getElementById("imTitle").value=opts.title||g.title;document.getElementById("imArtist").value=opts.artist!==undefined?opts.artist:g.artist;
  document.getElementById("imLyrics").value=opts.lyrics||"";lrcState=null;document.getElementById("imSep").checked=opts.separate!==false;
  const sl=document.getElementById("imSrc");if(sl)sl.value="";
  window.__lastImport=null;await runImportV2();
  if(!window.__lastImport||!window.__lastImport.ok)throw new Error(window.__lastImport?window.__lastImport.err:"import failed");
  if(opts.karaoke){const k=await (await srcDir.getFileHandle(opts.karaoke)).getFile();await addKaraoke(k);}
  return song;
}
(function srcUi(){
  const h=document.createElement("h3");h.textContent="Songs folder";const box=document.createElement("div");box.className="folder";box.id="srcBox";
  const anchor=[...document.querySelectorAll("aside h3")].find(x=>x.textContent==="Save folder");
  anchor.insertAdjacentElement("beforebegin",h);anchor.insertAdjacentElement("beforebegin",box);
  (async()=>{try{srcDir=await kvGet("srcdir");}catch(e){}
    if(srcDir){try{srcOK=(await srcDir.queryPermission({mode:"read"}))==="granted";}catch(e){srcOK=false;}}
    await scanSrc();renderSrc();})();
})();

/* ---------- one app folder: pick "Singing App" once; Songs/ is read for imports, Saves/ gets every auto-save ---------- */
let rootDir=null;
async function useRoot(){
  // If the picked folder itself holds the audio files (e.g. he picked "Songs"), read songs from it directly.
  let own=false;try{for await(const [name,h] of rootDir.entries())if(h.kind==="file"&&/\.(mp3|m4a|mp4|wav|aac|flac|ogg|opus|webm|aiff?)$/i.test(name)&&!name.startsWith(".")){own=true;break;}}catch(e){}
  if(own){ // the Songs folder itself was picked: read songs from it, create nothing inside it, and ask for the parent
    srcDir=rootDir;srcOK=true;dir=null;dirOK=false;await scanSrc();renderSrc();renderFolder();
    const fb=document.getElementById("folderBox");const w=document.createElement("div");w.className="warn";w.textContent="You picked the folder that holds the songs. Pick the \u201cSinging App\u201d folder above it instead, so saves go into its Saves folder.";fb.insertBefore(w,fb.firstChild);
    return;}
  srcDir=await rootDir.getDirectoryHandle("Songs",{create:true});
  dir=await rootDir.getDirectoryHandle("Saves",{create:true});
  srcOK=true;dirOK=true;await scanSrc();renderSrc();await loadFromFolder();
}
async function chooseRoot(){
  let h;try{h=await window.showDirectoryPicker({id:"pitchmap-root",mode:"readwrite"});}catch(e){return;}
  rootDir=h;await kvSet("root",rootDir);
  try{await useRoot();}catch(e){folderErr="Couldn't set up the folder: "+e.message;renderFolder();}
}
async function reconnectRoot(){
  if(!rootDir)return chooseRoot();
  if(await rootDir.requestPermission({mode:"readwrite"})==="granted")await useRoot();
}
chooseFolder=chooseRoot;chooseSrc=chooseRoot;
reconnect=async function(){if(rootDir)return reconnectRoot();if(dir&&await dir.requestPermission({mode:"readwrite"})==="granted"){dirOK=true;await loadFromFolder();}};
reconnectSrc=async function(){if(rootDir)return reconnectRoot();if(srcDir&&await srcDir.requestPermission({mode:"read"})==="granted"){srcOK=true;await scanSrc();renderSrc();}};
(async()=>{
  try{rootDir=await kvGet("root");}catch(e){rootDir=null;}
  if(!rootDir)return;
  let ok=false;try{ok=(await rootDir.queryPermission({mode:"readwrite"}))==="granted";}catch(e){}
  if(ok){try{await useRoot();}catch(e){}}
  else{ // show both boxes as "needs your OK again"
    try{srcDir=await rootDir.getDirectoryHandle("Songs");dir=await rootDir.getDirectoryHandle("Saves");}catch(e){srcDir=srcDir||rootDir;dir=dir||rootDir;}
    srcOK=false;dirOK=false;renderSrc();renderFolder();}
})();
