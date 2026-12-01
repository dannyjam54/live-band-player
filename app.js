/* Live Band Player - local-first backing track player */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const DB_NAME = "live-band-player-db", STORE = "tracks";
  let db, tracks = [], selectedId = null, currentAudio = null, audioContext = null;
  let masterVolume = .8, timer = null, animation = null, runId = 0, toastTimer = null;
  let phase = "idle", countStart = 0, countTotal = 0, beatDuration = 500, lastBeat = -1;
  let deferredInstall = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, {keyPath:"id"});
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function transaction(mode, action) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), store = tx.objectStore(STORE);
      const req = action(store);
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  const saveTrack = t => transaction("readwrite", s => s.put(t));
  const deleteTrack = id => transaction("readwrite", s => s.delete(id));
  const getAll = () => transaction("readonly", s => s.getAll());

  function toast(message) {
    const el=$("toast"); el.textContent=message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),2600);
  }
  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "--:--";
    const n=Math.max(0,Math.floor(seconds)); return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
  }
  function selectedTrack(){return tracks.find(t=>t.id===selectedId)||null}
  function setStatus(text, mode="") {
    $("playState").textContent=text;
    $("playState").className="state-pill"+(mode?" "+mode:"");
    $("connectionState").innerHTML="<i></i> "+(mode==="live"?"PLAYING":mode==="counting"?"COUNT-IN": "READY");
  }
  function updateSelectedDisplay(){
    const t=selectedTrack();
    $("nowTitle").textContent=t?t.name:"No track selected";
    $("nowBpm").textContent=t?"BPM "+t.bpm:"BPM —";
    $("nowMeter").textContent=$("meterSelect").value+"/4";
    $("nowDuration").textContent=t?formatTime(t.duration):"--:--";
  }
  function render(){
    $("trackCount").textContent=tracks.length+" track"+(tracks.length===1?"":"s")+" loaded";
    $("emptyState").classList.toggle("hidden",tracks.length>0);
    $("trackList").innerHTML="";
    tracks.forEach((t,index)=>{
      const li=document.createElement("li"); li.className="track-row"+(t.id===selectedId?" selected":"");
      const num=document.createElement("span");num.className="track-number";num.textContent=String(index+1).padStart(2,"0");
      const choose=document.createElement("button");choose.className="track-select";
      const name=document.createElement("span");name.className="track-name";name.textContent=t.name;
      const duration=document.createElement("span");duration.className="track-duration";duration.textContent=formatTime(t.duration);
      choose.append(name,duration);choose.addEventListener("click",()=>selectTrack(t.id));
      const bpm=document.createElement("input");bpm.className="bpm-input";bpm.type="number";bpm.min="30";bpm.max="300";bpm.step="1";bpm.value=t.bpm;bpm.title="Song tempo in BPM";bpm.setAttribute("aria-label","BPM for "+t.name);
      bpm.addEventListener("change",async()=>{t.bpm=Math.max(30,Math.min(300,Math.round(Number(bpm.value)||120)));bpm.value=t.bpm;await saveTrack(t);if(t.id===selectedId)updateSelectedDisplay()});
      const up=document.createElement("button");up.className="mini-btn";up.textContent="↑";up.title="Move up";up.disabled=index===0;up.onclick=()=>moveTrack(index,-1);
      const down=document.createElement("button");down.className="mini-btn";down.textContent="↓";down.title="Move down";down.disabled=index===tracks.length-1;down.onclick=()=>moveTrack(index,1);
      const del=document.createElement("button");del.className="mini-btn remove-btn";del.textContent="×";del.title="Remove track";del.onclick=()=>removeTrack(t.id);
      li.append(num,choose,bpm,up,down,del);$("trackList").append(li);
    });
    updateSelectedDisplay();
  }
  function selectTrack(id){
    if(phase!=="idle") stopPlayback();
    selectedId=id;render();
  }
  async function moveTrack(index,delta){
    const j=index+delta;if(j<0||j>=tracks.length)return;
    [tracks[index],tracks[j]]=[tracks[j],tracks[index]];
    for(let i=0;i<tracks.length;i++){tracks[i].order=i;await saveTrack(tracks[i]);}
    render();
  }
  async function removeTrack(id){
    if(currentAudio && selectedId===id)stopPlayback();
    const t=tracks.find(x=>x.id===id);if(!t)return;
    tracks=tracks.filter(x=>x.id!==id);await deleteTrack(id);
    if(selectedId===id)selectedId=tracks[0]?.id??null;
    render();toast("Track removed from this device");
  }
  async function addFiles(fileList){
    const files=[...fileList].filter(f=>f.type.startsWith("audio/")||/\.mp3$/i.test(f.name));
    if(!files.length){toast("Please choose MP3 or audio files");return}
    for(const file of files){
      const id=crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random();
      const meta=await readAudioMetadata(file);
      const track={id,name:file.name.replace(/\.[^.]+$/,""),file,bpm:120,duration:meta.duration||0,order:tracks.length};
      try{await saveTrack(track);tracks.push(track)}catch(e){toast("Could not save "+file.name+". Check available device storage.");}
    }
    if(!selectedId&&tracks.length)selectedId=tracks[0].id;
    tracks.sort((a,b)=>a.order-b.order);render();toast(files.length+" track"+(files.length===1?"":"s")+" added and saved");
  }
  function readAudioMetadata(file){
    return new Promise(resolve=>{
      const url=URL.createObjectURL(file),a=new Audio();
      a.preload="metadata";a.onloadedmetadata=()=>{const d=a.duration;URL.revokeObjectURL(url);resolve({duration:Number.isFinite(d)?d:0})};
      a.onerror=()=>{URL.revokeObjectURL(url);resolve({duration:0})};a.src=url;
    });
  }
  function stopTimers(){if(timer!==null)clearTimeout(timer);if(animation!==null)cancelAnimationFrame(animation);timer=null;animation=null}
  function resetDisplay(){
    $("countLabel").textContent="READY TO PLAY";$("countNumber").textContent="—";$("countDetail").textContent="Choose a track, then press Play";
    $("beatDots").innerHTML="<span></span><span></span><span></span><span></span>";
    $("progressFill").style.width="0%";$("elapsed").textContent="00:00";$("remaining").textContent="--:--";
    $("countNumber").style.color="var(--accent)";$("nowDuration").textContent=selectedTrack()?formatTime(selectedTrack().duration):"--:--";
  }
  function stopPlayback(){
    runId++;stopTimers();
    if(currentAudio){currentAudio.pause();currentAudio.currentTime=0;currentAudio.onended=null;currentAudio.onerror=null;currentAudio=null}
    phase="idle";setStatus("STANDBY");$("countDetail").textContent="Playback stopped";$("countLabel").textContent="STOPPED";$("countNumber").textContent="—";
    $("progressFill").style.width="0%";$("elapsed").textContent="00:00";$("remaining").textContent=selectedTrack()?formatTime(selectedTrack().duration):"--:--";
  }
  async function ensureAudioContext(){
    if(!audioContext)audioContext=new (window.AudioContext||window.webkitAudioContext)();
    if(audioContext.state==="suspended")await audioContext.resume();
  }
  function clickSound(accent){
    if(!$("clickToggle").checked)return;
    if(!audioContext)return;
    const osc=audioContext.createOscillator(),gain=audioContext.createGain();
    osc.type="sine";osc.frequency.value=accent?1320:880;
    const now=audioContext.currentTime;
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(accent?.22:.14,now+.004);gain.gain.exponentialRampToValueAtTime(.0001,now+.085);
    osc.connect(gain);gain.connect(audioContext.destination);osc.start(now);osc.stop(now+.09);
  }
  function setBeatDots(beat,meter){
    const dots=$("beatDots");dots.innerHTML="";
    const count=Math.min(meter,8);
    for(let i=0;i<count;i++){const d=document.createElement("span");if(i===beat)d.classList.add("active");if(i===0)d.classList.add("downbeat");dots.append(d)}
  }
  async function startPlayback(){
    const track=selectedTrack();if(!track){toast("Add and select a backing track first");return}
    stopTimers();if(currentAudio){currentAudio.pause();currentAudio.onended=null;currentAudio=null}
    const id=++runId;
    try{await ensureAudioContext()}catch(e){toast("Audio could not be started in this browser");return}
    if(id!==runId)return;
    const bars=Number($("barsSelect").value),meter=Number($("meterSelect").value);
    const bpm=Math.max(30,Math.min(300,Number(track.bpm)||120));
    // In 6/8, BPM is treated as dotted-quarter pulse; the click subdivides into two eighth notes.
    const isSixEight=meter===6, secondsPerClick=60/bpm/(isSixEight?2:1);
    beatDuration=secondsPerClick*1000;countTotal=bars*meter;countStart=performance.now();lastBeat=-1;
    currentAudio=new Audio();currentAudio.preload="auto";currentAudio.src=URL.createObjectURL(track.file);currentAudio.volume=masterVolume;
    currentAudio.onended=()=>{if(id===runId){stopTimers();phase="idle";currentAudio=null;setStatus("FINISHED");$("countLabel").textContent="TRACK FINISHED";$("countNumber").textContent="✓";$("countDetail").textContent=track.name+" completed";$("progressFill").style.width="100%";$("remaining").textContent="00:00"}};
    currentAudio.onerror=()=>{if(id===runId){toast("Unable to play this audio file");stopPlayback()}};
    $("nowTitle").textContent=track.name;
    if(bars===0){launchTrack(id,track);return}
    phase="counting";setStatus("COUNT-IN","counting");$("countLabel").textContent="COUNT-IN";$("countDetail").textContent=bars+" bar"+(bars===1?"":"s")+" · "+countTotal+" beats";
    const tick=()=>{
      if(id!==runId||phase!=="counting")return;
      const elapsed=performance.now()-countStart;
      const beat=Math.floor(elapsed/beatDuration);
      if(beat!==lastBeat && beat<countTotal){
        lastBeat=beat;const beatInBar=beat%meter,bar=Math.floor(beat/meter)+1;
        $("countNumber").textContent=String(countTotal-beat);
        $("countDetail").textContent="BAR "+bar+" OF "+bars+"  ·  BEAT "+(beatInBar+1);
        $("countLabel").textContent="COUNT-IN";
        setBeatDots(beatInBar,meter);clickSound(beatInBar===0);
      }
      if(elapsed>=countTotal*beatDuration){launchTrack(id,track);return}
      timer=setTimeout(tick,Math.min(12,Math.max(2,beatDuration-(elapsed%beatDuration))));
    };
    tick();
  }
  async function launchTrack(id,track){
    if(id!==runId)return;
    phase="playing";setStatus("PLAYING","live");$("countLabel").textContent="BACKING TRACK";$("countNumber").textContent="▶";$("countDetail").textContent=track.name;
    try{await currentAudio.play();if(id!==runId)return;updateProgress(id)}catch(e){toast("Playback was blocked. Press Play again.");stopPlayback()}
  }
  function updateProgress(id){
    if(id!==runId||phase!=="playing"||!currentAudio)return;
    const a=currentAudio,d=a.duration;
    if(Number.isFinite(d)&&d>0){const p=Math.min(100,a.currentTime/d*100);$("progressFill").style.width=p+"%";$("elapsed").textContent=formatTime(a.currentTime);$("remaining").textContent="-"+formatTime(d-a.currentTime)}
    animation=requestAnimationFrame(()=>updateProgress(id));
  }
  function setVolume(value){
    masterVolume=Number(value)/100;$("volumeValue").textContent=value+"%";
    if(currentAudio)currentAudio.volume=masterVolume;
  }
  function clearSetlist(){
    if(!tracks.length)return;
    if(!confirm("Remove all backing tracks saved in this browser? This does not delete your original audio files."))return;
    stopPlayback();Promise.all(tracks.map(t=>deleteTrack(t.id))).then(()=>{tracks=[];selectedId=null;render();resetDisplay();toast("Setlist cleared")});
  }
  async function init(){
    try{db=await openDB();tracks=(await getAll()).sort((a,b)=>a.order-b.order);selectedId=tracks[0]?.id??null;render();$("storageNote").textContent="Tracks saved locally on this device"}
    catch(e){$("storageNote").textContent="Local storage unavailable";toast("Browser storage unavailable. Try a current version of Safari, Chrome or Edge.")}
    $("fileInput").addEventListener("change",e=>{addFiles(e.target.files);e.target.value=""});
    document.querySelector(".empty-file-input").addEventListener("change",e=>{addFiles(e.target.files);e.target.value=""});
    $("playBtn").addEventListener("click",startPlayback);$("stopBtn").addEventListener("click",stopPlayback);
    $("volumeSlider").addEventListener("input",e=>setVolume(e.target.value));
    $("clearListBtn").addEventListener("click",clearSetlist);
    $("meterSelect").addEventListener("change",()=>{$("nowMeter").textContent=$("meterSelect").value+"/4"});
    if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./service-worker.js").catch(()=>{});
    window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstall=e;$("installBtn").classList.remove("hidden")});
    $("installBtn").addEventListener("click",async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$("installBtn").classList.add("hidden")});
    document.addEventListener("visibilitychange",()=>{if(document.hidden&&phase==="playing"){$("countDetail").textContent="Playback running · keep this page open"}});
    resetDisplay();
  }
  init();
})();