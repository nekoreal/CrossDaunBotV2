const preferenceKey = "rokugan-turn-sound";
let audio;
let cueAnimation;

function storedSoundPreference() {
  try {
    return localStorage.getItem(preferenceKey) !== "off";
  } catch {
    return true;
  }
}

export function setupGameSound(control) {
  control.checked = storedSoundPreference();
  function unlockAudio() {
    if (!control.checked || !window.AudioContext) return;
    audio ||= new AudioContext();
    if (audio.state === "suspended") audio.resume().catch(()=>{});
  }
  document.addEventListener("pointerdown",unlockAudio,{passive:true});
  document.addEventListener("pointerup",unlockAudio,{passive:true});
  document.addEventListener("keydown",unlockAudio);
  control.onchange = () => {
    try { localStorage.setItem(preferenceKey,control.checked ? "on" : "off"); } catch {}
    unlockAudio();
  };
}

export function playBurnSound(control) {
  if (!control.checked || audio?.state !== "running") return;
  const duration = .57;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate*duration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  const bursts = [.08,.17,.285,.37];
  for (let i=0;i<samples.length;i++) {
    const time = i/audio.sampleRate;
    let crackles = .18;
    for (const center of bursts) crackles += .42*Math.exp(-Math.abs(time-center)*150);
    samples[i] = (Math.random()*2-1)*crackles;
  }
  const noise = audio.createBufferSource();
  const tone = audio.createBiquadFilter();
  const volume = audio.createGain();
  noise.buffer = buffer;
  tone.type = "bandpass";
  tone.frequency.value = 1280;
  tone.Q.value = .65;
  noise.connect(tone).connect(volume).connect(audio.destination);
  const start = audio.currentTime;
  volume.gain.setValueAtTime(0,start);
  volume.gain.linearRampToValueAtTime(.33,start+.035);
  volume.gain.exponentialRampToValueAtTime(.001,start+duration);
  noise.start(start);
}

export function showOwnTurn(cue, indicator, sound) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  cueAnimation?.cancel();
  cue.hidden = false;
  cueAnimation = cue.animate(reduced ? [
    {opacity:1},{opacity:1,offset:.85},{opacity:0},
  ] : [
    {opacity:0,transform:"translate(-50%, -6px) scale(.96)"},
    {opacity:1,transform:"translate(-50%, 0) scale(1)",offset:.18},
    {opacity:1,transform:"translate(-50%, 0) scale(1)",offset:.8},
    {opacity:0,transform:"translate(-50%, -4px) scale(.98)"},
  ],{duration:1350,easing:"ease-out"});
  cueAnimation.onfinish = () => { cue.hidden = true; };
  if (!reduced) indicator.animate([{boxShadow:"0 0 0 3px #a4d5be"},{boxShadow:"0 0 0 0 transparent"}],550);
  if (sound.checked && audio?.state === "running") playTurnSound();
}

function playTurnSound() {
  const start = audio.currentTime;
  for (const [frequency,offset] of [[523.25,0],[659.25,.09]]) {
    const time = start+offset;
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.type = "sine";
    note.frequency.value = frequency;
    note.connect(volume).connect(audio.destination);
    volume.gain.setValueAtTime(0,time);
    volume.gain.linearRampToValueAtTime(.085,time+.025);
    volume.gain.exponentialRampToValueAtTime(.001,time+.20);
    note.start(time);
    note.stop(time+.21);
  }
}
