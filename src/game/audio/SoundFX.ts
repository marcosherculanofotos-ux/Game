/**
 * Efeitos sonoros sutis sintetizados via Web Audio API (sem dependências externas).
 * Destrava automaticamente após o primeiro gesto do usuário.
 */
export class SoundFX {
  private ctx: AudioContext | null = null;
  private muted = false;
  private music: HTMLAudioElement | null = null;
  private readonly musicVolume = 0.28;
  private readonly opusUrl = '/assets/aistudio/musica_ambiente.ogg';
  private readonly mp3FallbackUrl = '/assets/aistudio/musica_ambiente_lite.mp3';
  private usedFallback = false;

  private chickenAudio: HTMLAudioElement | null = null;
  private readonly chickenOpusUrl = '/assets/aistudio/som_de_galinha.ogg';
  private readonly chickenMp3FallbackUrl = '/assets/aistudio/som_de_galinha_lite.mp3';
  private chickenUsedFallback = false;
  private chickenCurrentVol = 0;
  private readonly chickenMaxVol = 0.13;

  private pigAudio: HTMLAudioElement | null = null;
  private readonly pigOpusUrl = '/assets/aistudio/som_de_porco.ogg';
  private readonly pigMp3FallbackUrl = '/assets/aistudio/som_de_porco_lite.mp3';
  private pigUsedFallback = false;
  private pigCurrentVol = 0;
  private readonly pigMaxVol = 0.13;

  private seagullAudio: HTMLAudioElement | null = null;
  private readonly seagullOpusUrl = '/assets/aistudio/gaivota.ogg';
  private readonly seagullMp3FallbackUrl = '/assets/aistudio/gaivota_lite.mp3';
  private seagullUsedFallback = false;
  private readonly seagullMaxVol = 0.22;
  private unlocked = false;
  private radioPlaying = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } else {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    this.unlocked = true;
    this.startMusic();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.music) {
      this.music.muted = this.muted;
      if (this.muted || this.radioPlaying) {
        this.music.pause();
      } else {
        this.music.volume = this.musicVolume;
        void this.music.play().catch(() => {});
      }
    }
    if (this.chickenAudio) {
      this.chickenAudio.muted = this.muted;
      if (this.muted) {
        this.chickenCurrentVol = 0;
        this.chickenAudio.pause();
      }
    }
    if (this.pigAudio) {
      this.pigAudio.muted = this.muted;
      if (this.muted) {
        this.pigCurrentVol = 0;
        this.pigAudio.pause();
      }
    }
    if (this.seagullAudio) {
      this.seagullAudio.muted = this.muted;
      if (this.muted) {
        this.seagullAudio.pause();
      }
    }
    return this.muted;
  }

  public destroy(): void {
    if (this.music) {
      this.music.pause();
      this.music.onended = null;
      this.music.onerror = null;
      this.music.src = '';
      this.music = null;
    }
    if (this.chickenAudio) {
      this.chickenAudio.pause();
      this.chickenAudio.onended = null;
      this.chickenAudio.onerror = null;
      this.chickenAudio.src = '';
      this.chickenAudio = null;
    }
    if (this.pigAudio) {
      this.pigAudio.pause();
      this.pigAudio.onended = null;
      this.pigAudio.onerror = null;
      this.pigAudio.src = '';
      this.pigAudio = null;
    }
    if (this.seagullAudio) {
      this.seagullAudio.pause();
      this.seagullAudio.onended = null;
      this.seagullAudio.onerror = null;
      this.seagullAudio.src = '';
      this.seagullAudio = null;
    }
  }

  private ensureChickenAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (this.chickenAudio) return this.chickenAudio;

    const audio = new Audio();
    const canOpus = audio.canPlayType('audio/ogg; codecs=opus');
    if (canOpus === 'probably' || canOpus === 'maybe') {
      audio.src = this.chickenOpusUrl;
      this.chickenUsedFallback = false;
    } else {
      audio.src = this.chickenMp3FallbackUrl;
      this.chickenUsedFallback = true;
    }

    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    audio.muted = this.muted;

    audio.onended = () => {
      if (!this.muted && this.chickenCurrentVol > 0.008 && this.chickenAudio === audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => {});
      }
    };

    audio.onerror = () => {
      if (!this.chickenUsedFallback && this.chickenAudio === audio) {
        this.chickenUsedFallback = true;
        audio.src = this.chickenMp3FallbackUrl;
        audio.load();
        if (!this.muted && this.chickenCurrentVol > 0.008) {
          void audio.play().catch(() => {});
        }
      }
    };

    this.chickenAudio = audio;
    return audio;
  }

  /**
   * Ajusta suavemente o volume das galinhas conforme a distância do jogador.
   * Volume suave e contido; aumenta ao se aproximar e silencia ao se afastar.
   */
  public updateChickenProximity(minDistance: number, active: boolean, dt = 0.016): void {
    const nearDist = 75;
    const farDist = 520;
    let targetVol = 0;

    if (active && !this.muted && this.unlocked && minDistance < farDist) {
      const linear = Math.max(0, Math.min(1, 1 - (minDistance - nearDist) / (farDist - nearDist)));
      targetVol = linear * linear * this.chickenMaxVol;
    }

    const blend = Math.min(1, dt * 7.5);
    this.chickenCurrentVol += (targetVol - this.chickenCurrentVol) * blend;

    if (targetVol === 0 && this.chickenCurrentVol < 0.004) {
      this.chickenCurrentVol = 0;
    }

    if (this.chickenCurrentVol <= 0.004) {
      if (this.chickenAudio && !this.chickenAudio.paused) {
        this.chickenAudio.volume = 0;
        this.chickenAudio.pause();
      }
      return;
    }

    const audio = this.ensureChickenAudio();
    if (!audio) return;
    audio.muted = this.muted;
    audio.volume = Math.max(0, Math.min(1, this.chickenCurrentVol));
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  }

  private ensurePigAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (this.pigAudio) return this.pigAudio;

    const audio = new Audio();
    const canOpus = audio.canPlayType('audio/ogg; codecs=opus');
    if (canOpus === 'probably' || canOpus === 'maybe') {
      audio.src = this.pigOpusUrl;
      this.pigUsedFallback = false;
    } else {
      audio.src = this.pigMp3FallbackUrl;
      this.pigUsedFallback = true;
    }

    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    audio.muted = this.muted;

    audio.onended = () => {
      if (!this.muted && this.pigCurrentVol > 0.004 && this.pigAudio === audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => {});
      }
    };

    audio.onerror = () => {
      if (!this.pigUsedFallback && this.pigAudio === audio) {
        this.pigUsedFallback = true;
        audio.src = this.pigMp3FallbackUrl;
        audio.load();
        if (!this.muted && this.pigCurrentVol > 0.004) {
          void audio.play().catch(() => {});
        }
      }
    };

    this.pigAudio = audio;
    return audio;
  }

  /**
   * Som suave dos porcos limitado ao recinto da cerca:
   * - Dentro da cerca: escala pela proximidade do porco mais próximo (até pigMaxVol = 0.13).
   * - Ao sair da cerca: cai imediatamente para um sussurro quase imperceptível e zera logo além.
   */
  public updatePigProximity(
    minPigDistance: number,
    distOutsideFence: number,
    active: boolean,
    dt = 0.016,
  ): void {
    const outerFadeDist = 135;
    let targetVol = 0;

    if (active && !this.muted && this.unlocked && distOutsideFence < outerFadeDist) {
      if (distOutsideFence <= 0) {
        const innerT = Math.max(0, Math.min(1, 1 - (minPigDistance - 70) / 360));
        targetVol = (0.36 + 0.64 * innerT * innerT) * this.pigMaxVol;
      } else {
        // Queda forte logo ao cruzar o limite da cerca -> quase imperceptível até sumir
        const outsideT = Math.max(0, 1 - distOutsideFence / outerFadeDist);
        targetVol = outsideT * outsideT * 0.22 * this.pigMaxVol;
      }
    }

    const blend = Math.min(1, dt * (distOutsideFence > 0 ? 11.0 : 7.5));
    this.pigCurrentVol += (targetVol - this.pigCurrentVol) * blend;

    if (targetVol === 0 && this.pigCurrentVol < 0.003) {
      this.pigCurrentVol = 0;
    }

    if (this.pigCurrentVol <= 0.003) {
      if (this.pigAudio && !this.pigAudio.paused) {
        this.pigAudio.volume = 0;
        this.pigAudio.pause();
      }
      return;
    }

    const audio = this.ensurePigAudio();
    if (!audio) return;
    audio.muted = this.muted;
    audio.volume = Math.max(0, Math.min(1, this.pigCurrentVol));
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  }

  private ensureSeagullAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (this.seagullAudio) return this.seagullAudio;

    const audio = new Audio();
    const canOpus = audio.canPlayType('audio/ogg; codecs=opus');
    if (canOpus === 'probably' || canOpus === 'maybe') {
      audio.src = this.seagullOpusUrl;
      this.seagullUsedFallback = false;
    } else {
      audio.src = this.seagullMp3FallbackUrl;
      this.seagullUsedFallback = true;
    }

    audio.loop = false;
    audio.preload = 'auto';
    audio.volume = this.seagullMaxVol;
    audio.muted = this.muted;

    audio.onerror = () => {
      if (!this.seagullUsedFallback && this.seagullAudio === audio) {
        this.seagullUsedFallback = true;
        audio.src = this.seagullMp3FallbackUrl;
        audio.load();
      }
    };

    this.seagullAudio = audio;
    return audio;
  }

  /** Dispara o canto da gaivota ao decolar da pedra */
  public playSeagullTakeoff(): void {
    if (this.muted || !this.unlocked) return;
    const audio = this.ensureSeagullAudio();
    if (!audio) return;
    audio.muted = false;
    audio.currentTime = 0;
    audio.volume = this.seagullMaxVol;
    void audio.play().catch(() => {});
  }

  /** Diminui suavemente o som da gaivota conforme ela se afasta voando */
  public updateSeagullDistance(distance: number, alpha: number, active: boolean): void {
    const audio = this.seagullAudio;
    if (!audio) return;

    if (!active || this.muted) {
      if (!audio.paused) {
        audio.pause();
      }
      audio.volume = 0;
      return;
    }

    if (audio.paused || audio.ended) return;

    const nearDist = 110;
    const farDist = 920;
    const distFactor = Math.max(0, Math.min(1, 1 - (distance - nearDist) / (farDist - nearDist)));
    const fade = distFactor * distFactor * Math.max(0, Math.min(1, alpha));
    audio.volume = Math.max(0, Math.min(1, fade * this.seagullMaxVol));

    if (audio.volume <= 0.003) {
      audio.pause();
    }
  }

  private ensureMusic(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (this.music) return this.music;

    const audio = new Audio();
    const canOpus = audio.canPlayType('audio/ogg; codecs=opus');
    if (canOpus === 'probably' || canOpus === 'maybe') {
      audio.src = this.opusUrl;
      this.usedFallback = false;
    } else {
      audio.src = this.mp3FallbackUrl;
      this.usedFallback = true;
    }

    audio.loop = true;
    audio.preload = 'metadata';
    audio.volume = this.musicVolume;
    audio.muted = this.muted;

    // Garante reinício automático caso algum navegador ignore o atributo loop
    audio.onended = () => {
      if (!this.muted && this.music === audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => {});
      }
    };

    // Fallback automático para MP3 leve se Ogg/Opus falhar ao decodificar
    audio.onerror = () => {
      if (!this.usedFallback && this.music === audio) {
        this.usedFallback = true;
        audio.src = this.mp3FallbackUrl;
        audio.load();
        if (!this.muted) {
          void audio.play().catch(() => {});
        }
      }
    };

    this.music = audio;
    return audio;
  }

  private startMusic(): void {
    if (this.muted || this.radioPlaying) return;
    const audio = this.ensureMusic();
    if (!audio) return;
    audio.muted = false;
    audio.volume = this.musicVolume;
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  }

  /** Pausa a música ambiente enquanto o rádio do YouTube está tocando e retoma ao parar */
  public setRadioPlaying(playing: boolean): void {
    if (this.radioPlaying === playing) return;
    this.radioPlaying = playing;
    if (playing) {
      if (this.music && !this.music.paused) {
        this.music.pause();
      }
    } else if (!this.muted && this.unlocked) {
      this.startMusic();
    }
  }

  /** Garante que a música ambiente continue tocando caso o foco de áudio do microfone tente pausá-la */
  public keepMusicAlive(): void {
    if (this.muted || !this.unlocked) return;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.radioPlaying && this.music && this.music.paused) {
      this.music.muted = false;
      this.music.volume = this.musicVolume;
      void this.music.play().catch(() => {});
    }
  }

  public playJump(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(470, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playLand(impactSpeed: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const strength = Math.min(1, Math.max(0.2, impactSpeed / 780));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11 * strength, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playStep(speedRatio: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const baseFreq = 120 + Math.random() * 28;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.04);

    const vol = 0.025 + speedRatio * 0.018;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /** Som de batida realista em porta de madeira (TOC!) sincronizado com cada impacto */
  public playDoorKnock(knockIndex = 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Leve variação natural entre as 3 batidas (TOC! TOC! TOC!)
    const pitchOffsets = [1.0, 1.04, 0.97];
    const pitch = pitchOffsets[knockIndex % pitchOffsets.length] * (0.98 + Math.random() * 0.04);

    // 1. Corpo ressonante oco da porta de madeira
    const bodyOsc = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(245 * pitch, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(88 * pitch, now + 0.055);

    bodyGain.gain.setValueAtTime(0.001, now);
    bodyGain.gain.linearRampToValueAtTime(0.28, now + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(this.ctx.destination);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.095);

    // 2. Harmônico médio seco da madeira (característica de "toc")
    const woodOsc = this.ctx.createOscillator();
    const woodGain = this.ctx.createGain();
    woodOsc.type = 'sine';
    woodOsc.frequency.setValueAtTime(510 * pitch, now);
    woodOsc.frequency.exponentialRampToValueAtTime(210 * pitch, now + 0.032);

    woodGain.gain.setValueAtTime(0.001, now);
    woodGain.gain.linearRampToValueAtTime(0.16, now + 0.002);
    woodGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    woodOsc.connect(woodGain);
    woodGain.connect(this.ctx.destination);
    woodOsc.start(now);
    woodOsc.stop(now + 0.05);

    // 3. Estalo curto dos nós dos dedos na madeira
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * 0.025));
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920 * pitch, now);
    filter.Q.setValueAtTime(3.2, now);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.18, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.028);
  }

  /** Som suave de passo na água rasa ou braçada de nado */
  public playWaterStep(speedRatio: number, isSwimming = false): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = isSwimming ? 0.14 : 0.09;

    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isSwimming ? 520 : 880, now);
    filter.frequency.exponentialRampToValueAtTime(isSwimming ? 280 : 460, now + dur);
    filter.Q.setValueAtTime(1.4, now);

    const gain = this.ctx.createGain();
    const vol = (isSwimming ? 0.065 : 0.045) + speedRatio * 0.025;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.01);
  }

  /** Som de mergulho/entrada no mar fundo */
  public playSplash(intensity = 0.7): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = 0.24;

    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.6);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(760, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);
    filter.Q.setValueAtTime(0.9, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 * intensity, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.01);
  }

  /** Som curto e suave de madeira da porteira abrindo ou fechando */
  public playGateToggle(open: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(open ? 190 : 250, now);
    osc.frequency.exponentialRampToValueAtTime(open ? 290 : 145, now + 0.085);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Rangido leve e aconchegante da corda/madeira do balanço */
  public playSwingCreak(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(420, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.15);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(760, now);
    filter.Q.setValueAtTime(5.0, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.018, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** Assovio alegre de duas notas ("fiu-fiu!") para chamar o cachorrinho */
  public playWhistle(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const note = (start: number, f1: number, f2: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f1, start);
      osc.frequency.exponentialRampToValueAtTime(f2, start + dur);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(vol, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    note(now, 1080, 1520, 0.14, 0.12);
    note(now + 0.17, 1320, 1980, 0.21, 0.13);
  }

  /** Latido curto e simpático do cachorrinho ("au!") */
  /** Latido fofo de cachorrinho ("au!" ou "au-au!") com escala suave por distância */
  public playDogBark(volumeScale = 1, double = false): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const clampedVol = Math.max(0, Math.min(1, volumeScale));
    if (clampedVol <= 0.04) return;
    const now = this.ctx.currentTime;

    const triggerYap = (offsetSec: number, pitchMult: number, volMult: number) => {
      if (!this.ctx) return;
      const t = now + offsetSec;
      const dur = 0.115;

      // Corpo vocal fofo (sobe rápido "a-" e desce arredondado "-u")
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      const base = (430 + Math.random() * 55) * pitchMult;
      osc.frequency.setValueAtTime(base * 0.9, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.72, t + 0.028);
      osc.frequency.exponentialRampToValueAtTime(base * 0.88, t + dur);

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(base * 1.85, t);
      overtone.frequency.exponentialRampToValueAtTime(base * 3.1, t + 0.025);
      overtone.frequency.exponentialRampToValueAtTime(base * 1.5, t + dur);

      const overtoneGain = this.ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.24, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2100, t);
      filter.frequency.exponentialRampToValueAtTime(1050, t + dur);
      filter.Q.setValueAtTime(2.2, t);

      const peak = 0.115 * clampedVol * volMult;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(peak * 0.55, t + 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.015);

      osc.connect(filter);
      overtone.connect(overtoneGain);
      overtoneGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + dur + 0.03);
      overtone.stop(t + dur + 0.03);
    };

    triggerYap(0, 1.0, 1.0);
    if (double) {
      triggerYap(0.15, 1.09, 0.88);
    }
  }

  /** Som suave de água caindo do regador sobre a terra */
  public playWaterPour(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = 0.42;

    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      const flutter = 0.72 + 0.28 * Math.sin(t * Math.PI * 12);
      data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * flutter;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(920, now + dur);
    filter.Q.setValueAtTime(1.1, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  /** Som gostoso e fofo de plantar semente na terra */
  public playPlantSeed(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.075);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Som alegre de colher uma hortaliça madura */
  public playHarvestPop(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const chime = (delay: number, freq: number, endFreq: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    chime(0, 390, 620, 0.09, 0.1);
    chime(0.07, 587, 880, 0.14, 0.11);
  }

  /** Som curto e seco de arrancar/remover planta da terra */
  public playRemoveCrop(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.11);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(640, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Som de tampa de madeira da caixa de hortaliças abrindo/fechando */
  public playCrateToggle(open: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(open ? 185 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(open ? 310 : 140, now + 0.095);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /** Som suave de arremesso da linha de pesca */
  public playCastLine(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.24);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /** Som bem nítido e animado quando o peixe fisga a isca (PLOP + alerta duplo!) */
  public playFishBite(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Respingo curto na boia
    this.playSplash(0.65);

    const ping = (delay: number, freq: number, endFreq: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    ping(0.02, 740, 980, 0.11, 0.15);
    ping(0.14, 980, 1280, 0.14, 0.16);
  }

  /** Fanfarra alegre curta ao fisgar o peixe para a caixa */
  public playFishCatch(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.playSplash(0.75);

    const note = (delay: number, freq: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    note(0.0, 523.25, 0.11, 0.12); // Dó
    note(0.09, 659.25, 0.11, 0.12); // Mi
    note(0.18, 783.99, 0.14, 0.13); // Sol
    note(0.28, 1046.5, 0.28, 0.14); // Dó agudo
  }

  /** Som suave descendente quando o peixe escapa */
  public playFishEscape(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** Som curto e discreto quando tenta pescar longe da água */
  public playFishingDenied(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(130, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Som delicado de colher flores frescas do arbusto */
  public playPickFlower(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const note = (delay: number, freq: number, endFreq: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    note(0.0, 620, 780, 0.08, 0.08);
    note(0.06, 880, 1174, 0.14, 0.09);
  }

  /** Som suave de vaso apoiado na mesa ou ao lado da toalha */
  public playPlaceBouquet(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const tap = this.ctx.createOscillator();
    const tapGain = this.ctx.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(320, now);
    tap.frequency.exponentialRampToValueAtTime(190, now + 0.07);
    tapGain.gain.setValueAtTime(0.001, now);
    tapGain.gain.linearRampToValueAtTime(0.09, now + 0.008);
    tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    tap.connect(tapGain);
    tapGain.connect(this.ctx.destination);
    tap.start(now);
    tap.stop(now + 0.1);

    const chime = this.ctx.createOscillator();
    const chimeGain = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(587.33, now + 0.04);
    chime.frequency.exponentialRampToValueAtTime(880, now + 0.18);
    chimeGain.gain.setValueAtTime(0.001, now + 0.04);
    chimeGain.gain.linearRampToValueAtTime(0.065, now + 0.055);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    chime.connect(chimeGain);
    chimeGain.connect(this.ctx.destination);
    chime.start(now + 0.04);
    chime.stop(now + 0.24);
  }

  /** Som leve, suave e fofo ao enviar uma mensagem pelo teclado (Enter) sem interromper o áudio do jogo */
  public playMessageSent(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const bell = (delay: number, startFreq: number, endFreq: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    bell(0.0, 587.33, 659.25, 0.11, 0.048);
    bell(0.055, 880.0, 987.77, 0.16, 0.032);
  }

  /** Som suave de porta de madeira / degrau ao entrar, sair ou usar a escada */
  public playDoorTransition(kind: 'door' | 'stairs' = 'door'): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const step = (delay: number, f1: number, f2: number, dur: number, vol: number) => {
      if (!this.ctx) return;
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f1, t);
      osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    if (kind === 'stairs') {
      step(0.0, 175, 130, 0.065, 0.07);
      step(0.09, 210, 155, 0.065, 0.06);
      step(0.18, 245, 180, 0.075, 0.055);
    } else {
      step(0.0, 195, 115, 0.09, 0.09);
      step(0.07, 320, 420, 0.11, 0.045);
    }
  }
}


