/* Pitch Map v3: stronger pitch finder and word-to-note alignment (overrides the earlier versions) */
// improved pitch tracker: YIN with candidates + continuity (Viterbi-lite)
async function detectPitch2(x,sr,onProg){
  const Wn=Math.round(sr*0.046),hop=Math.round(sr*0.0116),tauMin=Math.floor(sr/900),tauMax=Math.ceil(sr/70);
  const nF=Math.max(0,Math.floor((x.length-Wn-tauMax-2)/hop));
  const rms=new Float32Array(nF);let maxR=0;
  for(let f=0;f<nF;f++){let s=0;const o=f*hop;for(let j=0;j<Wn;j++)s+=x[o+j]*x[o+j];rms[f]=Math.sqrt(s/Wn);}
  const sorted=Array.from(rms).sort((a,b)=>a-b);maxR=sorted[Math.floor(nF*.98)]||0;const noise=sorted[Math.floor(nF*.1)]||0;
  const gate=Math.max(maxR*0.05,noise*3);
  const d=new Float32Array(tauMax+2),cands=new Array(nF).fill(null);
  for(let f=0;f<nF;f++){
    if(f%400===0){onProg&&onProg(f/nF*0.9);await new Promise(r=>setTimeout(r,0));}
    if(rms[f]<gate)continue;
    const o=f*hop;
    for(let tau=1;tau<=tauMax+1;tau++){let s=0;for(let j=0;j<Wn;j++){const v=x[o+j]-x[o+j+tau];s+=v*v;}d[tau]=s;}
    let run=0;d[0]=1;
    for(let tau=1;tau<=tauMax+1;tau++){run+=d[tau];d[tau]=run?d[tau]*tau/run:1;}
    const cs=[];
    for(let tau=Math.max(2,tauMin);tau<=tauMax;tau++){
      if(d[tau]<0.5&&d[tau]<=d[tau-1]&&d[tau]<d[tau+1]){
        const a=d[tau-1],b=d[tau],c=d[tau+1],den=a-2*b+c,shift=den?0.5*(a-c)/den:0;
        cs.push({m:69+12*Math.log2(sr/(tau+shift)/440),c:b});}}
    if(cs.length){ // a dip at twice the true period looks just as good: prefer the shorter period (the higher octave) when both fit
      for(const a of cs)for(const b of cs)if(Math.abs(b.m-a.m-12)<0.6&&b.c<a.c+0.12){a.sub=1;break;}
      cs.sort((p,q)=>(p.c+(p.sub?0.25:0))-(q.c+(q.sub?0.25:0)));cands[f]=cs.slice(0,4);}
  }
  // Viterbi over runs of frames that have candidates
  const out=new Array(nF).fill(null),conf=new Float32Array(nF);
  let f=0;
  while(f<nF){
    if(!cands[f]){f++;continue;}
    let e=f;while(e+1<nF&&cands[e+1])e++;
    const n=e-f+1,cost=[],back=[];
    for(let i=0;i<n;i++){const C=cands[f+i];cost.push(new Float32Array(C.length));back.push(new Int8Array(C.length));
      for(let k=0;k<C.length;k++){const local=C[k].c*6+(C[k].sub?1.5:0)+(C[k].m>84?0.6:0)+(C[k].m<38?0.6:0);
        if(i===0){cost[i][k]=local;continue;}
        const P=cands[f+i-1];let bc=1e9,bk=0;
        for(let q=0;q<P.length;q++){const jump=Math.abs(C[k].m-P[q].m);const c=cost[i-1][q]+Math.min(jump,6)*0.25;if(c<bc){bc=c;bk=q;}}
        cost[i][k]=bc+local;back[i][k]=bk;}}
    let k=0;for(let q=1;q<cost[n-1].length;q++)if(cost[n-1][q]<cost[n-1][k])k=q;
    for(let i=n-1;i>=0;i--){const c=cands[f+i][k];out[f+i]=c.m;conf[f+i]=c.c;k=back[i][k];}
    f=e+1;
  }
  // drop low-confidence frames unless they sit inside a confident run
  for(let i=0;i<nF;i++){if(out[i]==null)continue;if(conf[i]>0.3){let ok=0;for(let k=-4;k<=4;k++)if(out[i+k]!=null&&conf[i+k]<=0.2)ok++;if(ok<3)out[i]=null;}}
  onProg&&onProg(1);
  return {midi:out,hopSec:hop/sr,rms:Array.from(rms)};
}
/* ---------- v3 alignment: frame-level notes (vibrato-proof) + syllable DP ---------- */
function med(a){const s=a.slice().sort((x,y)=>x-y);return s[Math.floor(s.length/2)];}
// fold octave slips, then flatten vibrato
function cleanTrack(raw){
  const n=raw.length,a=raw.slice();
  for(let i=0;i<n;i++){if(raw[i]==null)continue;const w=[];for(let k=-40;k<=40;k+=2)if(raw[i+k]!=null)w.push(raw[i+k]);
    if(w.length<6)continue;const ref=med(w);let v=raw[i];while(v-ref>8)v-=12;while(ref-v>8)v+=12;a[i]=v;}
  const out=new Array(n).fill(null);
  for(let i=0;i<n;i++){if(a[i]==null)continue;const w=[];for(let k=-8;k<=8;k++)if(a[i+k]!=null)w.push(a[i+k]);out[i]=w.length>=4?med(w):null;}
  return out;
}
function tuningOf(notes){ // how far the singer sits from concert pitch, in semitones (-0.5..0.5); 0 when unclear
  let sx=0,sy=0,W=0;for(const g of notes){const d=g.t1-g.t0;if(d<0.3)continue;const a=2*Math.PI*(g.pitch-Math.round(g.pitch));sx+=Math.cos(a)*d;sy+=Math.sin(a)*d;W+=d;}
  if(!W||Math.hypot(sx,sy)/W<0.45)return 0;
  return Math.atan2(sy,sx)/(2*Math.PI);
}
function notesOf(sm,hop){
  const notes=[];let cur=null,gap=0,pend=[];
  const close=()=>{if(cur){cur.pitch=med(cur.v);notes.push({t0:cur.s*hop,t1:(cur.e+1)*hop,pitch:cur.pitch});}cur=null;pend=[];};
  for(let i=0;i<sm.length;i++){const v=sm[i];
    if(v==null){gap++;if(gap*hop>0.13)close();continue;}
    gap=0;
    if(!cur){cur={s:i,e:i,v:[v]};continue;}
    const ref=med(cur.v.slice(-20));
    if(Math.abs(v-ref)>0.75){pend.push([i,v]);
      if(pend.length>=7){cur.e=pend[0][0]-1;const p=pend;close();cur={s:p[0][0],e:i,v:p.map(q=>q[1])};}}
    else{if(pend.length){pend=[];}cur.v.push(v);cur.e=i;}
  }
  close();
  // absorb tiny notes (slides, consonant blips)
  let out=notes.filter(nn=>nn.t1-nn.t0>=0.05);
  for(let pass=0;pass<3;pass++){
    for(let i=0;i<out.length;i++){const nn=out[i];if(nn.t1-nn.t0>=0.11)continue;
      const L=out[i-1],R=out[i+1];const dl=L&&nn.t0-L.t1<0.08?Math.abs(L.pitch-nn.pitch):99,dr=R&&R.t0-nn.t1<0.08?Math.abs(R.pitch-nn.pitch):99;
      if(dl>=99&&dr>=99)continue;
      if(dl<=dr){L.t1=nn.t1;}else{R.t0=nn.t0;}
      out.splice(i,1);i--;}
  }
  // join neighbours that are the same pitch with no real gap
  for(let i=0;i<out.length-1;i++){const a=out[i],b=out[i+1];
    if(b.t0-a.t1<0.06&&Math.abs(a.pitch-b.pitch)<0.5){const da=a.t1-a.t0,db=b.t1-b.t0;a.pitch=(a.pitch*da+b.pitch*db)/(da+db);a.t1=b.t1;out.splice(i+1,1);i--;}}
  return out;
}
function lrcOffset2(env,hop,lrc){
  const s=env.slice().sort((a,b)=>a-b),thr=s[Math.floor(s.length*.95)]*0.1;
  const v=t=>{const i=Math.round(t/hop);return i>=0&&i<env.length&&env[i]>thr?1:0;};
  let best=0,bs=-1e9;
  for(let d=-1.5;d<=1.501;d+=0.05){let sc=0;
    for(const L of lrc){for(let t=0.05;t<=0.8;t+=0.05)sc+=v(L.t+d+t);for(let t=0.05;t<=0.4;t+=0.05)sc-=1.5*v(L.t+d-t);}
    sc-=Math.abs(d)*3;if(sc>bs){bs=sc;best=d;}}
  return +best.toFixed(2);
}
// split a note into k parts at the deepest loudness dips
function splitNote(nn,k,env,hop){
  if(k<=1)return [nn];
  const i0=Math.round(nn.t0/hop),i1=Math.round(nn.t1/hop),cuts=[];
  const dips=[];
  if(env)for(let i=i0+6;i<i1-6;i++){let isMin=true;for(let q=-5;q<=5;q++)if(env[i+q]<env[i])isMin=false;
    if(isMin){let hi=0;for(let q=-14;q<=14;q++)hi=Math.max(hi,env[i+q]||0);dips.push({i,depth:hi?1-env[i]/hi:0});}}
  dips.sort((a,b)=>b.depth-a.depth);
  const minD=(i1-i0)/(k*2.5);
  for(const d of dips){if(cuts.length>=k-1)break;if(d.depth<0.12)break;if(cuts.every(c=>Math.abs(c-d.i)>=minD))cuts.push(d.i);}
  if(cuts.length<k-1){cuts.length=0;for(let q=1;q<k;q++)cuts.push(Math.round(i0+(i1-i0)*q/k));} // not enough clear dips: even split
  cuts.sort((a,b)=>a-b);const out=[];let p=nn.t0;
  for(const c of cuts){out.push({t0:p,t1:c*hop,pitch:nn.pitch,split:true});p=c*hop;}out.push({t0:p,t1:nn.t1,pitch:nn.pitch,split:true});
  return out;
}
function assignSyl(notes,N,env,hop,w,anc){
  notes=notes.map(x=>({...x}));
  // fewer notes than syllables: split the notes that are longest per syllable
  if(notes.length<N){const k=notes.map(()=>1);let need=N-notes.length;
    while(need>0){let bi=0,bv=-1;notes.forEach((nn,i)=>{const v=(nn.t1-nn.t0)/k[i];if(v>bv){bv=v;bi=i;}});k[bi]++;need--;}
    notes=notes.flatMap((nn,i)=>splitNote(nn,k[i],env,hop));}
  const M=notes.length;if(M===N)return notes;
  // more notes than syllables: best grouping into N contiguous groups
  const tot=notes.reduce((s,nn)=>s+nn.t1-nn.t0,0),W=w.reduce((a,b)=>a+b,0);
  const gcost=(a,b,k)=>{let dur=0,c=0;for(let i=a;i<=b;i++){const x=notes[i];dur+=x.t1-x.t0;
      if(i>a){const y=notes[i-1];c+=(x.t0-y.t1)*3+Math.min(x.t1-x.t0,y.t1-y.t0)*Math.min(Math.max(0,Math.abs(x.pitch-y.pitch)-0.8),7)+0.03;}}
    const exp=tot*w[k]/W;const r=Math.log((dur+0.05)/(exp+0.05));
    let ac=0;if(anc&&anc[k]!=null){const dv=Math.abs(notes[a].t0-anc[k]);ac=Math.min(Math.max(0,dv-0.15),1.2)*1.5;} // the word was heard starting about here
    return c+r*r*0.25+ac;};
  const INF=1e9,dp=[],bk=[];
  for(let k=0;k<N;k++){dp.push(new Array(M).fill(INF));bk.push(new Array(M).fill(-1));}
  for(let j=0;j<M;j++)dp[0][j]=gcost(0,j,0);
  for(let k=1;k<N;k++)for(let j=k;j<M;j++)for(let i=k;i<=j;i++){const c=dp[k-1][i-1]+gcost(i,j,k);if(c<dp[k][j]){dp[k][j]=c;bk[k][j]=i;}}
  const out=[];let j=M-1;
  for(let k=N-1;k>=0;k--){const i=k===0?0:bk[k][j];const wt=x=>(x.t1-x.t0)*(x.loud||0.5);let best=notes[i];for(let q=i;q<=j;q++)if(wt(notes[q])>wt(best))best=notes[q];
    out.unshift({t0:notes[i].t0,t1:notes[j].t1,pitch:best.pitch});j=i-1;}
  return out;
}
// A pause in the singing belongs where the words pause: after a comma or full stop, or before a word that starts a new sentence.
// The line is cut at those places and each part is matched to its own notes, so a long held note is no longer shared with the word after the pause.
function phraseFit(text,syl,notes,env,hop,w,anc,sylsOfLine){
  const whole=()=>assignSyl(notes,syl.length,env,hop,w,anc);
  try{
    const words=text.trim().split(/\s+/).filter(Boolean),B=[];let k=0;
    words.forEach((wd,wi)=>{const n=sylsOfLine(wd).length;
      if(wi>0&&k>0&&k<syl.length){const prev=words[wi-1],cap=/^[A-Z]/.test(wd)&&!/^I(\b|')/.test(wd);
        if(/[,.;:!?\u2026\u2014)]["'\u2019]?$/.test(prev)||cap)B.push(k);}
      k+=n;});
    if(k!==syl.length||!B.length||notes.length<2)return whole();
    let G=[];for(let j=0;j+1<notes.length;j++){const gap=notes[j+1].t0-notes[j].t1;if(gap>=0.3)G.push({j,gap});}
    if(!G.length)return whole();
    G=G.slice().sort((a,b)=>b.gap-a.gap).slice(0,6).sort((a,b)=>a.j-b.j);const Bs=B.slice(0,6);
    const total=notes.reduce((s,g)=>s+g.t1-g.t0,0)||1,cum=[];let c=0;notes.forEach(g=>{c+=g.t1-g.t0;cum.push(c/total);});
    const m=Math.min(Bs.length,G.length);let best=null;
    const comb=(arr,n,st,cur,out)=>{if(cur.length===n){out.push(cur.slice());return;}for(let i=st;i<arr.length;i++){cur.push(arr[i]);comb(arr,n,i+1,cur,out);cur.pop();}};
    for(let n=m;n>=1&&!best;n--){const cb=[],cg=[];comb(Bs,n,0,[],cb);comb(G,n,0,[],cg);
      for(const bs of cb)for(const gs of cg){let sc=0;for(let q=0;q<n;q++)sc+=Math.min(1.5,gs[q].gap)-2*Math.abs(bs[q]/syl.length-cum[gs[q].j]);
        if(!best||sc>best.sc)best={sc,bs,gs};}}
    if(!best||best.sc<=0)return whole();
    const out=[];let s0=0,n0=0;
    for(let q=0;q<=best.bs.length;q++){const s1=q<best.bs.length?best.bs[q]:syl.length,n1=q<best.gs.length?best.gs[q].j+1:notes.length;
      const part=notes.slice(n0,n1);if(!part.length||s1<=s0)return whole();
      const fit=assignSyl(part,s1-s0,env,hop,w.slice(s0,s1),anc?anc.slice(s0,s1):null);if(!fit||fit.length!==s1-s0)return whole();
      out.push(...fit);s0=s1;n0=n1;}
    return out.length===syl.length?out:whole();
  }catch(e){return whole();}
}
function alignLines(raw,hop,env,lrc,sylsOfLine,durSec,anchors){
  const sm=cleanTrack(raw);let all=notesOf(sm,hop);
  if(env){const s=env.slice().sort((a,b)=>a-b),ref=s[Math.floor(s.length*.95)]||1; // quiet notes are backing singers or leftover instruments
    all.forEach(g=>{let e=0,c=0;for(let i=Math.round(g.t0/hop);i<Math.round(g.t1/hop);i++){e+=env[i]||0;c++;}g.loud=c?e/c/ref:0;});
    all=all.filter(g=>g.loud>=0.2);}
  const d=env?lrcOffset2(env,hop,lrc):0,tune=tuningOf(all);
  const res=[];let prevPitch=null;
  lrc.forEach((L,i)=>{const syl=sylsOfLine(L.text);if(!syl.length)return;
    const w0=L.t+d-0.35,w1=(i+1<lrc.length?lrc[i+1].t+d:Math.min(L.t+d+15,durSec||1e9))-0.35;
    let inW=all.filter(g=>{const c=g.t0+Math.min(0.15,(g.t1-g.t0)/2);return c>=w0&&c<w1;});
    while(inW.length>syl.length&&inW.length>1&&inW[inW.length-1].t0-inW[inW.length-2].t1>2.5)inW.pop();
    if(inW.length>1){const ex=[];inW.forEach(g=>{const k=Math.max(1,Math.round((g.t1-g.t0)/0.1));for(let q=0;q<k;q++)ex.push(g.pitch);});const mp=med(ex);
      const keep=inW.filter(g=>Math.abs(g.pitch-mp)<=8.5||g.t1-g.t0>=0.5);if(keep.length)inW=keep;}
    const w=syl.map((_,k)=>k===syl.length-1?1.6:1);let fit;
    let anc=null;const wa=anchors&&anchors[i];
    if(wa){anc=[];const words=L.text.trim().split(/\s+/).filter(Boolean);let k=0;
      words.forEach((wd,wi)=>{const n=sylsOfLine(wd).length;anc[k]=wa[wi]!=null?wa[wi]:null;for(let q=1;q<n;q++)anc[k+q]=null;k+=n;});
      if(k!==syl.length)anc=null;}
    if(inW.length)fit=phraseFit(L.text,syl,inW,env,hop,w,anc,sylsOfLine);
    else{const span=Math.min(w1-w0-0.35,syl.length*0.6);fit=syl.map((_,k)=>({t0:w0+0.35+span*k/syl.length,t1:w0+0.35+span*(k+1)/syl.length,pitch:prevPitch,guess:true}));}
    fit.forEach(g=>{if(g.pitch!=null)prevPitch=g.pitch;});
    // cross-check the words against what was actually sung in this stretch
    const sung=inW.reduce((s,g)=>s+g.t1-g.t0,0);let weak=null;
    if(!inW.length)weak="no singing found here";
    else if(sung<syl.length*0.09||inW.length<syl.length*0.34)weak="fewer sung notes than words: check";
    res.push({syl,fit,weak});});
  const key=keyOf(all,tune);
  return {res,offset:d,tune,sm,notes:all,key};
}

// which key the song is in, from how long each note name is sung (Krumhansl profiles)
function keyOf(notes,tune){const h=new Array(12).fill(0);for(const g of notes){const pc=((Math.round(g.pitch-tune)%12)+12)%12;h[pc]+=(g.t1-g.t0)*(g.loud||0.5);}
  const MAJ=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],MIN=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  const corr=(p,r)=>{let mh=0,mp=0;for(let i=0;i<12;i++){mh+=h[i];mp+=p[i];}mh/=12;mp/=12;let a=0,b=0,c=0;for(let i=0;i<12;i++){const x=h[(i+r)%12]-mh,y=p[i]-mp;a+=x*y;b+=x*x;c+=y*y;}return a/Math.sqrt(b*c||1);};
  let best={r:0,minor:false,s:-2};for(let r=0;r<12;r++)for(const minor of [false,true]){const s=corr(minor?MIN:MAJ,r);if(s>best.s)best={r,minor,s};}
  best.clear=best.s>0.6;best.scale=(best.minor?[0,2,3,5,7,8,10,11]:[0,2,4,5,7,9,11]).map(x=>(x+best.r)%12);return best;}
// a note sung between two piano keys goes to the one that belongs to the song's key; a note sung squarely on a key stays
function snapToKey(p,key){if(p==null)return null;const r=Math.round(p);if(!key||!key.clear||Math.abs(p-r)<0.25)return r;const pc=((r%12)+12)%12;if(key.scale.includes(pc))return r;
  const o=p>=r?r+1:r-1;return key.scale.includes(((o%12)+12)%12)?o:r;}

/* ---------- wire into the app ---------- */
let alignAnchors=null;
let lastRaw=null,lastEnv=null;
detectPitch=async function(x,sr,onProg){const r=await detectPitch2(x,sr,onProg);lastRaw=r.midi;lastEnv=r.rms;return {midi:r.midi,hopSec:r.hopSec};};
analyseSynced=function(sm,hop,lrc,durSec){
  const same=lastRaw&&lastRaw.length===sm.length;
  const A=alignLines(same?lastRaw:sm,hop,same?lastEnv:null,lrc,sylsOfLine,durSec,alignAnchors);
  if(!A.notes.length)throw new Error("No sung notes found. Try a clearer recording.");
  const F={syl:[],p:[],tc:[],ts:[],te:[],trace:[],beats:[],marks:[],notes:[],corr:[],pron:{},timed:true},bounds=[],pitches=[];
  let nWeak=0;
  A.res.forEach(({syl,fit,weak})=>{bounds.push(F.syl.length);if(weak){nWeak++;F.notes.push({i:F.syl.length,text:weak,auto:true});}
    lyricPhrases(syl).forEach(ph=>bounds.push(F.syl.length+ph[0]));
    fit.forEach((g,k)=>{F.syl.push(syl[k]);pitches.push(g.pitch==null?null:g.pitch-A.tune);F.ts.push(+g.t0.toFixed(3));F.te.push(+g.t1.toFixed(3));F.tc.push(+((g.t0+g.t1)/2).toFixed(3));});});
  const known=pitches.filter(x=>x!=null);
  const base=Math.round(median(known))-5;
  F.p=pitches.map(x=>x==null?5:snapToKey(x,A.key)-base);
  for(let f=0;f<A.sm.length;f+=2)if(A.sm[f]!=null)F.trace.push([+(f*hop).toFixed(3),+(A.sm[f]-A.tune-base).toFixed(2)]);
  return {lines:packRows(F,bounds),base,found:A.notes.length,N:F.syl.length,offset:A.offset,tune:A.tune,weak:nWeak,nLines:A.res.length};
};

/* ---------- syllables: common lyric words the rules get wrong ---------- */
const SYL_FIX={every:["ev","ery"],everything:["ev","ery","thing"],everyone:["ev","ery","one"],everybody:["ev","ery","bo","dy"],everywhere:["ev","ery","where"],
  someone:["some","one"],something:["some","thing"],sometimes:["some","times"],somewhere:["some","where"],somebody:["some","bo","dy"],somehow:["some","how"],
  anyone:["a","ny","one"],anything:["a","ny","thing"],anywhere:["a","ny","where"],anymore:["a","ny","more"],
  without:["with","out"],within:["with","in"],highway:["high","way"],byway:["by","way"],maybe:["may","be"],goodbye:["good","bye"],
  lonely:["lone","ly"],lovely:["love","ly"],surely:["sure","ly"],really:["real","ly"],
  traveled:["trav","eled"],travelled:["trav","elled"],settled:["set","tled"],little:["lit","tle"],people:["peo","ple"],
  exemption:["ex","emp","tion"],regrets:["re","grets"],business:["busi","ness"],different:["diff","erent"],memories:["mem","ories"],
  beautiful:["beau","ti","ful"],heaven:["hea","ven"],wishes:["wi","shes"],fire:["fire"],hour:["hour"],our:["our"],
  quiet:["qui","et"],being:["be","ing"],doing:["do","ing"],going:["go","ing"],seeing:["see","ing"],crying:["cry","ing"],trying:["try","ing"],dying:["dy","ing"],flying:["fly","ing"],
  isn:["is","n"],couldn:["could","n"],wouldn:["would","n"],shouldn:["should","n"],didn:["did","n"],doesn:["does","n"],hadn:["had","n"],wasn:["was","n"]};
const syllabify0=syllabify;
syllabify=function(word){
  const m=word.match(/^([^A-Za-z]*)([A-Za-z']+)(.*)$/);if(!m)return [word];
  const core=m[2],lc=core.toLowerCase();
  // contractions: isn't = is-n't, couldn't = could-n't; other 't / 's / 'll / 're / 've / 'd add no syllable
  const ap=lc.indexOf("'");
  let key=lc,tail="";
  if(ap>0){key=lc.slice(0,ap);tail=core.slice(ap);}
  const fix=SYL_FIX[key]||(ap<0?null:null);
  let parts;
  if(fix){let p=0;parts=fix.map(s=>{const out=core.slice(p,p+s.length);p+=s.length;return out;});if(tail)parts[parts.length-1]+=tail;}
  else if(ap>0){parts=syllabify0(core.slice(0,ap));parts[parts.length-1]+=tail;}
  else return syllabify0(word);
  parts[0]=m[1]+parts[0];parts[parts.length-1]+=m[3];return parts.filter(Boolean);
};
/* ---------- karaoke line-up v2: follows the harmony, copes with a karaoke track that runs a little faster or slower ---------- */
function fftMag(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);
    for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<len/2;k++){const a=i+k,b=a+len/2,xr=re[b]*cr-im[b]*ci,xi=re[b]*ci+im[b]*cr;re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t;}}}}
function monoAt(buf,target){ // mono Float32Array at about `target` Hz
  const f=Math.max(1,Math.round(buf.sampleRate/target)),sr=buf.sampleRate/f,nc=buf.numberOfChannels,ch=[];for(let c=0;c<nc;c++)ch.push(buf.getChannelData(c));
  const n=Math.floor(buf.length/f),x=new Float32Array(n);for(let i=0;i<n;i++){let s=0;for(let k=0;k<f;k++)for(let c=0;c<nc;c++)s+=ch[c][i*f+k];x[i]=s/(f*nc);}return {x,sr};
}
const KHOP=0.05;
function chromaOf(x,sr){ // 12 numbers every 0.05 s: how strong each note name is
  const N=4096,h=Math.round(sr*KHOP),win=new Float32Array(N);for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
  const bins=[];for(let k=1;k<N/2;k++){const fr=k*sr/N;if(fr>60&&fr<2000)bins.push([k,((Math.round(12*Math.log2(fr/440))%12)+12)%12]);}
  const nF=Math.max(0,Math.floor((x.length-N)/h)),out=new Float32Array(nF*12),re=new Float32Array(N),im=new Float32Array(N);
  for(let f=0;f<nF;f++){const o=f*h;for(let i=0;i<N;i++){re[i]=x[o+i]*win[i];im[i]=0;}fftMag(re,im);
    let nn=0;for(const [k,pc] of bins)out[f*12+pc]+=Math.hypot(re[k],im[k]);for(let c=0;c<12;c++)nn+=out[f*12+c]**2;nn=Math.sqrt(nn)||1;for(let c=0;c<12;c++)out[f*12+c]/=nn;}
  return {c:out,n:nF};
}
function chromaLag(A,B,a0,a1,l0,l1,step){ // best lag (frames) of B against A[a0..a1): B[i+lag] ~ A[i]
  let best=null;const vals=[];
  for(let L=l0;L<=l1;L+=step){const i0=Math.max(a0,-L),i1=Math.min(a1,B.n-L);if(i1-i0<(a1-a0)*0.6){vals.push(null);continue;}
    let s=0;for(let i=i0;i<i1;i+=2){const p=i*12,q=(i+L)*12;for(let c=0;c<12;c++)s+=A.c[p+c]*B.c[q+c];}s/=Math.ceil((i1-i0)/2);vals.push(s);if(!best||s>best.s)best={s,L};}
  const v=vals.filter(x=>x!=null);if(!best||v.length<5)return null;let m=0,sd=0;for(const q of v)m+=q;m/=v.length;for(const q of v)sd+=(q-m)**2;sd=Math.sqrt(sd/v.length)||1;
  return {lag:best.L,s:best.s,z:(best.s-m)/sd};
}
function karaokeMap(A,B){ // A = song, B = karaoke. Returns {offset, map:[[songTime, lag]], z}
  const g=chromaLag(A,B,0,A.n,-Math.round(40/KHOP),Math.round(60/KHOP),2);if(!g)return null;
  const W=Math.round(30/KHOP),stp=Math.round(10/KHOP),pts=[];let prev=g.lag;
  for(let a0=0;a0+W<=A.n;a0+=stp){const r=chromaLag(A,B,a0,a0+W,prev-Math.round(2/KHOP),prev+Math.round(2/KHOP),1);
    if(r&&r.z>1.2){pts.push([(a0+W/2)*KHOP,r.lag*KHOP]);prev=Math.round(prev*0.5+r.lag*0.5);}}
  // median-smooth the lags
  const sm=pts.map((p,i)=>{const w=pts.slice(Math.max(0,i-1),i+2).map(q=>q[1]).sort((x,y)=>x-y);return [+p[0].toFixed(1),+w[Math.floor(w.length/2)].toFixed(2)];});
  const lags=sm.map(p=>p[1]),spread=lags.length?Math.max(...lags)-Math.min(...lags):0;
  return {offset:+(g.lag*KHOP).toFixed(2),z:+g.z.toFixed(1),map:spread>0.12&&sm.length>=3?sm:null};
}
function karLagAt(k,t){if(!k)return 0;const m=k.map;if(!m||!m.length)return k.offset||0;const adj=k.adj||0;
  if(t<=m[0][0])return m[0][1]+adj;for(let i=1;i<m.length;i++)if(t<=m[i][0]){const a=m[i-1],b=m[i];return a[1]+(b[1]-a[1])*(t-a[0])/(b[0]-a[0])+adj;}return m[m.length-1][1]+adj;}
function karSongTime(k,kt){let t=kt-karLagAt(k,kt);for(let i=0;i<3;i++)t=kt-karLagAt(k,t);return t;}

/* ---------- "Find the notes again": re-run the newest note finder on a song already in the app ---------- */
async function refindNotes(){
  const sg=song,info=document.getElementById("actMsg");
  if(!sg.lrc){info.textContent="This song has no timed lyrics, so it can't be redone automatically.";return;}
  // a song whose words were checked one by one against the recording must not be redone by accident: that would undo the check
  let checked=!!sg.xcheck;try{const b=JSON.parse(localStorage.getItem("pitchmap.backup.beforeCrossCheck")||"null");if(b&&b.id===sg.id)checked=true;}catch(e){}
  if(checked&&!confirm("STOP: the words of “"+sg.title+"” were checked one by one against the recording. Finding the notes again would undo that and bring old mistakes back.\n\nPress Cancel to keep the checked version (recommended)."))return;
  if(!confirm("Find the notes again for “"+sg.title+"”? Dots you fixed by hand in this song will be replaced."))return;
  info.textContent="Finding the notes again…";await new Promise(r=>setTimeout(r,30));
  try{localStorage.setItem("pitchmap.backup.beforeRefind",JSON.stringify(sg));}catch(e){}
  try{if(!sg.heard&&typeof hearWords==="function"){try{sg.heard=await hearWords(sg,t=>{info.textContent=t;});}catch(e){}}
    await realign(sg,sg.lrc);save();render();document.getElementById("actMsg").textContent="Done. The dots were found again with the newest method.";}
  catch(e){info.textContent="⚠ "+e.message;}
}
(function(){const ra0=renderActions;renderActions=function(){ra0.apply(this,arguments);
  const box=document.getElementById("actions");if(!box||!song||!song.lrc||document.getElementById("refindBtn"))return;
  const b=document.createElement("button");b.className="btn";b.id="refindBtn";b.textContent="↻ Find the notes again";b.onclick=refindNotes;
  const msg=document.getElementById("actMsg");if(msg&&msg.parentElement===box)box.insertBefore(b,msg);else box.appendChild(b);};
  try{renderActions();}catch(e){}})();

/* ---------- live mic pitch v2: adapts to how loud the room and the mic are ---------- */
const micLv=[];
livePitch=function(){
  const {an,buf,sr}=mic;an.getFloatTimeDomainData(buf);
  const f=Math.max(1,Math.round(sr/11025)),n=Math.floor(buf.length/f),x=new Float32Array(n),dsr=sr/f;
  let e=0;for(let i=0;i<n;i++){let s=0;for(let k=0;k<f;k++)s+=buf[i*f+k];x[i]=s/f;e+=x[i]*x[i];}
  const rms=Math.sqrt(e/n);micLv.push(rms);if(micLv.length>240)micLv.shift();
  const sorted=micLv.slice().sort((a,b)=>a-b),floor=sorted[Math.floor(sorted.length*0.15)]||0;
  if(rms<Math.max(0.0035,floor*2.2))return null; // quieter than the room: nobody is singing
  const tauMin=Math.floor(dsr/1000),tauMax=Math.ceil(dsr/65),Wn=n-tauMax-2,d=new Float32Array(tauMax+2);
  for(let tau=1;tau<=tauMax+1;tau++){let s=0;for(let j=0;j<Wn;j++){const v=x[j]-x[j+tau];s+=v*v;}d[tau]=s;}
  let run=0;for(let tau=1;tau<=tauMax+1;tau++){run+=d[tau];d[tau]=run?d[tau]*tau/run:1;}
  for(let tau=tauMin;tau<=tauMax;tau++){if(d[tau]<0.2){while(tau+1<=tauMax&&d[tau+1]<d[tau])tau++;
    const a=d[tau-1],b=d[tau],c=d[tau+1],den=a-2*b+c,sh=den?0.5*(a-c)/den:0;return 69+12*Math.log2(dsr/(tau+sh)/440);}}
  return null;
};

/* ---------- use the heard word times when lining words up with notes ---------- */
function wordAnchors(sg,heard,d){d=d==null?(sg.lrcOffset||0):d;return sg.lrc.map((L,i)=>{const want=L.text.trim().split(/\s+/).filter(Boolean).map(w=>w.toLowerCase().replace(/[^a-z']/g,""));
  const t0=L.t+d-1.5,t1=(i+1<sg.lrc.length?sg.lrc[i+1].t+d:L.t+d+15)+1.0;const pool=heard.filter(h=>h[1]>=t0&&h[1]<=t1);let p=0;
  return want.map(w=>{if(!w)return null;for(let k=p;k<Math.min(pool.length,p+4);k++)if(sameWord(pool[k][0],w)){p=k+1;return pool[k][1];}return null;});});}
const realign0=realign;
realign=async function(sg,lrc){alignAnchors=null;try{if(sg.heard&&sg.heard.length&&sg.lrc===lrc)alignAnchors=wordAnchors(sg,sg.heard);}catch(e){}
  try{const r=await realign0(sg,lrc);if(alignAnchors)sg.anch=1;return r;}finally{alignAnchors=null;}};
