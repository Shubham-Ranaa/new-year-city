/** Our own soft 16-second instrumental loop; no third-party recording or voice. */
export class IslandAudio {
  constructor() {
    this.context = null;
    this.unlocked = false;
    this.musicPlaying = false;
    this.ambientPlaying = false;
    this.settings = { music: 0.55, effects: 0.65, muted: false };
    this.musicSource = null;
    this.ambientSource = null;
  }

  async unlock() {
    if (this.unlocked && this.context) {
      if (this.context.state === 'suspended') await this.context.resume();
      return true;
    }
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return false;
      this.context = new AudioContextClass();
      this.master = this.context.createGain();
      this.musicGain = this.context.createGain();
      this.effectsGain = this.context.createGain();
      this.musicGain.connect(this.master); this.effectsGain.connect(this.master);
      this.master.connect(this.context.destination);
      await this.context.resume();
      this.unlocked = true;
      this.apply(this.settings);
      return true;
    } catch { return false; }
  }

  apply(settings) {
    this.settings = { ...this.settings, ...settings };
    if (!this.context) return;
    const t = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 0.8, t, 0.08);
    this.musicGain.gain.setTargetAtTime(this.settings.music * 0.5, t, 0.08);
    this.effectsGain.gain.setTargetAtTime(this.settings.effects * 0.6, t, 0.05);
  }

  createMusicBuffer() {
    const rate = this.context.sampleRate;
    const length = Math.floor(rate * 16);
    const buffer = this.context.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0); const right = buffer.getChannelData(1);
    const chords = [[130.81,164.81,196,261.63],[110,130.81,164.81,220],[87.31,130.81,174.61,220],[98,146.83,196,246.94]];
    for (let chord = 0; chord < chords.length; chord += 1) {
      const start = chord * 4;
      const frequencies = chords[chord];
      for (let sample = 0; sample < rate * 4; sample += 1) {
        const t = sample / rate;
        const envelope = Math.min(1,t/0.8) * Math.min(1,(4-t)/1.2);
        const index = Math.floor((start + t) * rate);
        let wave = 0;
        for (const frequency of frequencies) {
          wave += (Math.sin(2*Math.PI*frequency*t) + 0.18*Math.sin(2*Math.PI*frequency*2*t)) * 0.021;
        }
        wave += Math.sin(2*Math.PI*frequencies[0]*0.5*t) * 0.023;
        left[index] += wave * envelope; right[index] += wave * envelope;
      }
    }
    // Deliberately sparse: an original, quiet celesta line over a slow four-chord pad.
    const notes = [392,329.63,440,392,523.25,440,392,329.63,349.23,440,392,293.66,329.63,293.66,261.63,329.63];
    for (let note = 0; note < notes.length; note += 1) {
      const start = note + 0.38;
      for (let sample = 0; sample < rate * 1.85; sample += 1) {
        const t = sample / rate;
        const index = Math.floor((start+t)*rate); if(index>=length) break;
        const env = Math.min(1,t/0.008) * Math.exp(-t*2.7);
        const wave = Math.sin(2*Math.PI*notes[note]*t) + 0.28*Math.sin(2*Math.PI*notes[note]*2*t)*Math.exp(-t*3);
        const pan = note % 2 ? 0.82 : 1.0;
        left[index] += wave * env * 0.055 * pan; right[index] += wave * env * 0.055 * (2-pan);
      }
    }
    return buffer;
  }

  async startMusic() {
    if (this.musicPlaying || !await this.unlock()) return false;
    try {
      this.musicBuffer ??= this.createMusicBuffer();
      const source = this.context.createBufferSource();
      source.buffer = this.musicBuffer; source.loop = true;
      source.connect(this.musicGain); source.start();
      source.onended = () => { this.musicPlaying = false; };
      this.musicSource = source; this.musicPlaying = true;
      return true;
    } catch { return false; }
  }

  stopMusic() { if (this.musicSource) { this.musicSource.onended = null; try { this.musicSource.stop(); } catch { /* already stopped */ } } this.musicSource = null; this.musicPlaying = false; }

  async startAmbient() {
    if (this.ambientPlaying || !await this.unlock()) return;
    const frames = this.context.sampleRate * 4;
    const buffer = this.context.createBuffer(1, frames, this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    let filtered = 0;
    for(let i=0;i<frames;i+=1){ filtered = (filtered + (Math.random()*2-1)*0.02)/1.02; samples[i] = filtered * (0.5+0.5*Math.sin(i/frames*Math.PI*8)); }
    this.ambientSource = this.context.createBufferSource();
    const gain = this.context.createGain(); gain.gain.value=0.13;
    this.ambientSource.buffer=buffer; this.ambientSource.loop=true;
    this.ambientSource.connect(gain); gain.connect(this.effectsGain); this.ambientSource.start();
    this.ambientPlaying=true;
  }

  effect(kind = 'tap') {
    if (!this.context || this.settings.muted) return;
    const frequency = ({ tap:660, shutter:930, heart:523.25, bell:392, type:940 })[kind] ?? 660;
    const now=this.context.currentTime;
    const oscillator=this.context.createOscillator(); const gain=this.context.createGain();
    oscillator.type=kind==='bell'?'sine':'sine';
    oscillator.frequency.setValueAtTime(frequency,now);
    if(kind==='bell') oscillator.frequency.exponentialRampToValueAtTime(frequency/2,now+1.9);
    gain.gain.setValueAtTime(0.001,now); gain.gain.exponentialRampToValueAtTime(kind==='type'?0.018:0.1,now+0.012);
    gain.gain.exponentialRampToValueAtTime(0.001,now+(kind==='bell'?2.2:0.24));
    oscillator.connect(gain); gain.connect(this.effectsGain); oscillator.start(now); oscillator.stop(now+(kind==='bell'?2.3:0.27));
    oscillator.onended=()=>{ oscillator.disconnect(); gain.disconnect(); };
  }
}
