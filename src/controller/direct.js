// Phone side of the direct connection to the TV (see shared/direct.js).
import { DIRECT, RTC_CONFIG, gathered } from '../shared/direct.js';

export class DirectLink {
  /** signal(data): send to the TV through the room. onMessage(m): a message from the TV. onChange(up). */
  constructor({ signal, onMessage, onChange }) {
    Object.assign(this, { signal, onMessage, onChange });
    this.pc = this.dc = null;
    this.up = false; this.lastRx = 0; this.id = ''; this.tries = 0; this.retryAt = Infinity;
  }

  /** Offers the TV a new connection. Safe to call again at any time. */
  async start() {
    this.close();
    if (!window.RTCPeerConnection) return;
    const id = this.id = Math.random().toString(36).slice(2, 12);
    this.retryAt = performance.now() + DIRECT.gatherMs + DIRECT.retryMs[Math.min(this.tries++, DIRECT.retryMs.length - 1)] + 2000;
    try {
      const pc = this.pc = new RTCPeerConnection(RTC_CONFIG);
      const dc = this.dc = pc.createDataChannel('kart', { ordered: false, maxRetransmits: 0 });
      dc.onmessage = (e) => {
        if (this.dc !== dc) return;
        this.lastRx = performance.now();
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (!this.up) this.set(true);
        this.onMessage(m);
      };
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (this.id === id && this.pc) this.signal({ id, sdp: pc.localDescription.sdp });
    } catch { if (this.id === id) this.close(); }
  }

  async answer(d) {
    if (!this.pc || d?.id !== this.id || this.pc.signalingState !== 'have-local-offer') return;
    try { await this.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); } catch { /* the retry makes a new offer */ }
  }

  set(up) {
    this.up = up;
    if (up) this.tries = 0;
    else this.retryAt = performance.now() + DIRECT.retryMs[0]; // it may come back by itself first
    this.onChange(up);
  }

  /** Call often. Notices when the TV has gone quiet, and tries again now and then. */
  check() {
    const now = performance.now();
    if (this.up && now - this.lastRx > DIRECT.quietMs) this.set(false);
    if (!this.up && now > this.retryAt) this.start();
  }

  /** The TV must not be offered anything until start() is called (e.g. switched off, or we left). */
  stop() { this.close(); this.retryAt = Infinity; }

  close() {
    const pc = this.pc;
    this.pc = this.dc = null; this.id = '';
    try { pc?.close(); } catch {}
    if (this.up) { this.up = false; this.onChange(false); }
  }

  send(str) {
    if (this.dc?.readyState !== 'open' || this.dc.bufferedAmount > 4000) return;
    try { this.dc.send(str); } catch {}
  }
}
