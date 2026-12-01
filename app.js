import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY, STORAGE_BUCKET, GATE_FUNCTION } from "./config.js";
const $=id=>document.getElementById(id);
const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL)&&SUPABASE_ANON_KEY&&!SUPABASE_ANON_KEY.includes("YOUR_");
let sb,tracks=[],selected=null,audio=null,ctx=null,volume=.8,run=0,timer=null,raf=null,phase="idle",toastTimer,sessionToken=localStorage.getItem("lbp_session")||"";
const chosen=()=>tracks.find(t=>t.id===selected);
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2800)}
function setStatus(s,c=""){$("playState").textContent=s;$("playState").className="pill "+c}
function fmt(x){if(!Number.isFinite(x))return"--:--";x=Math.max(0,Math.floor(x));return String(Math.floor(x/60)).padStart(2,"0")+":"+String(x%60).padStart(2,"0")}
function panel(id){["setupPanel","pinPanel","appPanel"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
async function api(action,payload={}){const r=await fetch(`${SUPABASE_URL}/functions/v1/${GATE_FUNCTION}`,{method:"POST",headers:{"Content-Type":"application/json",apikey:SUPABASE_ANON_KEY,...(sessionToken?{Authorization:`Bearer ${sessionToken}`}:{})},body:JSON.stringify({action,...payload})});const data=await r.json().catch(()=>({error:"Unexpected server response"}));if(!r.ok){if(r.status===401&&action!=="login")lock();throw new Error(data.error||`Request failed (${r.status})`)}return data}
function lock(){stop();sessionToken="";localStorage.removeItem("lbp_session");tracks=[];selected=null;panel("pinPanel");$("cloudState").textContent="LOCKED";$("pinInput").value=""}
function display(){let t=chosen();$("nowTitle").textContent=t?.title||"No track selected";$("nowBpm").textContent=t?"BPM "+t.bpm:"BPM —";$("nowDuration").textContent=t?fmt(t.duration_seconds):"--:--"}
async function load(){
 try{const {tracks:data}=await api("tracks.list");tracks=data||[];if(!tracks.some(t=>t.id===selected))selected=tracks[0]?.id||null;render()}catch(e){if(/session expired/i.test(e.message))lock();else toast("Library error: "+e.message)}
}
function render(){
 $("trackCount").textContent=tracks.length+" track"+(tracks.length===1?"":"s")+" in shared library";$("empty").classList.toggle("hidden",tracks.length>0);$("tracks").innerHTML="";
 tracks.forEach((t,i)=>{
  let li=document.createElement("li");li.className="track"+(t.id===selected?" selected":"");
  let n=document.createElement("span");n.className="num";n.textContent=String(i+1).padStart(2,"0");
  let pick=document.createElement("button");pick.className="pick";let b=document.createElement("b");b.textContent=t.title;let sm=document.createElement("small");sm.textContent=fmt(t.duration_seconds);pick.append(b,sm);pick.onclick=()=>{if(phase!=="idle")stop();selected=t.id;render()};
  let bpm=document.createElement("input");bpm.className="bpm";bpm.type="number";bpm.min=30;bpm.max=300;bpm.value=t.bpm;bpm.title="BPM";bpm.onchange=async()=>{let v=Math.max(30,Math.min(300,Math.round(Number(bpm.value)||120)));bpm.value=v;try{await api("track.update",{id:t.id,bpm:v});t.bpm=v;if(t.id===selected)display()}catch(e){toast(e.message)}};
  let up=document.createElement("button");up.className="mini";up.textContent="↑";up.disabled=i===0;up.onclick=()=>reorder(i,-1);
  let dn=document.createElement("button");dn.className="mini";dn.textContent="↓";dn.disabled=i===tracks.length-1;dn.onclick=()=>reorder(i,1);
  let del=document.createElement("button");del.className="mini danger";del.textContent="×";del.onclick=()=>deleteTrack(t);
  li.append(n,pick,bpm,up,dn,del);$("tracks").append(li);
 });display();
}
async function reorder(i,d){let j=i+d;if(j<0||j>=tracks.length)return;let a=[...tracks];[a[i],a[j]]=[a[j],a[i]];try{for(let k=0;k<a.length;k++)await api("track.update",{id:a[k].id,sort_order:k});tracks=a.map((t,k)=>({...t,sort_order:k}));render()}catch(e){toast(e.message)}}
async function deleteTrack(t,ask=true){if(ask&&!confirm('Delete "'+t.title+'" for everyone?'))return;if(audio&&selected===t.id)stop();try{await api("track.delete",{id:t.id});if(selected===t.id)selected=null;await load();toast("Deleted for everyone")}catch(e){toast(e.message)}}
function duration(file){return new Promise(resolve=>{let u=URL.createObjectURL(file),a=new Audio();a.onloadedmetadata=()=>{let d=a.duration;URL.revokeObjectURL(u);resolve(Number.isFinite(d)?d:0)};a.onerror=()=>{URL.revokeObjectURL(u);resolve(0)};a.src=u})}
async function upload(files){let fs=[...files].filter(f=>f.type.startsWith("audio/")||/\.mp3$/i.test(f.name));for(let i=0;i<fs.length;i++){let f=fs[i];if(f.size>100*1024*1024){toast(f.name+" exceeds 100 MB");continue}$("uploadStatus").textContent=`Uploading ${i+1}/${fs.length}: ${f.name}`;let path="";try{const prepared=await api("upload.prepare",{filename:f.name});path=prepared.path;const {error}=await sb.storage.from(STORAGE_BUCKET).uploadToSignedUrl(path,prepared.token,f,{contentType:f.type||"audio/mpeg"});if(error)throw error;const dur=await duration(f);await api("track.create",{title:f.name.replace(/\.[^.]+$/,""),path,bpm:120,duration:dur,sort_order:tracks.length})}catch(e){toast("Upload failed: "+e.message)}}$("uploadStatus").textContent="";await load();toast("Upload complete") }
function clearTimers(){if(timer)clearTimeout(timer);if(raf)cancelAnimationFrame(raf);timer=raf=null}
function stop(){run++;clearTimers();if(audio){audio.pause();audio.onended=null;audio=null}phase="idle";setStatus("STANDBY");$("countLabel").textContent="STOPPED";$("countNumber").textContent="—";$("countDetail").textContent="Playback stopped";$("progressFill").style.width="0%";$("elapsed").textContent="00:00"}
async function click(accent){if(!$("clickOn").checked)return;if(!ctx)ctx=new(window.AudioContext||window.webkitAudioContext)();if(ctx.state==="suspended")await ctx.resume();let o=ctx.createOscillator(),g=ctx.createGain(),n=ctx.currentTime;o.frequency.value=accent?1320:880;g.gain.setValueAtTime(.0001,n);g.gain.exponentialRampToValueAtTime(accent?.22:.14,n+.005);g.gain.exponentialRampToValueAtTime(.0001,n+.085);o.connect(g);g.connect(ctx.destination);o.start(n);o.stop(n+.09)}
function beatDots(beat,meter){$("dots").innerHTML="";for(let i=0;i<meter;i++){let e=document.createElement("i");if(i===beat)e.className="active";$("dots").append(e)}}
async function play(){
 let t=chosen();if(!t)return toast("Select a track first");stop();let id=run,bars=Number($("bars").value),meter=Number($("meter").value),bpm=Math.max(30,Math.min(300,t.bpm||120));
 let signed;try{signed=await api("audio.url",{id:t.id})}catch(e){toast(e.message);return}if(id!==run)return;
 audio=new Audio(signed.url);audio.volume=volume;audio.onended=()=>{if(id===run){clearTimers();phase="idle";audio=null;setStatus("FINISHED");$("countLabel").textContent="TRACK FINISHED";$("countNumber").textContent="✓";$("countDetail").textContent=t.title+" completed";$("progressFill").style.width="100%"}};
 audio.onerror=()=>{if(id===run){toast("Audio playback error");stop()}};
 async function launch(){if(id!==run)return;phase="playing";setStatus("PLAYING","live");$("countLabel").textContent="BACKING TRACK";$("countNumber").textContent="▶";$("countDetail").textContent=t.title;try{await audio.play();let tick=()=>{if(id!==run||phase!=="playing"||!audio)return;let d=audio.duration;if(Number.isFinite(d)&&d>0){$("progressFill").style.width=(audio.currentTime/d*100)+"%";$("elapsed").textContent=fmt(audio.currentTime);$("remaining").textContent="-"+fmt(d-audio.currentTime)}raf=requestAnimationFrame(tick)};tick()}catch(e){toast("Playback blocked; press Play again");stop()}}
 if(!bars){launch();return}phase="counting";setStatus("COUNT-IN","counting");$("countLabel").textContent="COUNT-IN";let total=bars*meter,ms=60000/bpm/(meter===6?2:1),start=performance.now(),prev=-1;
 async function tick(){if(id!==run||phase!=="counting")return;let elapsed=performance.now()-start,beat=Math.floor(elapsed/ms);if(beat!==prev&&beat<total){prev=beat;let b=beat%meter;$("countNumber").textContent=String(total-beat);$("countDetail").textContent=`BAR ${Math.floor(beat/meter)+1} OF ${bars} · BEAT ${b+1}`;beatDots(b,meter);await click(b===0)}if(elapsed>=total*ms){launch();return}timer=setTimeout(tick,Math.max(2,Math.min(12,ms-elapsed%ms)))}tick();
}
async function init(){
 if(!configured){$("cloudState").textContent="SETUP REQUIRED";panel("setupPanel");return}
 sb=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});$("cloudState").textContent="PIN PROTECTED";
 $("pinForm").onsubmit=async e=>{e.preventDefault();const entered=$("pinInput").value.trim();if(!/^\d{6}$/.test(entered)){$("pinError").textContent="Enter all six digits.";return}$("pinButton").disabled=true;$("pinError").textContent="Checking PIN…";try{const result=await api("login",{pin:entered});sessionToken=result.token;localStorage.setItem("lbp_session",sessionToken);$("pinError").textContent="";$("pinInput").value="";await openPlayer()}catch(err){$("pinError").textContent=err.message}finally{$("pinButton").disabled=false}};
 $("playBtn").onclick=play;$("stopBtn").onclick=stop;$("refreshBtn").onclick=load;$("lockBtn").onclick=lock;
 $("uploadFiles").onchange=e=>{upload(e.target.files);e.target.value=""};
 $("volume").oninput=e=>{volume=Number(e.target.value)/100;$("volText").textContent=e.target.value+"%";if(audio)audio.volume=volume};
 $("meter").onchange=()=>$("nowMeter").textContent=$("meter").value+"/4";
 $("clearSet").onclick=async()=>{if(confirm("Delete every track for everyone?")){try{await api("tracks.clear");selected=null;await load();toast("Library cleared")}catch(e){toast(e.message)}}};
 if(sessionToken){try{await openPlayer();return}catch{lock()}}
 panel("pinPanel");
 if("serviceWorker"in navigator)navigator.serviceWorker.register("./service-worker.js").catch(()=>{});
}
async function openPlayer(){panel("appPanel");$("cloudState").textContent="UNLOCKED";await load();if("serviceWorker"in navigator)navigator.serviceWorker.register("./service-worker.js").catch(()=>{})}
init();
