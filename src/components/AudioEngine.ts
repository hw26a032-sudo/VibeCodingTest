/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

class AudioEngine {
  private ctx: AudioContext | null = null;
  private bgmIntervalId: number | null = null;
  private isMuted = false;
  private bgmLte = 0;

  constructor() {
    // AudioContext will be initialized on first user interaction
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.isMuted) {
      this.stopBGM();
    } else {
      this.init();
      this.startBGM();
    }
    return this.isMuted;
  }

  getMuteStatus() {
    return this.isMuted;
  }

  private createNoiseBuffer(): AudioBuffer {
    if (!this.ctx) throw new Error("AudioContext not initialized");
    const bufferSize = this.ctx.sampleRate * 1.5; // 1.5 seconds of noise
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  // 銃撃音 (Heavy Rifle Shot)
  playShoot() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    
    // Noise source (Gun residue)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    
    // Low pass filter to shape noise
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1000, now);
    filter.frequency.exponentialRampToValueAtTime(10, now + 0.5);

    // Shooting crack (Sine wave trans)
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.15);

    // Sub rumble
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(80, now);
    subOsc.frequency.exponentialRampToValueAtTime(20, now + 0.3);

    // Volume envelopes
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.6, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.8, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(1.0, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    // Master volume for gunshot
    const shootMaster = this.ctx.createGain();
    shootMaster.gain.setValueAtTime(0.7, now);

    // Connection
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(shootMaster);

    osc.connect(oscGain);
    oscGain.connect(shootMaster);

    subOsc.connect(subGain);
    subGain.connect(shootMaster);

    shootMaster.connect(this.ctx.destination);

    // Start & Stop
    noise.start(now);
    noise.stop(now + 0.5);

    osc.start(now);
    osc.stop(now + 0.2);

    subOsc.start(now);
    subOsc.stop(now + 0.3);
  }

  // 大ダメージ・決定打 (HEADSHOT! "Ping" + Splat)
  playHeadshot() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // High pitch crisp metallic kill sound
    const metallicRing = this.ctx.createOscillator();
    metallicRing.type = 'sine';
    metallicRing.frequency.setValueAtTime(2000, now);
    metallicRing.frequency.exponentialRampToValueAtTime(1500, now + 0.08);

    const metallicRing2 = this.ctx.createOscillator();
    metallicRing2.type = 'sine';
    metallicRing2.frequency.setValueAtTime(3140, now);
    metallicRing2.frequency.setValueAtTime(2600, now + 0.05);

    // Lower thick splat noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(400, now);
    filter.frequency.exponentialRampToValueAtTime(100, now + 0.15);

    const mGain1 = this.ctx.createGain();
    mGain1.gain.setValueAtTime(0.4, now);
    mGain1.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    const mGain2 = this.ctx.createGain();
    mGain2.gain.setValueAtTime(0.3, now);
    mGain2.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.7, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);

    // Master
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.9, now);

    metallicRing.connect(mGain1);
    mGain1.connect(master);

    metallicRing2.connect(mGain2);
    mGain2.connect(master);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(master);

    master.connect(this.ctx.destination);

    metallicRing.start(now);
    metallicRing.stop(now + 0.55);

    metallicRing2.start(now);
    metallicRing2.stop(now + 0.35);

    noise.start(now);
    noise.stop(now + 0.3);
  }

  // 通常ヒット音 (Flesh Impact)
  playHit() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(80, now + 0.15);

    const hitCap = this.ctx.createOscillator();
    hitCap.type = 'triangle';
    hitCap.frequency.setValueAtTime(120, now);
    hitCap.frequency.exponentialRampToValueAtTime(50, now + 0.08);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.6, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.5, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);

    hitCap.connect(cGain);
    cGain.connect(this.ctx.destination);

    noise.start(now);
    noise.stop(now + 0.2);

    hitCap.start(now);
    hitCap.stop(now + 0.1);
  }

  // リロード音 (Bolt Pull Slide)
  playReload() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // "Click-Clack" metal reload sound
    const playClick = (time: number, freq: number, type: 'triangle' | 'sine', duration: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = type;
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.exponentialRampToValueAtTime(freq / 2, time + duration);

      gain.gain.setValueAtTime(0.3, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(time);
      osc.stop(time + duration);
    };

    // First metal grab
    playClick(now, 800, 'triangle', 0.1);
    // Bullet pop out / Insert
    playClick(now + 0.2, 500, 'triangle', 0.12);
    // Bolt slide back forward
    playClick(now + 0.5, 1200, 'sine', 0.08);
    playClick(now + 0.6, 1400, 'sine', 0.05);
  }

  // 弾種切れ (Empty Mag Click)
  playEmpty() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1000, now);
    osc.frequency.setValueAtTime(400, now + 0.02);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + 0.05);
  }

  // 自拠点がダメージを受けた音
  playBaseDamage() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();

    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(90, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.4);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(120, now);

    subGain.gain.setValueAtTime(0.8, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    sub.connect(filter);
    filter.connect(subGain);
    subGain.connect(this.ctx.destination);

    sub.start(now);
    sub.stop(now + 0.5);
  }

  // ウェーブ開始サイレン
  playWaveStart() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    const tone = (time: number, freq: number, duration: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.linearRampToValueAtTime(freq * 1.05, time + duration / 2);
      osc.frequency.linearRampToValueAtTime(freq, time + duration);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, time);

      gain.gain.setValueAtTime(0.2, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(time);
      osc.stop(time + duration);
    };

    tone(now, 220, 0.2);
    tone(now + 0.25, 220, 0.2);
    tone(now + 0.5, 440, 0.4);
  }

  // ゲームオーバー
  playGameOver() {
    if (this.isMuted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.linearRampToValueAtTime(45, now + 1.2);

    sub.type = 'triangle';
    sub.frequency.setValueAtTime(80, now);
    sub.frequency.linearRampToValueAtTime(30, now + 1.5);

    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);

    osc.connect(gain);
    sub.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + 1.5);

    sub.start(now);
    sub.stop(now + 1.5);
  }

  // 映画的ミニマルなシンセ戦術ループ (BGM)
  startBGM() {
    if (this.isMuted) return;
    this.init();
    if (this.bgmIntervalId !== null) return;
    if (!this.ctx) return;

    let step = 0;
    // 120 BPM -> 0.25s per 16th note, 0.5s per eighth
    const stepTime = 0.25; 
    
    const playSynthStep = () => {
      if (!this.ctx || this.isMuted) return;
      const now = this.ctx.currentTime;

      // Dark pulsing synth bass (on selected beats)
      // Pattern: C1, C1, G1, C1, Eb1... (simplified to indices)
      const scale = [55.0, 55.0, 55.0, 55.0, 65.41, 65.41, 58.27, 48.99]; // Bass frequencies around A1-C2
      const baseFreq = scale[step % scale.length];

      if (step % 2 === 0) {
        // Synthesis of pulsating synth
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(baseFreq, now);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(150, now);
        filter.frequency.exponentialRampToValueAtTime(400, now + 0.1);
        filter.frequency.exponentialRampToValueAtTime(50, now + 0.3);

        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.4);
      }

      // Minimalistic metallic wire sound (Hi-hat substitute) on high tension waves
      if (step % 4 === 2) {
        const osc2 = this.ctx.createOscillator();
        const gain2 = this.ctx.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(8000, now);
        
        gain2.gain.setValueAtTime(0.015, now);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

        osc2.connect(gain2);
        gain2.connect(this.ctx.destination);
        osc2.start(now);
        osc2.stop(now + 0.06);
      }

      step++;
    };

    // Run interval
    this.bgmIntervalId = window.setInterval(playSynthStep, stepTime * 1000);
  }

  stopBGM() {
    if (this.bgmIntervalId !== null) {
      clearInterval(this.bgmIntervalId);
      this.bgmIntervalId = null;
    }
  }
}

// Single active instance
export const audio = new AudioEngine();
