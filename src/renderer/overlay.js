const api = window.deadlockAchievements;
const toastRoot = document.getElementById('toastRoot');

const queue = [];
let isShowing = false;

function playUnlockChime(volume = 0.8) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const safeVol = Math.max(0, Math.min(1, Number(volume ?? 0.8)));
    if (safeVol <= 0) return;
    const peakGain = Math.max(0.001, 0.12 * safeVol);

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, type: 'triangle', start: 0, dur: 0.28, mult: 1.0 },
      { freq: 783.99, type: 'sine', start: 0.08, dur: 0.48, mult: 0.9 },
      { freq: 1567.98, type: 'sine', start: 0.08, dur: 0.25, mult: 0.35 }
    ];

    notes.forEach(({ freq, type, start, dur, mult }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain * mult), now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });

    setTimeout(() => ctx.close().catch(() => {}), 900);
  } catch {
  }
}

function playUnlockSound({ soundEnabled, soundVolume, customSoundUrl }) {
  if (!soundEnabled) return;
  const safeVol = Math.max(0, Math.min(1, Number(soundVolume ?? 0.8)));
  if (safeVol <= 0) return;

  if (customSoundUrl) {
    try {
      const audio = new Audio(customSoundUrl);
      audio.volume = safeVol;
      audio.play().catch(() => playUnlockChime(safeVol));
      return;
    } catch {
    }
  }
  playUnlockChime(safeVol);
}

function showNextToast() {
  if (isShowing || queue.length === 0) return;
  isShowing = true;

  const { achievement, soundEnabled, soundVolume, toastDurationMs, customSoundUrl } = queue.shift();
  playUnlockSound({ soundEnabled, soundVolume, customSoundUrl });
  const durationMs = Math.max(1500, Number(toastDurationMs || 4200));

  const iconHtml = achievement.resolvedIconUrl
    ? `<img src="${achievement.resolvedIconUrl}" alt="" />`
    : `<span>${achievement.icon || 'ACH'}</span>`;

  const card = document.createElement('div');
  card.className = 'toast-card';
  card.innerHTML = `
    <div class="toast-icon">${iconHtml}</div>
    <div class="toast-body">
      <div class="toast-kicker">Achievement unlocked</div>
      <div class="toast-title">${achievement.title}</div>
      <div class="toast-desc">${achievement.description}</div>
    </div>
  `;

  toastRoot.innerHTML = '';
  toastRoot.appendChild(card);

  setTimeout(() => {
    card.classList.add('closing');
    setTimeout(() => {
      toastRoot.innerHTML = '';
      isShowing = false;
      if (queue.length > 0) {
        showNextToast();
      } else {
        api.notifyOverlayIdle();
      }
    }, 320);
  }, durationMs);
}

api.onShowToast((payload) => {
  if (!payload || !payload.achievement) return;
  queue.push(payload);
  showNextToast();
});
