/* Pitch Map: practice notes. General notes live in this browser (and the save folder); a song's notes live inside the song. No note text is part of the app's code. */
const NKEY="pitchmap.notes",NFILE="pitch-map-notes.json";
function gNotes(){try{const a=JSON.parse(localStorage.getItem(NKEY)||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}}
function gNotesSet(a){try{localStorage.setItem(NKEY,JSON.stringify(a));}catch(e){}if(typeof scheduleFolderSave==="function")scheduleFolderSave();}
function sNotes(sg){if(!Array.isArray(sg.tips))sg.tips=[];return sg.tips;}
(function(){
  // the save folder also gets the general notes, and gives them back to a browser that has none
  const fs0=folderSave;folderSave=async function(){await fs0.apply(this,arguments);try{if(dirOK){const j=JSON.stringify(gNotes(),null,1);await writeFile(dir,NFILE,j);const t=new Date(),st=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");const bk=await dir.getDirectoryHandle("daily-backups",{create:true});await writeFile(bk,"pitch-map-notes-"+st+".json",j);}}catch(e){}};
  const lf0=loadFromFolder;loadFromFolder=async function(){try{if(!gNotes().length){const fh=await dir.getFileHandle(NFILE);const d=JSON.parse(await (await fh.getFile()).text());if(Array.isArray(d)&&d.length)localStorage.setItem(NKEY,JSON.stringify(d));}}catch(e){}const mine=new Map(songs.map(s=>[s.id,(s.tips||[]).slice()]));const r=await lf0.apply(this,arguments);let ch=false;songs.forEach(s=>{const m=mine.get(s.id)||[],t=sNotes(s);m.forEach(n=>{if(!t.includes(n)){t.push(n);ch=true;}});});if(ch)save();drawAll();return r;};
  const css=document.createElement("style");css.textContent=".nbox{margin:6px 0 12px;border:1px solid #e2e8f0;border-radius:10px;background:#fffdf5;padding:6px 10px;font-size:14px}.nbox summary{cursor:pointer;font-weight:600;color:#334155}.nrow{display:flex;gap:6px;align-items:flex-start;padding:5px 0;border-top:1px solid #f1f5f9}.nrow .nt{flex:1;white-space:pre-wrap;outline:none;border-radius:4px;padding:1px 3px}.nrow .nt:focus{background:#fff;box-shadow:0 0 0 2px #bfdbfe}.nrow select{font-size:12px;max-width:130px;border:1px solid #cbd5e1;border-radius:6px;color:#475569;background:#fff}.nrow .nx{cursor:pointer;color:#94a3b8;padding:0 4px}.nadd{display:flex;gap:6px;margin-top:6px}.nadd textarea{flex:1;font:inherit;border:1px solid #cbd5e1;border-radius:6px;padding:4px 6px;min-height:30px;resize:vertical}#gnPanel{position:fixed;inset:0;z-index:9990;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center}#gnPanel>div{background:#fff;border-radius:14px;padding:16px 20px;width:min(720px,92vw);max-height:86vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.3)}";document.head.appendChild(css);
  // where: "g" = general notes, otherwise a song id
  const listOf=w=>w==="g"?gNotes():sNotes(songs.find(s=>s.id===w)||song);
  const put=(w,a)=>{if(w==="g")gNotesSet(a);else{const sg=songs.find(s=>s.id===w);if(sg){sg.tips=a;save();}}};
  function rows(host,w){host.innerHTML="";const a=listOf(w);
    if(!a.length){const e=document.createElement("div");e.style.cssText="color:#64748b;padding:4px 0";e.textContent="No notes yet.";host.appendChild(e);}
    a.forEach((t,i)=>{const r=document.createElement("div");r.className="nrow";const tx=document.createElement("div");tx.className="nt";tx.contentEditable="plaintext-only";tx.textContent=t;tx.title="Click to edit";
      tx.onblur=()=>{const v=tx.textContent.trim();const b=listOf(w).slice();if(!v){tx.textContent=b[i];return;}if(v!==b[i]){b[i]=v;put(w,b);}};
      const mv=document.createElement("select");mv.title="Move this note";let o='<option value="">Move to…</option>';if(w!=="g")o+='<option value="g">General notes</option>';songs.forEach(s=>{if(s.id!==w)o+='<option value="'+s.id+'"></option>';});mv.innerHTML=o;[...mv.options].forEach(op=>{const s=songs.find(q=>q.id===op.value);if(s)op.textContent=s.title||"Song";});
      mv.onchange=()=>{const to=mv.value;if(!to)return;const b=listOf(w).slice(),n=b.splice(i,1)[0];put(w,b);put(to,listOf(to).concat([n]));drawAll();};
      const x=document.createElement("span");x.className="nx";x.textContent="✕";x.title="Delete this note";x.onclick=()=>{if(!confirm("Delete this note?"))return;const b=listOf(w).slice();b.splice(i,1);put(w,b);drawAll();};
      r.append(tx,mv,x);host.appendChild(r);});
    const ad=document.createElement("div");ad.className="nadd";const ta=document.createElement("textarea");ta.placeholder=w==="g"?"Add a general note…":"Add a note for this song…";const bt=document.createElement("button");bt.className="btn";bt.textContent="Add";
    bt.onclick=()=>{const v=ta.value.trim();if(!v)return;put(w,listOf(w).concat([v]));drawAll();};ad.append(ta,bt);host.appendChild(ad);}
  function drawSong(){let box=document.getElementById("songNotes");const lines=document.getElementById("lines");if(!lines||typeof song==="undefined"||!song)return;
    if(!box){box=document.createElement("details");box.id="songNotes";box.className="nbox";box.innerHTML="<summary></summary><div></div>";lines.parentNode.insertBefore(box,lines);box.open=localStorage.getItem("pitchmap.notesOpen")!=="0";box.ontoggle=()=>{try{localStorage.setItem("pitchmap.notesOpen",box.open?"1":"0");}catch(e){}};}
    box.firstChild.textContent="📝 Notes for this song ("+sNotes(song).length+")";rows(box.lastChild,song.id);}
  function drawSide(){const e=document.getElementById("gnOpen");if(e)e.textContent="📝 General notes ("+gNotes().length+")";}
  function drawPanel(){const p=document.getElementById("gnPanel");if(p)rows(p.querySelector("#gnRows"),"g");}
  function drawAll(){drawSide();drawPanel();drawSong();}
  window.drawNotes=drawAll;
  function openPanel(){if(document.getElementById("gnPanel"))return;const p=document.createElement("div");p.id="gnPanel";p.innerHTML='<div><div style="display:flex;align-items:center"><b style="font-size:18px;flex:1">📝 General notes</b><button class="btn" id="gnX">Close</button></div><div style="color:#64748b;font-size:12px;margin:2px 0 6px">Click a note to edit it. Use “Move to…” to put a note inside a song.</div><div id="gnRows"></div></div>';
    document.body.appendChild(p);p.onclick=e=>{if(e.target===p)p.remove();};p.querySelector("#gnX").onclick=()=>p.remove();drawPanel();}
  const aside=document.querySelector("aside"),anchor=[...aside.querySelectorAll("h3")].find(h=>h.textContent==="Save folder");
  const h=document.createElement("h3");h.textContent="Notes";const it=document.createElement("div");it.className="song";it.id="gnOpen";it.onclick=openPanel;
  if(anchor)aside.insertBefore(h,anchor),aside.insertBefore(it,anchor);else aside.append(h,it);
  // the backup file carries the general notes too
  const ex=document.getElementById("exportBtn");if(ex){const e0=ex.onclick;ex.onclick=function(){e0&&e0.apply(this,arguments);if(gNotes().length){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(gNotes(),null,1)],{type:"application/json"}));a.download="pitch-map-notes-"+new Date().toISOString().slice(0,10)+".json";a.click();}};}
  const r0=render;render=function(){const r=r0.apply(this,arguments);try{drawSide();drawSong();}catch(e){}return r;};
  drawAll();
})();
