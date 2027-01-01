/* Pitch Map: practice notes. General notes live in this browser (and the save folder); a song's notes live inside the song. No note text is part of the app's code. */
const NKEY="pitchmap.notes",NFILE="pitch-map-notes.json";
function gNotes(){try{const a=JSON.parse(localStorage.getItem(NKEY)||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}}
function gNotesSet(a){try{localStorage.setItem(NKEY,JSON.stringify(a));}catch(e){}if(typeof scheduleFolderSave==="function")scheduleFolderSave();}
function sNotes(sg){if(!Array.isArray(sg.tips))sg.tips=[];return sg.tips;}
(function(){
  // the save folder also gets the general notes, and gives them back to a browser that has none
  const fs0=folderSave;folderSave=async function(){await fs0.apply(this,arguments);try{if(dirOK){const j=JSON.stringify(gNotes(),null,1);await writeFile(dir,NFILE,j);const t=new Date(),st=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");const bk=await dir.getDirectoryHandle("daily-backups",{create:true});await writeFile(bk,"pitch-map-notes-"+st+".json",j);}}catch(e){}};
  const lf0=loadFromFolder;loadFromFolder=async function(){try{if(!gNotes().length){const fh=await dir.getFileHandle(NFILE);const d=JSON.parse(await (await fh.getFile()).text());if(Array.isArray(d)&&d.length)localStorage.setItem(NKEY,JSON.stringify(d));}}catch(e){}const mine=new Map(songs.map(s=>[s.id,(s.tips||[]).slice()]));const r=await lf0.apply(this,arguments);let ch=false;songs.forEach(s=>{const m=mine.get(s.id)||[],t=sNotes(s);m.forEach(n=>{if(!t.includes(n)){t.push(n);ch=true;}});});if(ch)save();drawAll();return r;};
  const css=document.createElement("style");css.textContent=".nbox{margin:6px 0 12px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:8px 14px;font-size:14px}.nbox>summary{cursor:pointer;font-weight:600;color:#334155;padding:2px 0}.nsec{margin:0 0 6px}.nhd{display:flex;align-items:center;gap:8px;cursor:pointer;padding:14px 4px 6px;border-bottom:1px solid #e2e8f0;user-select:none}.nsec:first-child .nhd{padding-top:6px}.nchev{color:#2f6bff;font-size:13px;width:14px;transition:transform .15s}.nsec.shut .nchev{transform:rotate(-90deg)}.nname{font-weight:700;font-size:18px;color:#2f6bff;letter-spacing:-.01em}.ncount{color:#94a3b8;font-size:13px;flex:1}.nsec.shut .nbody{display:none}.nrow{display:flex;gap:10px;align-items:flex-start;padding:7px 4px 7px 6px;border-bottom:1px solid #f1f5f9;border-radius:6px}.nrow:hover{background:#f8fafc}.ndot{flex:none;width:9px;height:9px;border-radius:50%;border:1.5px solid #cbd5e1;margin-top:6px}.ndot.plus{border:0;color:#94a3b8;margin-top:-1px;font-size:16px;line-height:20px;width:9px;text-align:center}.nrow .nt{flex:1;white-space:pre-wrap;outline:none;line-height:1.45;color:#1e293b;border-radius:4px;padding:0 3px;cursor:text}.nrow .nt:focus{background:#fff;box-shadow:0 0 0 2px #bfdbfe}.nc{display:flex;gap:2px;align-items:center;visibility:hidden;flex:none}.nrow:hover .nc,.nhd:hover .nc,.nrow:focus-within .nc{visibility:visible}.nc select{font-size:12px;width:74px;border:1px solid #cbd5e1;border-radius:6px;color:#475569;background:#fff;padding:1px 2px}.nic{cursor:pointer;color:#94a3b8;padding:0 5px;font-size:13px;border-radius:4px}.nic:hover{color:#0f172a;background:#e2e8f0}.nnew{border-bottom:0}.nnew:hover{background:none}.nnew input,.nnewh input{flex:1;border:0;outline:0;font:inherit;background:transparent;color:#1e293b;padding:0 3px}.nnew input::placeholder{color:#cbd5e1}.nnewh{padding:12px 4px 4px}.nnewh input{width:100%;font-weight:600;color:#2f6bff}.nnewh input::placeholder{color:#93b4ff}#gnPanel{position:fixed;inset:0;z-index:9990;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center}#gnPanel>div{background:#fff;border-radius:16px;padding:0 26px 18px;width:min(860px,94vw);height:90vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.3)}#gnTop{position:sticky;top:0;background:#fff;display:flex;align-items:center;padding:18px 0 10px;z-index:1}";document.head.appendChild(css);
  // where: "g" = general notes, otherwise a song id
  const listOf=w=>w==="g"?gNotes():sNotes(songs.find(s=>s.id===w)||song);
  const put=(w,a)=>{if(w==="g")gNotesSet(a);else{const sg=songs.find(s=>s.id===w);if(sg){sg.tips=a;save();}}};
  const isHd=q=>/^# /.test(q);
  const foldKey=(w,h)=>"pitchmap.fold."+(w==="g"?"g":"s")+"."+h;
  function rows(host,w){host.innerHTML="";const a=listOf(w);
    // sections: notes before the first heading form an untitled one
    const secs=[];let cur={h:-1,items:[]};a.forEach((q,i)=>{if(isHd(q)){if(cur.h>=0||cur.items.length)secs.push(cur);cur={h:i,items:[]};}else cur.items.push(i);});if(cur.h>=0||cur.items.length)secs.push(cur);
    const heads=secs.filter(s=>s.h>=0);
    const swap=(i,j)=>{const b=listOf(w).slice();if(j<0||j>=b.length)return;[b[i],b[j]]=[b[j],b[i]];put(w,b);drawAll();};
    const ic=(ch,tt,fn)=>{const s=document.createElement("span");s.className="nic";s.textContent=ch;s.title=tt;s.onclick=e=>{e.stopPropagation();fn();};return s;};
    const addTo=(sec,v)=>{const b=listOf(w).slice();let k=b.length;if(sec&&sec.h>=0){k=sec.h+1;while(k<b.length&&!isHd(b[k]))k++;}else if(sec){k=sec.items.length?sec.items[sec.items.length-1]+1:0;}b.splice(k,0,v);put(w,b);drawAll();};
    const noteRow=(i)=>{const t=a[i],r=document.createElement("div");r.className="nrow";const dot=document.createElement("span");dot.className="ndot";
      const tx=document.createElement("div");tx.className="nt";tx.contentEditable="plaintext-only";tx.textContent=t;
      tx.onblur=()=>{const v=tx.textContent.trim(),b=listOf(w).slice();if(!v){tx.textContent=b[i];return;}if(v!==b[i]){b[i]=v;put(w,b);}};
      const c=document.createElement("span");c.className="nc";
      const mv=document.createElement("select");mv.title="Move this note";mv.innerHTML='<option value="">Move…</option>';
      heads.forEach(s=>{if(!s.items.includes(i)){const o=document.createElement("option");o.value="h"+s.h;o.textContent="Under: "+a[s.h].slice(2);mv.appendChild(o);}});
      if(w!=="g"){const o=document.createElement("option");o.value="g";o.textContent="To General notes";mv.appendChild(o);}
      songs.forEach(s=>{if(s.id!==w){const o=document.createElement("option");o.value=s.id;o.textContent="To song: "+(s.title||"Song");mv.appendChild(o);}});
      mv.onchange=()=>{const to=mv.value;if(!to)return;const b=listOf(w).slice();
        if(/^h\d+$/.test(to)){const head=b[+to.slice(1)],n=b.splice(i,1)[0];let k=b.indexOf(head)+1;while(k<b.length&&!isHd(b[k]))k++;b.splice(k,0,n);put(w,b);drawAll();return;}
        const n=b.splice(i,1)[0];put(w,b);put(to,listOf(to).concat([n]));drawAll();};
      c.append(mv,ic("↑","Move up",()=>swap(i,i-1)),ic("↓","Move down",()=>swap(i,i+1)),ic("✕","Delete this note",()=>{if(!confirm("Delete this note?"))return;const b=listOf(w).slice();b.splice(i,1);put(w,b);drawAll();}));
      r.append(dot,tx,c);return r;};
    const addRow=(sec,ph)=>{const r=document.createElement("div");r.className="nrow nnew";const dot=document.createElement("span");dot.className="ndot plus";dot.textContent="+";const inp=document.createElement("input");inp.placeholder=ph;
      inp.onkeydown=e=>{if(e.key==="Enter"&&inp.value.trim()){const v=inp.value.trim();addTo(sec,v);}};r.append(dot,inp);return r;};
    if(!secs.length){host.appendChild(addRow(null,"New note…"));}
    secs.forEach(sec=>{const box=document.createElement("div");box.className="nsec";let body=document.createElement("div");body.className="nbody";
      if(sec.h>=0){const name=a[sec.h].slice(2),hd=document.createElement("div");hd.className="nhd";let shut=false;try{shut=localStorage.getItem(foldKey(w,name))==="1";}catch(e){}
        const ch=document.createElement("span");ch.className="nchev";ch.textContent="▾";const tt=document.createElement("span");tt.className="nname";tt.textContent=name;const ct=document.createElement("span");ct.className="ncount";ct.textContent=sec.items.length;
        const c=document.createElement("span");c.className="nc";
        const moveSec=d=>{const k=secs.indexOf(sec),o=secs[k+d];if(!o)return;const b=listOf(w).slice();const span=s=>{const st=s.h>=0?s.h:s.items[0],en=s.items.length?s.items[s.items.length-1]:s.h;return [st,en];};const [s1,e1]=span(d<0?o:sec),[s2,e2]=span(d<0?sec:o);const out=b.slice(0,s1).concat(b.slice(s2,e2+1),b.slice(s1,e1+1),b.slice(e2+1));put(w,out);drawAll();};
        c.append(ic("✎","Rename this heading",()=>{const v=prompt("Heading name",name);if(v&&v.trim()&&v.trim()!==name){const b=listOf(w).slice();b[sec.h]="# "+v.trim();put(w,b);drawAll();}}),ic("↑","Move this section up",()=>moveSec(-1)),ic("↓","Move this section down",()=>moveSec(1)),ic("✕","Remove this heading (its notes stay)",()=>{if(!confirm("Remove the heading “"+name+"”? Its notes stay."))return;const b=listOf(w).slice();b.splice(sec.h,1);put(w,b);drawAll();}));
        hd.append(ch,tt,ct,c);const setShut=()=>{box.classList.toggle("shut",shut);};setShut();hd.onclick=()=>{shut=!shut;try{localStorage.setItem(foldKey(w,name),shut?"1":"0");}catch(e){}setShut();};box.appendChild(hd);}
      sec.items.forEach(i=>body.appendChild(noteRow(i)));body.appendChild(addRow(sec,"New note…"));box.appendChild(body);host.appendChild(box);});
    const nh=document.createElement("div");nh.className="nnewh";const hi=document.createElement("input");hi.placeholder="+ New heading…";hi.onkeydown=e=>{if(e.key==="Enter"&&hi.value.trim()){put(w,listOf(w).concat(["# "+hi.value.trim()]));drawAll();}};nh.appendChild(hi);host.appendChild(nh);}
  function drawSong(){let box=document.getElementById("songNotes");const lines=document.getElementById("lines");if(!lines||typeof song==="undefined"||!song)return;
    if(!box){box=document.createElement("details");box.id="songNotes";box.className="nbox";box.innerHTML="<summary></summary><div></div>";lines.parentNode.insertBefore(box,lines);box.open=localStorage.getItem("pitchmap.notesOpen")!=="0";box.ontoggle=()=>{try{localStorage.setItem("pitchmap.notesOpen",box.open?"1":"0");}catch(e){}};}
    box.firstChild.textContent="📝 Notes for this song ("+sNotes(song).filter(q=>!/^# /.test(q)).length+")";rows(box.lastChild,song.id);}
  function drawSide(){const e=document.getElementById("gnOpen");if(e)e.textContent="📝 General notes ("+gNotes().filter(q=>!/^# /.test(q)).length+")";}
  function drawPanel(){const p=document.getElementById("gnPanel");if(p)rows(p.querySelector("#gnRows"),"g");}
  function drawAll(){drawSide();drawPanel();drawSong();}
  window.drawNotes=drawAll;
  function openPanel(){if(document.getElementById("gnPanel"))return;const p=document.createElement("div");p.id="gnPanel";p.innerHTML='<div><div id="gnTop"><b style="font-size:24px;flex:1">Notes</b><span style="color:#94a3b8;font-size:12px;margin-right:12px">Click a note to edit · hover for more</span><button class="btn" id="gnX">Done</button></div><div id="gnRows"></div></div>';
    document.body.appendChild(p);p.onclick=e=>{if(e.target===p)p.remove();};p.querySelector("#gnX").onclick=()=>p.remove();drawPanel();}
  const aside=document.querySelector("aside"),anchor=[...aside.querySelectorAll("h3")].find(h=>h.textContent==="Save folder");
  const h=document.createElement("h3");h.textContent="Notes";const it=document.createElement("div");it.className="song";it.id="gnOpen";it.onclick=openPanel;
  if(anchor)aside.insertBefore(h,anchor),aside.insertBefore(it,anchor);else aside.append(h,it);
  // the backup file carries the general notes too
  const ex=document.getElementById("exportBtn");if(ex){const e0=ex.onclick;ex.onclick=function(){e0&&e0.apply(this,arguments);if(gNotes().length){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(gNotes(),null,1)],{type:"application/json"}));a.download="pitch-map-notes-"+new Date().toISOString().slice(0,10)+".json";a.click();}};}
  const r0=render;render=function(){const r=r0.apply(this,arguments);try{drawSide();drawSong();}catch(e){}return r;};
  drawAll();
})();
