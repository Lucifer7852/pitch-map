/* Pitch Map: microphone choice, mic delay, speaker leak handling and line timing (for singing without headphones) */
const LS=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v);}catch(e){return null;}};
let micStream=null,micId=null,micLabel="";
getMicFor=async function(){ // no echo cancelling: it eats a voice that sings the same tune as the speakers. Leak is handled by loudness instead.
  const want=LS("pitchmap.mic")||"";
  if(mic&&micId===want&&micStream&&micStream.active)return mic;
  const a=ctx();await a.resume();
  if(micStream)micStream.getTracks().forEach(t=>t.stop());
  const base={echoCancellation:false,noiseSuppression:false,autoGainControl:false};
  let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:want?{...base,deviceId:{exact:want}}:base});}
  catch(e){stream=await navigator.mediaDevices.getUserMedia({audio:base});}
  const tr=stream.getAudioTracks()[0];micLabel=tr?tr.label:"";micStream=stream;micId=want;
  const src=a.createMediaStreamSource(stream),an=a.createAnalyser();an.fftSize=4096;an.smoothingTimeConstant=0;src.connect(an);
  mic={an,buf:new Float32Array(an.fftSize),sr:a.sampleRate};micEC=false;micLv.length=0;
  fillMics();return mic;
};
async function fillMics(){const sel=document.getElementById("sbMic");if(!sel||!navigator.mediaDevices.enumerateDevices)return;
  const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput"&&d.deviceId!=="communications");
  const cur=LS("pitchmap.mic")||"";sel.innerHTML="";
  ds.forEach(d=>{const o=document.createElement("option");o.value=d.deviceId==="default"?"":d.deviceId;o.textContent=d.label?(d.deviceId==="default"?d.label.replace(/^Default - /,"Mac's choice: "):d.label):"Microphone";sel.appendChild(o);});
  sel.value=[...sel.options].some(o=>o.value===cur)?cur:"";showLag();}
const wireless=()=>/airpods|bluetooth|buds|beats|wireless|headset/i.test(micLabel);
// seconds between the app sending a sound out and hearing it come back in through this mic
function roundTrip(){const s=parseFloat(LS("pitchmap.lag."+(micLabel||"default")));if(isFinite(s))return s;return wireless()?0.26:0.11;}
function outDelay(){let o=0.03;try{const a=ctx();o=a.outputLatency||a.baseLatency||0.03;}catch(e){}return Math.min(0.3,Math.max(0.005,o));}
function headAdj(){const v=parseFloat(LS("pitchmap.headAdj"));return isFinite(v)?v:0;}
function headLag(){return outDelay()+headAdj();}         // the moving line shows what you are hearing right now
function scoreLag(){return roundTrip()+0.045;}            // your voice is compared with the note that was playing when you sang it
function showLag(){const e=document.getElementById("sbLag");if(!e)return;const cal=isFinite(parseFloat(LS("pitchmap.lag."+(micLabel||"default"))));
  e.textContent=micLabel?"mic delay "+roundTrip().toFixed(2)+" s"+(cal?" (measured)":" (estimate)"):"";
  const h=document.getElementById("sbHeadV");if(h){const v=headAdj();h.textContent=v===0?"auto":(v>0?"+":"")+v.toFixed(2)+" s";}}
function nudgeHead(d){LS("pitchmap.headAdj",String(+(headAdj()+d).toFixed(2)));showLag();}
// Play a few clicks through the speakers and time how long they take to come back through the mic
async function measureMicDelay(){
  const msg=t=>{const e=document.getElementById("sbLag");if(e)e.textContent=t;};
  if(typeof S!=="undefined"&&S.running){msg("Stop singing first.");return;}
  try{await getMicFor();}catch(e){msg("No microphone access.");return;}
  const a=ctx(),sr=a.sampleRate,F=3000,N=6,gap=0.45,t0=a.currentTime+0.4,beeps=[];
  for(let i=0;i<N;i++){const tb=t0+i*gap,o=a.createOscillator(),g=a.createGain();o.frequency.value=F;g.gain.setValueAtTime(0,tb);g.gain.linearRampToValueAtTime(0.5,tb+0.003);g.gain.setValueAtTime(0.5,tb+0.03);g.gain.linearRampToValueAtTime(0,tb+0.04);
    o.connect(g);g.connect(a.destination);o.start(tb);o.stop(tb+0.05);beeps.push(tb);}
  msg("Measuring… keep quiet for 3 seconds");
  const buf=new Float32Array(mic.an.fftSize),B=96,found=beeps.map(()=>[]),w=2*Math.PI*F/sr;const base=[];
  const end=t0+N*gap+0.5;
  while(a.currentTime<end){mic.an.getFloatTimeDomainData(buf);const tr=a.currentTime;const e=[];
    for(let o=0;o+B<=buf.length;o+=B){let c=0,s=0;for(let i=0;i<B;i++){c+=buf[o+i]*Math.cos(w*i);s+=buf[o+i]*Math.sin(w*i);}e.push(Math.hypot(c,s)/B);}
    if(tr<t0)base.push(...e);
    else{const srt=base.slice().sort((x,y)=>x-y),thr=Math.max(0.0015,(srt[Math.floor(srt.length*0.95)]||0)*6);
      for(let k=1;k<e.length;k++)if(e[k]>thr&&e[k-1]<=thr){const on=tr-(buf.length-k*B)/sr;beeps.forEach((tb,i)=>{if(on>=tb-0.01&&on<tb+gap-0.05)found[i].push(on-tb);});}}
    await new Promise(q=>setTimeout(q,15));}
  const ds=found.map(f=>f.length?Math.min(...f):null).filter(x=>x!=null).sort((x,y)=>x-y);
  if(ds.length<3){msg("Could not hear the clicks. Turn the speakers up a little and try again.");return null;}
  const d=ds[Math.floor(ds.length/2)];LS("pitchmap.lag."+(micLabel||"default"),String(+d.toFixed(3)));showLag();return d;
}
/* ---------- speaker leak: the music coming out of the speakers must not be scored as your singing ---------- */
const LEAK={env:null,key:null,k:0,ratios:[],now:0};
async function leakPrepare(sg,mode,bk){LEAK.env=null;LEAK.k=0;LEAK.ratios=[];LEAK.now=0;if(!bk||!bk.url)return;
  const key=sg.id+":"+mode;if(LEAK.key===key&&LEAK.saved){LEAK.env=LEAK.saved;return;}
  try{const blob=await kvGet((mode==="kar"?"kar:":"rec:")+sg.id);let buf=null;if(blob)buf=await decodeBlob(blob);else if(mode==="orig")buf=audioCache[sg.id]||null;if(!buf)return;
    const h=Math.round(buf.sampleRate/20),n=Math.floor(buf.length/h),env=new Float32Array(n),nc=buf.numberOfChannels,ch=[];for(let c=0;c<nc;c++)ch.push(buf.getChannelData(c));
    for(let i=0;i<n;i++){let s=0;const o=i*h;for(let k=0;k<h;k+=4){let v=0;for(let c=0;c<nc;c++)v+=ch[c][o+k];v/=nc;s+=v*v;}env[i]=Math.sqrt(s/(h/4));}
    LEAK.env=LEAK.saved=env;LEAK.key=key;}catch(e){}}
function leakTick(audioTime,vol,resting){ // audioTime: position in the backing file; resting: no word is due, so anything the mic hears is leak
  if(!LEAK.env||!mic)return;const e=LEAK.env[Math.max(0,Math.round((audioTime-roundTrip())*20))]||0;
  if(resting&&e>0.01){mic.an.getFloatTimeDomainData(mic.buf);let s=0;for(let i=0;i<mic.buf.length;i+=4)s+=mic.buf[i]*mic.buf[i];const r=Math.sqrt(s/(mic.buf.length/4));
    LEAK.ratios.push(r/(e*Math.max(0.05,vol)));if(LEAK.ratios.length>300)LEAK.ratios.shift();
    if(LEAK.ratios.length>=15){const srt=LEAK.ratios.slice().sort((x,y)=>x-y);LEAK.k=srt[Math.floor(srt.length*0.6)];}}
  LEAK.now=1.8*LEAK.k*e*Math.max(0.05,vol);}
const livePitchBase=livePitch;
livePitch=function(){ // quieter than the leak from the speakers: not you
  if(LEAK.now>0&&mic){mic.an.getFloatTimeDomainData(mic.buf);let s=0;for(let i=0;i<mic.buf.length;i+=4)s+=mic.buf[i]*mic.buf[i];if(Math.sqrt(s/(mic.buf.length/4))<LEAK.now)return null;}
  return livePitchBase();};
(function(){const bar=document.getElementById("singbar");if(!bar)return;
  const hp=document.getElementById("sbHead");if(hp&&hp.parentElement)hp.parentElement.style.display="none";
  const box=document.createElement("span");box.id="sbMicBox";box.style.cssText="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap";
  box.innerHTML=`<label title="Which microphone listens to you. AirPods work: song from the speakers, voice into the AirPods.">Mic <select id="sbMic" style="max-width:170px"><option value="">Mac's choice</option></select></label>
    <button class="btn" id="sbCal" title="Plays six short clicks through the speakers and times how long they take to reach this mic. Do it once per microphone.">Measure mic delay</button><span class="sm" id="sbLag"></span>
    <span title="Moves the line that travels across the words a touch earlier or later, if it feels ahead of or behind the music">Line <button id="sbHm">◀</button> <span id="sbHeadV">auto</span> <button id="sbHp">▶</button></span>`;
  const ref=document.getElementById("sbNud");bar.insertBefore(box,ref);
  document.getElementById("sbMic").onchange=e=>{LS("pitchmap.mic",e.target.value);mic=null;getMicFor().catch(()=>{});};
  document.getElementById("sbCal").onclick=()=>measureMicDelay();
  document.getElementById("sbHm").onclick=()=>nudgeHead(-0.02);document.getElementById("sbHp").onclick=()=>nudgeHead(0.02);
  fillMics();showLag();})();
