// TV side of the direct connections to the phones (see shared/direct.js). One per player place.
import { DIRECT, RTC_CONFIG, cleanInput, gathered } from '../shared/direct.js';

export class DirectHub {
  /** signal(slot, data): send to that phone through the room. onInput(slot, input). racing(): is a race running? */
  constructor({ signal, onInput, racing }) {
    Object.assign(this, { signal, onInput, racing });
    this.peers = [];
    this.on = true;
    this.n = 0;
  }

  async offer(slot, d) {
    this.close(slot);
    if (!this.on || !globalThis.RTCPeerConnection || !d) return;
    const peer = this.peers[slot] = { pc: null, dc: null, lastRx: -1e9 };
    try {
      const pc = peer.pc = new RTCPeerConnection(RTC_CONFIG);
      pc.ondatachannel = ({ channel }) => {
        peer.dc = channel;
        channel.onmessage = (e) => {
          if (this.peers[slot] !== peer || typeof e.data !== 'string' || e.data.length > 400) return;
          let m; try { m = JSON.parse(e.data); } catch { return; }
          const input = cleanInput(m, this.racing());
          if (!input) return;
          peer.lastRx = performance.now();
          this.onInput(slot, input);
        };
      };
      await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (this.peers[slot] === peer) this.signal(slot, { id: d.id, sdp: pc.localDescription.sdp });
    } catch { if (this.peers[slot] === peer) this.close(slot); }
  }

  /** Is this phone steering over the direct connection right now? */
  live(slot) { const p = this.peers[slot]; return !!p?.dc && p.dc.readyState === 'open' && performance.now() - p.lastRx < DIRECT.quietMs; }

  /** The same update for every phone with an open channel. Numbered, because packets can overtake each other. */
  broadcast(b) {
    let str = '';
    for (const p of this.peers) {
      if (p?.dc?.readyState !== 'open' || p.dc.bufferedAmount > 8000) continue;
      str ||= JSON.stringify(['b', b, ++this.n]);
      try { p.dc.send(str); } catch {}
    }
  }

  open() { return this.peers.some((p) => p?.dc?.readyState === 'open'); }

  close(slot) { const p = this.peers[slot]; this.peers[slot] = null; try { p?.pc?.close(); } catch {} }

  /** The "Direct connection" setting. */
  enable(on) { this.on = on; if (!on) this.peers.forEach((_, i) => this.close(i)); }
}
