// Waiting alert: when a session starts waiting for you, play a short chime, show a
// desktop notification and put the count in the tab title. Off until you turn it
// on with the bell button (browsers only allow sound and notifications after a click).
// Everything stays in this browser tab; nothing is sent anywhere.

const KEY = 'clawd-village.alerts';

// Ids of sessions that are waiting now but were not last time. Pure, for tests.
export function newlyWaiting(prevIds, sessions) {
  return sessions.filter((s) => s.state === 'waiting' && !prevIds.has(s.id));
}

export function titleFor(count) {
  return count > 0 ? `(${count}) Clawd Village` : 'Clawd Village';
}

export class Alerts {
  // button: the bell; onPick(sessionId): called when you click a notification.
  constructor(button, onPick) {
    this.button = button;
    this.onPick = onPick;
    this.prev = null; // null until the first update, so open sessions don't alert on load
    this.audio = null;
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    this.on = saved === 'on';
    button.addEventListener('click', () => this.toggle());
    // After a reload the browser keeps sound locked until you click the page once.
    window.addEventListener('pointerdown', () => { if (this.on) this.unlockAudio(); }, { once: true });
    this.render();
  }

  async toggle() {
    this.on = !this.on;
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch {}
    this.render(); // show the new state now, not after the permission prompt
    if (this.on) {
      this.unlockAudio();
      this.chime(0.08); // a quiet test, so you know what it sounds like
      if ('Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch {}
        this.render(); // the tooltip depends on the answer
      }
    }
  }

  render() {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    this.button.classList.toggle('btn--alert-on', this.on);
    this.button.setAttribute('aria-pressed', String(this.on));
    this.button.querySelector('.btn__long').textContent = this.on ? 'Alerts on' : 'Alerts off';
    let tip = this.on
      ? 'Chime and notify when a Clawd starts waiting for you. Click to turn off.'
      : 'Click to get a chime and a notification when a Clawd starts waiting for you.';
    if (this.on && perm === 'denied') tip += ' Notifications are blocked for this page, so only the chime and tab title work.';
    this.button.title = tip;
  }

  update(sessions) {
    const waiting = sessions.filter((s) => s.state === 'waiting');
    document.title = titleFor(waiting.length);
    const fresh = this.prev ? newlyWaiting(this.prev, sessions) : [];
    this.prev = new Set(waiting.map((s) => s.id));
    if (!this.on || !fresh.length) return;
    this.chime(0.15);
    for (const s of fresh) this.notify(s);
  }

  notify(s) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const where = s.place ? s.place.building : '';
    try {
      const n = new Notification('A Clawd needs you', {
        body: `${s.title || 'A session'}${where ? ` · ${where}` : ''}\n${s.bubble || 'Waiting for you'}`,
        tag: `clawd-${s.id}`, // one notification per session, replaced not stacked
        silent: true, // the chime plays instead
      });
      n.onclick = () => { window.focus(); this.onPick(s.id); n.close(); };
    } catch {}
  }

  unlockAudio() {
    if (this.audio) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    try { if (Ctx) this.audio = new Ctx(); } catch {} // no sound, but title and notifications still work
  }

  // Two soft rising notes.
  chime(volume) {
    const ctx = this.audio;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime;
    [[659.25, 0], [880, 0.16]].forEach(([freq, at]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + at);
      gain.gain.linearRampToValueAtTime(volume, t0 + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + 0.5);
    });
  }
}
