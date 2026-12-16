(() => {
  let sfxCtx = null;
  let lastTypeTickMs = 0;
  let volumeGetter = () => 0.8;

  function setVolumeGetter(fn) {
    if (typeof fn === 'function') {
      volumeGetter = fn;
    }
  }

  function getSfxContext() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!sfxCtx || sfxCtx.state === 'closed') {
        sfxCtx = new AudioCtx();
      }
      if (sfxCtx.state === 'suspended') {
        sfxCtx.resume().catch(() => {});
      }
      return sfxCtx;
    } catch {
      return null;
    }
  }

  function playMechanicalClick(pitch = 1900, duration = 0.022, level = 0.25) {
    const vol = Math.max(0, Math.min(1, Number(volumeGetter() || 0)));
    if (vol <= 0) return;
    const ctx = getSfxContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const sampleCount = Math.max(64, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-i / sampleCount) * 6);
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(pitch, now);
      filter.Q.setValueAtTime(2.2, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.001, level * vol), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);

      const thump = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(135, now);
      thump.frequency.exponentialRampToValueAtTime(55, now + 0.018);
      thumpGain.gain.setValueAtTime(Math.max(0.001, level * 0.45 * vol), now);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
      thump.connect(thumpGain);
      thumpGain.connect(ctx.destination);
      thump.start(now);
      thump.stop(now + 0.022);
    } catch {}
  }

  function playRelayClunk() {
    playMechanicalClick(1450, 0.028, 0.3);
    setTimeout(() => playMechanicalClick(2200, 0.016, 0.16), 24);
  }

  function playTypeTick() {
    const nowMs = performance.now();
    if (nowMs - lastTypeTickMs < 45) return;
    lastTypeTickMs = nowMs;
    playMechanicalClick(2400, 0.012, 0.12);
  }

  window.deadlockSfx = {
    setVolumeGetter,
    playMechanicalClick,
    playRelayClunk,
    playTypeTick
  };
})();
