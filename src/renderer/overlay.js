const api = window.deadlockAchievements;
const toastRoot = document.getElementById('toastRoot');

const queue = [];
let isShowing = false;

function playUnlockChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, type: 'sine', start: 0, dur: 0.22 },
      { freq: 880.0, type: 'triangle', start: 0.09, dur: 0.42 }
    ];

    notes.forEach(({ freq, type, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.09, now + start + 0.02);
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

function showNextToast() {
  if (isShowing || queue.length === 0) return;
  isShowing = true;

  const { achievement, soundEnabled } = queue.shift();
  if (soundEnabled) {
    playUnlockChime();
  }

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
  }, 4200);
}

api.onShowToast((payload) => {
  if (!payload || !payload.achievement) return;
  queue.push(payload);
  showNextToast();
});
