/* Pitch Map: microphone choice, mic delay, speaker leak handling and line timing (for singing without headphones) */
const LS=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v);}catch(e){return null;}};
let micStream=null,micId=null,micLabel="",micFell=false,micWhy="",micNote="",micLost="";const micEvt=[]; // what happened to the mic, with the time, kept with each attempt
const ecOn=()=>LS("pitchmap.ec")!=="0"; // Chrome removes the sound of the speakers from the mic
getMicFor=async function(){
  const want=(LS("pitchmap.mic")||"")+(ecOn()?"|ec":"");
  if(mic&&micId===want&&micStream&&micStream.active)return mic;
  const a=ctx();await a.resume();
  if(micStream)micStream.getTracks().forEach(t=>t.stop());
  const base={echoCancellation:ecOn(),noiseSuppression:false,autoGainControl:false},dev=LS("pitchmap.mic")||"";
  // Open the mic that was picked. If it refuses, try it again with plainer settings before giving up on it, and keep the real reason to show.
  let stream=null;micFell=false;micWhy="";micNote="";const gum=c=>navigator.mediaDevices.getUserMedia({audio:c}),saved=LS("pitchmap.micName")||"Your saved mic";
  if(dev){let present=true;try{const ds=await navigator.mediaDevices.enumerateDevices();if(ds.some(d=>d.kind==="audioinput"&&d.label))present=ds.some(d=>d.kind==="audioinput"&&d.deviceId===dev);}catch(e){}
    if(!present){micFell=true;micWhy=saved+" is not connected (or the Mac gave it a new id). Choose a mic in the list again.";}
    else{try{stream=await gum({...base,deviceId:{exact:dev}});}
      catch(e1){try{stream=await gum({echoCancellation:false,noiseSuppression:false,autoGainControl:false,deviceId:{exact:dev}});micNote="This mic would not open with Cancel speaker sound, so that is off for it.";}
        catch(e2){try{stream=await gum({deviceId:{exact:dev}});micNote="This mic only opens with Chrome's own sound processing on.";}
          catch(e3){micFell=true;micWhy=saved+" would not open ("+(e3&&e3.name==="NotReadableError"?"another app may be using it, or the Mac cannot start it":e3&&e3.name==="OverconstrainedError"?"the Mac no longer lists it under that id":(e3&&e3.name)||"unknown reason")+").";}}}}}
  if(!stream)stream=await gum(base);
  const tr=stream.getAudioTracks()[0];micLabel=tr?tr.label:"";micLost="";micEvt.push([Date.now(),"open",micLabel,micFell?1:0,micWhy||micNote]);if(micEvt.length>40)micEvt.shift();
  if(tr){const ev=k=>()=>{if(stream!==micStream)return;micEvt.push([Date.now(),k,micLabel]);micLost=k==="unmute"?"":k;showLag();};tr.onended=ev("ended");tr.onmute=ev("mute");tr.onunmute=ev("unmute");}micStream=stream;micId=want;
  const src=a.createMediaStreamSource(stream),an=a.createAnalyser();an.fftSize=4096;an.smoothingTimeConstant=0;src.connect(an);
  mic={an,buf:new Float32Array(an.fftSize),sr:a.sampleRate};micEC=ecOn();micLv.length=0;
  fillMics();return mic;
};
async function fillMics(){const sel=document.getElementById("sbMic");if(!sel||!navigator.mediaDevices.enumerateDevices)return;
  const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput"&&d.deviceId!=="communications");
  const cur=LS("pitchmap.mic")||"";sel.innerHTML="";
  ds.forEach(d=>{const o=document.createElement("option");o.value=d.deviceId==="default"?"":d.deviceId;o.textContent=d.label?(d.deviceId==="default"?d.label.replace(/^Default - /,"Mac's choice: "):d.label):"Microphone";sel.appendChild(o);});
  sel.value=[...sel.options].some(o=>o.value===cur)?cur:"";showLag();}
const wireless=()=>/airpods|bluetooth|buds|beats|wireless|headset/i.test(micLabel);
// seconds between the app sending a sound out and hearing it come back in through this mic
function roundTrip(){return 0;} // his decision (2026-12-31): assume no mic delay anywhere; saved measurements are ignored
function outDelay(){let o=0.03;try{const a=ctx();o=a.outputLatency||a.baseLatency||0.03;}catch(e){}return Math.min(0.3,Math.max(0.005,o));}
function headAdj(){const v=parseFloat(LS("pitchmap.headAdj"));return isFinite(v)?v:0;}
function headLag(){return outDelay()+headAdj();}         // the moving line shows what you are hearing right now
function scoreLag(){return 0;}            // your voice is compared with the note that was playing when you sang it
function showLag(){const e=document.getElementById("sbLag");if(!e)return;const sv=parseFloat(LS("pitchmap.lag."+(micLabel||"default"))),cal=isFinite(sv)&&sv>=(wireless()?0.06:0.015)&&sv<=0.4;
  const lv=document.getElementById("sbLive");if(lv){lv.textContent=micLost?"⚠ "+micLabel+(micLost==="ended"?" was disconnected. Press Test mic.":" has gone silent (the Mac may have switched it)."):micLabel?(micFell?"⚠ "+(micWhy||"The mic you picked would not open.")+" Listening on: "+micLabel:"Listening on: "+micLabel+(micNote?" · "+micNote:"")):"Mic not open yet";lv.style.color=micFell||micLost?"#e5484d":"";}
  e.textContent="";if(0)e.textContent=micLabel?"mic delay "+roundTrip().toFixed(2)+" s"+(cal?" (measured)":" (estimate)"):"";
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
  // loudness of the click tone at the mic, every 2 ms, by clock time
  const buf=new Float32Array(mic.an.fftSize),B=96,w=2*Math.PI*F/sr,step=B/sr,tl=new Map();
  const end=t0+N*gap+0.5;
  while(a.currentTime<end){mic.an.getFloatTimeDomainData(buf);const tr=a.currentTime;
    for(let o=0;o+B<=buf.length;o+=B){let c=0,s=0;for(let i=0;i<B;i++){c+=buf[o+i]*Math.cos(w*i);s+=buf[o+i]*Math.sin(w*i);}
      const k=Math.round((tr-(buf.length-o)/sr)/step);const v=Math.hypot(c,s)/B;if(!tl.has(k)||tl.get(k)<v)tl.set(k,v);}
    await new Promise(q=>setTimeout(q,15));}
  // lay the six clicks on top of each other: the true delay is where the tone shows up after every click
  const L=Math.round(0.42/step),per=[];for(let i=0;i<N;i++){const row=new Float32Array(L),k0=Math.round(beeps[i]/step);for(let j=0;j<L;j++)row[j]=tl.get(k0+j)||0;per.push(row);}
  const fold=new Float32Array(L);for(let j=0;j<L;j++){const v=per.map(r=>r[j]).sort((x,y)=>x-y);fold[j]=v[1];} // second-lowest of six: a stray noise in one or two clicks cannot fake it
  const srt=Array.from(fold).sort((x,y)=>x-y),base=srt[Math.floor(L*0.5)],pk=Math.max(...fold);
  const bad=why=>{msg(why);LEAK.cal={ok:false,why,pk,base};return null;};
  if(!(pk>Math.max(0.0008,base*5)))return bad("Could not hear the clicks clearly. Turn the speakers up a little and try again.");
  let j0=0;while(j0<L&&fold[j0]<base+(pk-base)*0.35)j0++;const d=j0*step;
  const lo=wireless()?0.06:0.015;
  if(d<lo||d>0.4)return bad("That reading ("+d.toFixed(2)+" s) does not look right for this mic, so the estimate is kept. Try once more with the speakers a little louder.");
  LEAK.cal={ok:true,d,pk,base};LS("pitchmap.lag."+(micLabel||"default"),String(+d.toFixed(3)));showLag();return d;
}
/* ---------- speaker leak: the music coming out of the speakers must not be scored as your singing ---------- */
const LEAK={env:null,key:null,k:0,ratios:[],now:0};
async function leakPrepare(sg,mode,bk){LEAK.env=null;LEAK.k=0;LEAK.ratios=[];LEAK.now=0;LEAK.gated=0;LEAK.calls=0;LEAK.hist=null;LEAK.unpitched=0;LEAK.rest=[];LEAK.floor=0;LEAK.pv=null;LEAK.octRun=0;LEAK.octFix=0;if(!bk||!bk.url)return;
  const key=sg.id+":"+mode;if(LEAK.key===key&&LEAK.saved){LEAK.env=LEAK.saved;return;}
  try{const blob=await kvGet((mode==="kar"?"kar:":"rec:")+sg.id);let buf=null;if(blob)buf=await decodeBlob(blob);else if(mode==="orig")buf=audioCache[sg.id]||null;if(!buf)return;
    const h=Math.round(buf.sampleRate/20),n=Math.floor(buf.length/h),env=new Float32Array(n),nc=buf.numberOfChannels,ch=[];for(let c=0;c<nc;c++)ch.push(buf.getChannelData(c));
    for(let i=0;i<n;i++){let s=0;const o=i*h;for(let k=0;k<h;k+=4){let v=0;for(let c=0;c<nc;c++)v+=ch[c][o+k];v/=nc;s+=v*v;}env[i]=Math.sqrt(s/(h/4));}
    LEAK.env=LEAK.saved=env;LEAK.key=key;}catch(e){}}
// The newest mic samples, brought down to about 12 kHz with the rumble below the voice removed (AirPods and room noise sit mostly there)
function micFrame(){const {an,buf,sr}=mic;an.getFloatTimeDomainData(buf);
  const f=Math.max(1,Math.round(sr/12000)),n=Math.floor(buf.length/f),x=new Float32Array(n),dsr=sr/f;
  for(let i=0;i<n;i++){let s=0;for(let k=0;k<f;k++)s+=buf[i*f+k];x[i]=s/f;}
  const rc=1/(2*Math.PI*90),al=rc/(rc+1/dsr);for(let pass=0;pass<2;pass++){let py=0,px=x[0];for(let i=0;i<n;i++){const y=al*(py+x[i]-px);px=x[i];py=y;x[i]=y;}}
  let e=0;for(let i=0;i<n;i++)e+=x[i]*x[i];return {x,n,dsr,rms:Math.sqrt(e/n)};}
function micRms(){return micFrame().rms;}
function leakTick(audioTime,vol,resting){ // audioTime: position in the backing file (null = no backing); resting: no word is due, so what the mic hears is room noise and leak
  if(!mic)return;const e=(LEAK.env&&audioTime!=null)?(LEAK.env[Math.max(0,Math.round((audioTime-roundTrip())*20))]||0):0,v=Math.max(0.05,vol||0);
  if(resting){const r=micRms();LEAK.rms=r;if(!LEAK.rest)LEAK.rest=[];LEAK.rest.push(r);if(LEAK.rest.length>200)LEAK.rest.shift();
    if(LEAK.rest.length>=10){const q=LEAK.rest.slice().sort((x,y)=>x-y);LEAK.floor=q[Math.floor(q.length*0.3)];}
    if(e>0.01){LEAK.ratios.push(r/(e*v));if(LEAK.ratios.length>300)LEAK.ratios.shift();
      if(LEAK.ratios.length>=15){const srt=LEAK.ratios.slice().sort((x,y)=>x-y);LEAK.k=srt[Math.floor(srt.length*0.5)];}}}
  LEAK.now=1.5*LEAK.k*e*v;}
// Live pitch from the mic. The loudness gate comes from the quiet moments between lines (room noise and speaker leak), never from the singing itself.
livePitch=function(){
  if(!mic)return null;const {x,n,dsr,rms}=micFrame();LEAK.rms=rms;LEAK.calls=(LEAK.calls||0)+1;
  if(!LEAK.hist)LEAK.hist=new Array(12).fill(0);LEAK.hist[Math.min(11,Math.max(0,Math.floor(Math.log2(Math.max(rms,1e-4)/1e-4))))]++; // loudness histogram, for looking at an attempt afterwards
  // Once a voice is sounding, the bar to keep following it is lower than the bar to start: the quiet end of a note and soft singing stay on the line.
  // With Cancel speaker sound on, Chrome has already removed the song, so the extra leak gate is not stacked on top of it.
  const nowT=performance.now()/1000,pv=LEAK.pv,cont=!!pv&&nowT-pv.t<0.15;
  const gate=Math.max(0.002,(LEAK.floor||0)*1.6,ecOn()?0:(LEAK.now||0))*(cont?0.6:1);
  if(rms<gate){LEAK.gated=(LEAK.gated||0)+1;return null;}
  const tauMin=Math.floor(dsr/700),tauMax=Math.ceil(dsr/70),Wn=n-tauMax-2,d=new Float32Array(tauMax+2);
  for(let tau=1;tau<=tauMax+1;tau++){let s=0;for(let j=0;j<Wn;j++){const v=x[j]-x[j+tau];s+=v*v;}d[tau]=s;}
  let run=0;for(let tau=1;tau<=tauMax+1;tau++){run+=d[tau];d[tau]=run?d[tau]*tau/run:1;}
  // the clearest repeat in the sound, then the shortest repeat that is nearly as clear (so a note is not mistaken for the one an octave below)
  let mn=1,best=-1;for(let tau=tauMin+1;tau<tauMax;tau++)if(d[tau]<mn){mn=d[tau];best=tau;}
  if(best<0){LEAK.unpitched=(LEAK.unpitched||0)+1;return null;}
  for(let tau=tauMin+1;tau<tauMax;tau++)if(d[tau]<=mn+0.08&&d[tau]<=d[tau-1]&&d[tau]<=d[tau+1]){best=tau;break;}
  const a=d[best-1],b=d[best],c=d[best+1],den=a-2*b+c,sh=den?0.5*(a-c)/den:0;let midi=69+12*Math.log2(dsr/(best+sh)/440);
  // a breathy or changing moment is still followed when it carries on from the note just before; a cold start has to be clearer
  if(mn>(cont&&Math.abs(midi-pv.m)<=2?0.6:0.4)){LEAK.unpitched=(LEAK.unpitched||0)+1;return null;}
  // A sudden leap of about an octave (or an octave and a fifth) for a split second is the detector slipping, not the singer: it is put back in the octave of the note before.
  // If the leap lasts (more than about an eighth of a second) it is real and is let through.
  if(cont){const dd=midi-pv.m,ad=Math.abs(dd),k=(ad>=10.5&&ad<=14)?12:(ad>=17.5&&ad<=20.5)?19:(ad>=22.5&&ad<=25.5)?24:0;
    if(k&&(LEAK.octRun||0)<8){LEAK.octRun=(LEAK.octRun||0)+1;LEAK.octFix=(LEAK.octFix||0)+1;const fixed=midi-Math.sign(dd)*k;LEAK.pv={t:nowT,m:fixed};return fixed;}
    if(!k)LEAK.octRun=0;}
  else LEAK.octRun=0;
  LEAK.pv={t:nowT,m:midi};return midi;
};
(function(){const bar=document.getElementById("singbar");if(!bar)return;
  const hp=document.getElementById("sbHead");if(hp&&hp.parentElement)hp.parentElement.style.display="none";
  const box=document.createElement("span");box.id="sbMicBox";box.style.cssText="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap";
  box.innerHTML=`<label title="Which microphone listens to you. AirPods work: song from the speakers, voice into the AirPods.">Mic <select id="sbMic" style="max-width:170px"><option value="">Mac's choice</option></select></label>
    <label title="Removes the song coming out of the speakers from what the mic hears, so only your voice is judged. Turn off when you wear headphones."><input type="checkbox" id="sbEc"> Cancel speaker sound</label>
    <button class="btn" id="sbTest" title="Opens the mic and shows which one is really listening. Tap the mic and watch the bar move.">Test mic</button>
    <span title="How loud the mic hears right now. Tap or scratch the mic you think is in use: this bar should jump." style="display:inline-block;width:90px;height:10px;border:1px solid var(--line);border-radius:5px;overflow:hidden;vertical-align:middle"><span id="sbLive2" style="display:block;height:100%;width:0;background:#16a34a"></span></span>
    <span class="sm" id="sbLive">Mic not open yet</span>
    <button class="btn" id="sbCal" title="Plays six short clicks through the speakers and times how long they take to reach this mic. Do it once per microphone.">Measure mic delay</button><span class="sm" id="sbLag"></span>
    <span title="Moves the line that travels across the words a touch earlier or later, if it feels ahead of or behind the music">Line <button id="sbHm">◀</button> <span id="sbHeadV">auto</span> <button id="sbHp">▶</button></span>`;
  const ref=document.getElementById("sbNud");bar.insertBefore(box,ref);
  document.getElementById("sbMic").onchange=e=>{LS("pitchmap.mic",e.target.value);LS("pitchmap.micName",e.target.value?e.target.options[e.target.selectedIndex].textContent:"");mic=null;getMicFor().catch(()=>{});};
  const ecb=document.getElementById("sbEc");ecb.checked=ecOn();ecb.onchange=()=>{LS("pitchmap.ec",ecb.checked?"1":"0");mic=null;getMicFor().catch(()=>{});};
  document.getElementById("sbTest").onclick=()=>{mic=null;getMicFor().then(showLag).catch(()=>{const lv=document.getElementById("sbLive");if(lv)lv.textContent="Chrome would not open a mic. Check the mic icon in the address bar.";});};
  setInterval(()=>{const b=document.getElementById("sbLive2");if(!b||bar.style.display==="none")return;let v=0;if(mic&&micStream&&micStream.active){try{v=(typeof S!=="undefined"&&S.running)?(LEAK.rms||0):micRms();}catch(e){}}
    b.style.width=Math.min(100,Math.round(Math.sqrt(v)*250))+"%";},80);
  document.getElementById("sbCal").style.display="none";
  document.getElementById("sbCal").onclick=()=>measureMicDelay();
  document.getElementById("sbHm").onclick=()=>nudgeHead(-0.02);document.getElementById("sbHp").onclick=()=>nudgeHead(0.02);
  fillMics();showLag();})();

try{navigator.mediaDevices.addEventListener("devicechange",()=>{micEvt.push([Date.now(),"devicechange",micLabel]);if(micEvt.length>40)micEvt.shift();fillMics();});}catch(e){}
