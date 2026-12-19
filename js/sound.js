// Tactile offline Web Audio API chess move sounds (zero external assets).
// Uses layered wooden body resonance + crisp click transient routed through a compressor.

let audioCtx = null;
let masterOut = null;
let noiseBuffer = null;

function getAudioGraph() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, audioCtx.currentTime);
    compressor.knee.setValueAtTime(12, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.002, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.08, audioCtx.currentTime);

    const masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(1.35, audioCtx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);
    masterOut = compressor;

    // Precompute short noise burst buffer for crisp wooden tap transient
    const sampleRate = audioCtx.sampleRate;
    const length = Math.floor(sampleRate * 0.04);
    noiseBuffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.007));
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return { ctx: audioCtx, out: masterOut, noise: noiseBuffer };
}

function playWoodTap({
  freq = 195,
  endFreq = 82,
  duration = 0.075,
  bodyGain = 0.65,
  clickFreq = 1200,
  clickGain = 0.42,
  type = 'triangle',
  delay = 0,
}) {
  const graph = getAudioGraph();
  if (!graph) return;
  const { ctx, out, noise } = graph;
  const start = ctx.currentTime + delay;

  // 1. Warm wooden body thud
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq && endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), start + duration);
  }
  amp.gain.setValueAtTime(0.001, start);
  amp.gain.linearRampToValueAtTime(bodyGain, start + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.001, start + duration);

  osc.connect(amp);
  amp.connect(out);
  osc.start(start);
  osc.stop(start + duration + 0.015);

  // 2. Crisp wooden transient snap
  if (noise && clickGain > 0) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(clickFreq, start);
    filter.Q.setValueAtTime(1.6, start);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(clickGain, start);
    nGain.gain.exponentialRampToValueAtTime(0.001, start + 0.035);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(out);
    src.start(start);
  }
}

export function playMoveSound({ isCapture = false, isCheck = false, isCastle = false } = {}) {
  try {
    if (isCheck) {
      playWoodTap({
        freq: 560,
        endFreq: 260,
        duration: 0.12,
        bodyGain: 0.72,
        clickFreq: 1850,
        clickGain: 0.5,
      });
      return;
    }
    if (isCapture) {
      playWoodTap({
        freq: 270,
        endFreq: 72,
        duration: 0.095,
        bodyGain: 0.85,
        clickFreq: 1450,
        clickGain: 0.58,
        type: 'sine',
      });
      return;
    }
    if (isCastle) {
      playWoodTap({
        freq: 205,
        endFreq: 88,
        duration: 0.068,
        bodyGain: 0.6,
        clickFreq: 1150,
        clickGain: 0.38,
      });
      playWoodTap({
        freq: 230,
        endFreq: 95,
        duration: 0.068,
        bodyGain: 0.62,
        clickFreq: 1250,
        clickGain: 0.4,
        delay: 0.07,
      });
      return;
    }
    playWoodTap({
      freq: 200,
      endFreq: 82,
      duration: 0.072,
      bodyGain: 0.65,
      clickFreq: 1200,
      clickGain: 0.4,
    });
  } catch {
    // Ignore audio errors on restricted devices
  }
}
