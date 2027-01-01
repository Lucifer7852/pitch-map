/* Pitch Map: vocal range test, key change, "my take then the singer", and warm-ups */
const PLS=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v);}catch(e){return null;}};
const NN=m=>["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"][((Math.round(m)%12)+12)%12]+(Math.floor(Math.round(m)/12)-1);

/* ---------- key change ---------- */
// song.keyShift = how many notes the whole song is moved (0 = original). The original starting note is kept in song.baseMidi0, so the way back is always one click.
function keyShiftOf(sg){return sg&&sg.keyShift?sg.keyShift:0;}
function keyAudioShift(sg){const k=keyShiftOf(sg);return k-12*Math.round(k/12);} // the backing moves by the same key, kept within half an octave
function setKey(sg,k){k=Math.max(-12,Math.min(12,Math.round(k||0)));if(sg.baseMidi0==null)sg.baseMidi0=sg.baseMidi-(sg.keyShift||0);
  sg.keyShift=k;sg.baseMidi=sg.baseMidi0+k;try{save();}catch(e){}render();showKey();}
const keyCache=new Map();
function wavBlob(buf){const nc=Math.min(2,buf.numberOfChannels),n=buf.length,sr=buf.sampleRate,ab=new ArrayBuffer(44+n*nc*2),v=new DataView(ab),W=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  W(0,"RIFF");v.setUint32(4,36+n*nc*2,true);W(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,nc,true);v.setUint32(24,sr,true);v.setUint32(28,sr*nc*2,true);v.setUint16(32,nc*2,true);v.setUint16(34,16,true);W(36,"data");v.setUint32(40,n*nc*2,true);
  const ch=[];for(let c=0;c<nc;c++)ch.push(buf.getChannelData(c));const out=new Int16Array(ab,44);for(let i=0,o=0;i<n;i++)for(let c=0;c<nc;c++,o++){const s=Math.max(-1,Math.min(1,ch[c][i]));out[o]=s<0?s*32768:s*32767;}
  return new Blob([ab],{type:"audio/wav"});}
// The backing in the new key: the recording is resampled (which moves the pitch and the length together); the player then stretches it back to the right length without touching the pitch.
async function keyUrl(sg,mode,ks){const key=sg.id+":"+mode+":"+ks;if(keyCache.has(key))return keyCache.get(key);
  try{let blob=await kvGet((mode==="kar"?"kar:":"rec:")+sg.id);if(!blob&&mode==="orig"&&typeof audioUrl!=="undefined"&&audioUrl[sg.id])blob=await (await fetch(audioUrl[sg.id])).blob();if(!blob)return null;
    const src=await decodeBlob(blob),f=Math.pow(2,ks/12),sr=Math.min(44100,src.sampleRate),len=Math.ceil(src.duration/f*sr),nc=Math.min(2,src.numberOfChannels);
    const oc=new OfflineAudioContext(nc,len,sr),n=oc.createBufferSource();n.buffer=src;n.playbackRate.value=f;n.connect(oc.destination);n.start();
    const out=await oc.startRendering(),u=URL.createObjectURL(wavBlob(out));
    if(keyCache.size>=2){const k0=keyCache.keys().next().value;try{URL.revokeObjectURL(keyCache.get(k0));}catch(e){}keyCache.delete(k0);}
    keyCache.set(key,u);return u;}catch(e){return null;}}
function songSpan(sg){let lo=1e9,hi=-1e9;const b=sg.baseMidi0!=null?sg.baseMidi0:sg.baseMidi-(sg.keyShift||0);sg.lines.forEach(ln=>ln.p.forEach((_,i)=>{const m=b+shown(ln,i);if(m<lo)lo=m;if(m>hi)hi=m;}));return [lo,hi];}
function myRange(){try{const r=JSON.parse(PLS("pitchmap.range")||"null");return r&&isFinite(r.lo)&&isFinite(r.hi)&&r.hi-r.lo>=4?r:null;}catch(e){return null;}}
// the key that puts the song inside the voice: as little of the song as possible above the top or below the bottom (the top counts double), a note of room at each end, and no bigger move than needed
function bestKey(sg,rg){const [lo,hi]=songSpan(sg);let best=0,bc=1e9;for(let k=-12;k<=12;k++){const over=Math.max(0,hi+k-(rg.hi-1)),under=Math.max(0,(rg.lo+1)-(lo+k)),c=over*2+under+Math.abs(k)*0.12;if(c<bc-1e-9){bc=c;best=k;}}return best;}
function showKey(){const sel=document.getElementById("sbKey"),info=document.getElementById("sbKeyInfo");if(!sel||typeof song==="undefined"||!song)return;
  {const k0=keyShiftOf(song);if(!sel.querySelector('option[value="'+k0+'"]')){const o=document.createElement("option");o.value=k0;o.textContent=(k0>0?"+":"")+k0;sel.appendChild(o);}}
  sel.value=String(keyShiftOf(song));const rg=myRange(),[lo,hi]=songSpan(song),k=keyShiftOf(song);
  let t="Song: "+NN(lo+k)+" to "+NN(hi+k);if(rg){t+=" · your range: "+NN(rg.lo)+" to "+NN(rg.hi);const bk=bestKey(song,rg);if(bk!==k)t+=" · suggested key: "+(bk===0?"original":(bk>0?"+":"")+bk);}
  else t+=" · press Find my range";if(info)info.textContent=t;}

/* ---------- vocal range test ---------- */
async function rangeTest(){
  if(typeof S!=="undefined"&&S.running)return;
  const box=document.createElement("div");box.id="rangeBox";box.style.cssText="position:fixed;inset:0;z-index:9998;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;font:16px system-ui";
  box.innerHTML='<div style="background:#fff;border-radius:16px;padding:26px 30px;max-width:460px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.3)"><div id="rgT" style="font-weight:700;font-size:20px;margin-bottom:8px"></div><div id="rgS" style="color:#475569;min-height:48px"></div><div id="rgN" style="font-size:44px;font-weight:700;color:#2f6bff;min-height:60px;margin:8px 0"></div><div style="height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden"><div id="rgB" style="height:100%;width:0;background:#2f6bff"></div></div><button id="rgX" style="margin-top:16px;border:0;background:#e2e8f0;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer">Cancel</button></div>';
  document.body.appendChild(box);let cancel=false;box.querySelector("#rgX").onclick=()=>{cancel=true;box.remove();};
  const T=box.querySelector("#rgT"),Sx=box.querySelector("#rgS"),Nn=box.querySelector("#rgN"),B=box.querySelector("#rgB"),wait=ms=>new Promise(r=>setTimeout(r,ms));
  try{mic=null;await getMicFor();}catch(e){T.textContent="No microphone";Sx.textContent="Chrome would not open a mic.";return;}
  if(typeof LEAK!=="undefined"){LEAK.now=0;LEAK.pv=null;LEAK.floor=0;LEAK.rest=[];}
  T.textContent="Stay quiet for a moment";Sx.textContent="Measuring the room…";for(let i=0;i<40&&!cancel;i++){if(typeof leakTick==="function")leakTick(null,0,true);B.style.width=(i/40*100)+"%";await wait(25);}
  // a note counts when it is held steadily for about a third of a second, so a squeak or a growl in passing does not set the range
  const listen=async(title,sub,pick,secs)=>{T.textContent=title;Sx.textContent=sub;Nn.textContent="";const bins={};const t0=performance.now();let bestM=null;
    while(!cancel&&performance.now()-t0<secs*1000){const m=livePitch();if(m!=null&&m>33&&m<96){const k=Math.round(m);bins[k]=(bins[k]||0)+1;
        const ok=Object.keys(bins).map(Number).filter(q=>(bins[q]||0)+(bins[q-1]||0)*0.5+(bins[q+1]||0)*0.5>=20);if(ok.length){bestM=pick(ok);Nn.textContent=NN(bestM);}}
      B.style.width=((performance.now()-t0)/(secs*10))+"%";await new Promise(r=>requestAnimationFrame(r));}
    return bestM;};
  const lo=await listen("Sing your LOWEST note","Slide down to the lowest note you can sing comfortably and hold it. \"Aah\" works well.",a=>Math.min(...a),8);if(cancel)return;
  await wait(600);
  const hi=await listen("Now your HIGHEST note","Slide up to the highest note you can sing comfortably (not a shout) and hold it.",a=>Math.max(...a),8);if(cancel)return;
  if(lo==null||hi==null||hi-lo<4){T.textContent="I could not hear a clear range";Sx.textContent="Try again a little louder, holding each note for a second.";Nn.textContent="";box.querySelector("#rgX").textContent="Close";return;}
  PLS("pitchmap.range",JSON.stringify({lo,hi,at:Date.now()}));const bk=bestKey(song,{lo,hi}),[sl,sh]=songSpan(song);
  T.textContent="Your range: "+NN(lo)+" to "+NN(hi);Nn.textContent="";B.style.width="100%";
  Sx.innerHTML="This song runs from "+NN(sl)+" to "+NN(sh)+" in its original key.<br>"+(bk===0?"<b>The original key already suits you.</b>":"<b>Best key for you: "+(bk>0?"up ":"down ")+Math.abs(bk)+" note"+(Math.abs(bk)>1?"s":"")+"</b> ("+NN(sl+bk)+" to "+NN(sh+bk)+"). I have set it. Choose Original in the Key list to go back.");
  setKey(song,bk);box.querySelector("#rgX").textContent="Done";
}

/* ---------- hear your take, then the singer, for the same line ---------- */
let cmpStop=null;
async function compareLine(){
  const say=t=>{const e=document.getElementById("sbCmpMsg");if(e)e.textContent=t;};
  if(cmpStop){cmpStop();return;}
  if(typeof S==="undefined"||S.running){say("Stop singing first.");return;}
  const tk=S.lastTake;if(!tk||tk.id!==song.id||tk.a==null||tk.b==null){say("Sing a line first, then press this.");return;}
  const a=ctx();await a.resume();let stopped=false,node=null;cmpStop=()=>{stopped=true;try{node&&node.stop();}catch(e){}cmpStop=null;say("");const b=document.getElementById("sbCmp");if(b)b.textContent="▶ My take, then the singer";};
  const b=document.getElementById("sbCmp");if(b)b.textContent="■ Stop";
  const play=(buf,from,dur,detune)=>new Promise(res=>{if(stopped)return res();node=a.createBufferSource();node.buffer=buf;if(detune)node.detune.value=detune;node.connect(a.destination);node.onended=res;node.start(0,Math.max(0,from),Math.max(0.2,dur));});
  try{const blob=await kvGet("attrec:"+song.id);if(!blob){say("Your take was not recorded.");cmpStop();return;}
    const mine=await a.decodeAudioData(await blob.arrayBuffer());
    say("Line "+(tk.row+1)+": you");await play(mine,tk.a-0.1,tk.b-tk.a+0.4,0);if(stopped)return;
    await new Promise(r=>setTimeout(r,350));if(stopped)return;
    const ln=song.lines[tk.row],T=timeline(song)[tk.row],t0=T.st[0]-0.3,t1=T.end+0.4;let sbuf=null,from=t0;
    const v=await kvGet("voc:"+song.id); // the singer's voice on its own, as separated from the recording
    if(v&&v.pcm){const i0=Math.max(0,Math.floor(t0*v.sr)),i1=Math.min(v.pcm.length,Math.ceil(t1*v.sr));sbuf=a.createBuffer(1,Math.max(1,i1-i0),v.sr);const d=sbuf.getChannelData(0);let pk=1;for(let i=i0;i<i1;i++)pk=Math.max(pk,Math.abs(v.pcm[i]));for(let i=i0;i<i1;i++)d[i-i0]=v.pcm[i]/pk*0.9;from=0;}
    else{const rb=await kvGet("rec:"+song.id);if(rb)sbuf=await a.decodeAudioData(await rb.arrayBuffer());}
    if(!sbuf){say("The singer's recording is not stored for this song.");cmpStop();return;}
    say("Line "+(tk.row+1)+": the singer");await play(sbuf,from,t1-t0,(tk.ks||0)*100);
  }catch(e){say("Could not play it back.");}
  if(cmpStop)cmpStop();
}

/* ---------- warm-ups ---------- */
let warmAu=null,warmKey=null;
async function warmList(){let l=[];try{l=(await kvGet("warm:list"))||[];}catch(e){}
  const out=l.map(x=>({key:"db:"+x.id,name:x.name,get:async()=>kvGet("warm:"+x.id),del:x.id}));
  try{if(typeof rootDir!=="undefined"&&rootDir){const d=await rootDir.getDirectoryHandle("Warm-ups");for await(const [name,h] of d.entries())if(h.kind==="file"&&/\.(mp3|m4a|mp4|wav|aac|flac|ogg|opus|webm)$/i.test(name)&&!name.startsWith("."))out.push({key:"f:"+name,name:name.replace(/\.[^.]+$/,""),get:async()=>h.getFile()});}}catch(e){}
  return out.sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true}));}
async function renderWarm(){const box=document.getElementById("warmBox");if(!box)return;const items=await warmList();box.innerHTML="";
  if(!items.length){const e=document.createElement("div");e.className="sm";e.style.cssText="padding:2px 6px 6px;color:#64748b;font-size:12px";e.textContent="No warm-ups yet. Add audio files below, or put them in a “Warm-ups” folder inside your Singing App folder.";box.appendChild(e);}
  items.forEach(it=>{const row=document.createElement("div");row.className="song";row.style.cssText="display:flex;align-items:center;gap:6px";
    const on=warmKey===it.key&&warmAu&&!warmAu.paused;row.innerHTML='<span style="width:16px">'+(on?"⏸":"▶")+'</span><span style="flex:1"></span>';row.children[1].textContent=it.name;
    row.onclick=async()=>{if(warmKey===it.key&&warmAu){if(warmAu.paused)warmAu.play();else warmAu.pause();renderWarm();return;}
      if(warmAu){warmAu.pause();try{URL.revokeObjectURL(warmAu.src);}catch(e){}}
      const f=await it.get();if(!f)return;warmAu=new Audio(URL.createObjectURL(f));warmKey=it.key;warmAu.onended=()=>renderWarm();warmAu.ontimeupdate=()=>{const t=document.getElementById("warmT");if(t&&warmAu)t.textContent=fmtT(warmAu.currentTime)+" / "+fmtT(warmAu.duration||0);};try{await warmAu.play();}catch(e){}renderWarm();};
    if(it.del){const x=document.createElement("span");x.textContent="✕";x.title="Remove from the app";x.style.cssText="color:#94a3b8;padding:0 4px";x.onclick=async ev=>{ev.stopPropagation();if(!confirm("Remove “"+it.name+"” from the warm-ups?"))return;let l=(await kvGet("warm:list"))||[];l=l.filter(q=>q.id!==it.del);await kvSet("warm:list",l);try{await kvDel("warm:"+it.del);}catch(e){}renderWarm();};row.appendChild(x);}
    box.appendChild(row);});
  if(warmAu&&warmKey){const c=document.createElement("div");c.style.cssText="padding:2px 6px 6px;font-size:12px;color:#64748b;display:flex;gap:8px;align-items:center";c.innerHTML='<span id="warmT"></span><a href="#" id="warmBack">« 10 s</a><a href="#" id="warmFwd">10 s »</a><a href="#" id="warmStop">Stop</a>';box.appendChild(c);
    c.querySelector("#warmBack").onclick=e=>{e.preventDefault();warmAu.currentTime=Math.max(0,warmAu.currentTime-10);};c.querySelector("#warmFwd").onclick=e=>{e.preventDefault();warmAu.currentTime+=10;};
    c.querySelector("#warmStop").onclick=e=>{e.preventDefault();warmAu.pause();warmAu=null;warmKey=null;renderWarm();};}}
const fmtT=s=>{s=Math.max(0,Math.floor(s||0));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};
async function addWarm(files){let l=(await kvGet("warm:list"))||[];for(const f of files){const id="w"+Date.now()+Math.floor(Math.random()*1e4);await kvSet("warm:"+id,f);l.push({id,name:f.name.replace(/\.[^.]+$/,"")});}await kvSet("warm:list",l);renderWarm();}

/* ---------- controls ---------- */
(function(){
  const aside=document.querySelector("aside"),imp=document.getElementById("openImport");
  if(aside&&imp&&!document.getElementById("warmBox")){const h=document.createElement("h3");h.textContent="Warm-ups";const box=document.createElement("div");box.id="warmBox";
    const add=document.createElement("div");add.className="song add";add.textContent="+ Add warm-up audio…";const inp=document.createElement("input");inp.type="file";inp.accept="audio/*,.mp3,.m4a,.wav";inp.multiple=true;inp.style.display="none";
    add.onclick=()=>inp.click();inp.onchange=()=>{if(inp.files.length)addWarm([...inp.files]);inp.value="";};
    imp.after(h,box,add,inp);renderWarm();setTimeout(renderWarm,2500);}
  const bar=document.getElementById("singbar");if(!bar||document.getElementById("sbKey"))return;
  const box=document.createElement("span");box.style.cssText="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap";
  let opts="";for(let k=6;k>=-6;k--)opts+='<option value="'+k+'">'+(k===0?"Original":(k>0?"+"+k:k))+'</option>';
  box.innerHTML='<label title="Moves the whole song up or down: the backing, the notes and the singer\'s line together. Original is always one click away.">Key <select id="sbKey">'+opts+'</select></label><button class="btn" id="sbRange" title="Sing your lowest and highest notes. The app then moves the song into the key that suits your voice.">Find my range</button><span class="sm" id="sbKeyInfo"></span><button class="btn" id="sbCmp" title="Plays your last take of a line, then the singer on the same line">▶ My take, then the singer</button><span class="sm" id="sbCmpMsg"></span>';
  const ref=document.getElementById("sbNud");if(ref)bar.insertBefore(box,ref);else bar.appendChild(box);
  document.getElementById("sbKey").onchange=e=>{if(typeof S!=="undefined"&&S.running){showKey();return;}const k=+e.target.value;if(!document.querySelector('#sbKey option[value="'+k+'"]'))return;setKey(song,k);};
  document.getElementById("sbRange").onclick=()=>rangeTest();
  document.getElementById("sbCmp").onclick=()=>compareLine();
  const rs0=typeof renderSingBar==="function"?renderSingBar:null;if(rs0)renderSingBar=function(){const r=rs0.apply(this,arguments);try{const sel=document.getElementById("sbKey"),k=keyShiftOf(song);if(sel&&!sel.querySelector('option[value="'+k+'"]')){const o=document.createElement("option");o.value=k;o.textContent=(k>0?"+":"")+k;sel.appendChild(o);}showKey();}catch(e){}return r;};
  showKey();
})();
