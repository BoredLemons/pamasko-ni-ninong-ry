// Lightweight Web Audio sound effects, pausable snowfall, and confetti burst.

const MUTE_KEY = "aguinaldo_muted_v1";
const SNOW_KEY = "aguinaldo_snow_paused_v1";

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(MUTE_KEY) === "1";
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(value) {
    this.muted = Boolean(value);
    localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  playTone({ freq, endFreq, duration, type = "triangle", gain = 0.08, delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  playTick() {
    this.playTone({ freq: 780, endFreq: 320, duration: 0.045, type: "triangle", gain: 0.06 });
  }

  playCorrect() {
    this.playTone({ freq: 523.25, duration: 0.14, gain: 0.09, delay: 0 });
    this.playTone({ freq: 659.25, duration: 0.18, gain: 0.09, delay: 0.09 });
  }

  playWrong() {
    this.playTone({ freq: 290, endFreq: 210, duration: 0.22, type: "sine", gain: 0.08 });
  }

  playWin(isGrandPrize = false) {
    const notes = isGrandPrize
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      this.playTone({
        freq,
        duration: i === notes.length - 1 ? 0.45 : 0.18,
        type: "triangle",
        gain: 0.1,
        delay: i * 0.1
      });
    });
  }
}

export class Snowfall {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.flakes = [];
    this.rafId = null;

    const prefersReduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const savedPaused = localStorage.getItem(SNOW_KEY);
    this.paused = savedPaused === null ? prefersReduced : savedPaused === "1";

    this.resize();
    this.seedFlakes();
    this.renderFrame();

    if (!this.paused) {
      this.start();
    }
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  seedFlakes() {
    const count = Math.min(48, Math.max(22, Math.floor(window.innerWidth / 28)));
    this.flakes = Array.from({ length: count }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      r: 1.5 + Math.random() * 2.4,
      speedY: 0.45 + Math.random() * 0.9,
      drift: (Math.random() - 0.5) * 0.4,
      alpha: 0.25 + Math.random() * 0.45
    }));
  }

  renderFrame() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const f of this.flakes) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(253, 246, 233, ${f.alpha})`;
      ctx.fill();
    }
  }

  step() {
    if (this.paused) return;
    for (const f of this.flakes) {
      f.y += f.speedY;
      f.x += f.drift;
      if (f.y > this.height + 6) {
        f.y = -6;
        f.x = Math.random() * this.width;
      }
      if (f.x < -6) f.x = this.width + 6;
      if (f.x > this.width + 6) f.x = -6;
    }
    this.renderFrame();
    this.rafId = requestAnimationFrame(() => this.step());
  }

  start() {
    this.paused = false;
    localStorage.setItem(SNOW_KEY, "0");
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => this.step());
    return this.paused;
  }

  pause() {
    this.paused = true;
    localStorage.setItem(SNOW_KEY, "1");
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.ctx.clearRect(0, 0, this.width, this.height);
    return this.paused;
  }

  toggle() {
    return this.paused ? this.start() : this.pause();
  }
}

export function launchConfetti(canvas, durationMs = 2400) {
  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced || !canvas) return;

  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#b91c1c", "#c58b2a", "#fdf6e9", "#1e5641", "#e0a93e"];
  const pieces = Array.from({ length: 85 }, () => ({
    x: w * 0.5 + (Math.random() - 0.5) * 160,
    y: h * 0.28,
    vx: (Math.random() - 0.5) * 9,
    vy: -4 - Math.random() * 7,
    size: 5 + Math.random() * 5,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  const start = performance.now();
  const loop = (now) => {
    const elapsed = now - start;
    ctx.clearRect(0, 0, w, h);

    const fade = elapsed > durationMs - 600 ? Math.max(0, (durationMs - elapsed) / 600) : 1;
    ctx.globalAlpha = fade;

    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.24;
      p.rot += p.vRot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    if (elapsed < durationMs) {
      requestAnimationFrame(loop);
    } else {
      ctx.clearRect(0, 0, w, h);
    }
  };

  requestAnimationFrame(loop);
}
