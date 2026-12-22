// Весь звук синтезируется на месте: ветер, пар, гудок, музыкальная шкатулка.
export function makeSound() {
  let ac, out, rev, wind, windF, on = false, next = 0, timer;
  const noiseBuf = () => { const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { l = l * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = l; } return b; };
  let nb;
  function init() {
    ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0; out.connect(ac.destination); nb = noiseBuf();
    rev = ac.createConvolver(); const ir = ac.createBuffer(2, ac.sampleRate * 3.2, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; } rev.buffer = ir; const rg = ac.createGain(); rg.gain.value = 0.32; rev.connect(rg).connect(out);
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; windF = ac.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 320; windF.Q.value = 0.8; wind = ac.createGain(); wind.gain.value = 0.05; s.connect(windF).connect(wind).connect(out); s.start();
  }
  const env = (t, peak, a, d) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); return g; };
  const note = (f, t, v) => { for (const [k, q, d] of [[1, 1, 2.6], [2.997, 0.22, 0.9], [5.42, 0.07, 0.35]]) { const o = ac.createOscillator(); o.frequency.value = f * k; const g = env(t, v * q, 0.004, d); o.connect(g); g.connect(out); g.connect(rev); o.start(t); o.stop(t + d + 0.1); } };
  // редкие ноты по пентатонике ре мажор
  const SC = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880]; let pos = 4;
  function music() { if (!on) return; while (next < ac.currentTime + 1.2) { pos = Math.max(0, Math.min(8, pos + Math.round((Math.random() - 0.5) * 5))); if (Math.random() < 0.74) note(SC[pos], next, 0.045 + Math.random() * 0.025); if (Math.random() < 0.2) note(SC[Math.max(0, pos - 3)] / 2, next, 0.05); next += Math.random() < 0.18 ? 1.5 : 0.5; } }
  return {
    toggle() { if (!ac) init(); on = !on; ac.resume(); out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, 0.35); clearInterval(timer); if (on) { next = ac.currentTime + 0.4; timer = setInterval(music, 300); } return on; },
    air(w) { if (!on) return; const t = ac.currentTime; wind.gain.setTargetAtTime(0.05 + w * 0.34 + 0.02 * Math.sin(t * 0.7), t, 0.5); windF.frequency.setTargetAtTime(260 + w * 380 + 90 * Math.sin(t * 0.43) + 60 * Math.sin(t * 1.1), t, 0.4); },
    chuff(v, near) { if (!on || near <= 0) return; const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = nb; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620 + Math.random() * 160; f.Q.value = 0.7; const g = env(t, 0.24 * near * (0.45 + 0.55 * v), 0.015, 0.17); s.connect(f).connect(g).connect(out); g.connect(rev); s.start(t, Math.random()); s.stop(t + 0.3); },
    whistle(k) { if (!on) return; const t = ac.currentTime; for (const f of [392, 466.2, 587.3]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * 0.94, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.14); o.frequency.setValueAtTime(f, t + 0.9); o.frequency.exponentialRampToValueAtTime(f * 0.95, t + 1.25); const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07 * k, t + 0.08); g.gain.setValueAtTime(0.07 * k, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3); o.connect(g); g.connect(out); g.connect(rev); o.start(t); o.stop(t + 1.4); } },
    tick() { if (on) note(880, ac.currentTime, 0.05); },
  };
}
