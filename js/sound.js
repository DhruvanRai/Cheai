// Tactile offline Web Audio API chess move sounds (zero external assets).

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone({ freq, endFreq, duration, gain, type = 'triangle' }) {
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq && endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.01);
}

export function playMoveSound({ isCapture = false, isCheck = false, isCastle = false } = {}) {
  try {
    if (isCheck) {
      playTone({ freq: 520, endFreq: 310, duration: 0.095, gain: 0.075, type: 'triangle' });
      return;
    }
    if (isCapture) {
      playTone({ freq: 240, endFreq: 85, duration: 0.075, gain: 0.095, type: 'sine' });
      return;
    }
    if (isCastle) {
      playTone({ freq: 190, endFreq: 110, duration: 0.055, gain: 0.065, type: 'triangle' });
      setTimeout(() => {
        playTone({ freq: 215, endFreq: 120, duration: 0.055, gain: 0.065, type: 'triangle' });
      }, 65);
      return;
    }
    playTone({ freq: 185, endFreq: 95, duration: 0.05, gain: 0.065, type: 'triangle' });
  } catch {
    // Ignore audio errors on restricted devices
  }
}
