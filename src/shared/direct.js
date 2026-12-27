// Direct connection (WebRTC data channel) between a phone and the TV, next to the room's WebSocket.
//
// The room only introduces the two: the phone sends one offer, the TV one answer. From then on steering,
// buttons and the TV's updates travel straight between them, usually over the same Wi-Fi, which is quicker
// and uses none of the free plan's messages. There is no TURN relay (that costs money): where a direct
// connection isn't possible, or whenever it goes quiet, everything runs over the room as before.
//
// The channel is unordered and never resends, because for steering an old message is worth nothing. A lost
// packet is made good by the next one 20 ms later, and every packet repeats the latest button changes.
import { BTN, NET_CONST } from './config.js';

export const RTC_CONFIG = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] }; // free; only tells each side its own address
export const DIRECT = {
  quietMs: 600,        // nothing received for this long: use the room
  tvHz: 20,            // TV -> phones over the direct connection
  roomTvHz: 1,         // TV -> room while every phone is direct (keeps the admin page live)
  idleMs: 100,         // phone: at least this often, also when nothing changes
  burstMs: 200,        // phone: every 20 ms for this long after a change
  historyMs: 1000,     // button changes are repeated for this long
  gatherMs: 1200,      // longest wait for the addresses to put in the offer or answer
  retryMs: [3000, 8000, 20000, 60000],
  maxSdp: 8000,
};

/** Waits until the connection knows its addresses, so that offer and answer are one message each. */
export function gathered(pc, ms = DIRECT.gatherMs) {
  return new Promise((done) => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
  });
}

/** The room only passes on offers and answers that look like one. */
export function cleanSignal(d) {
  if (!d || typeof d.sdp !== 'string' || !d.sdp.startsWith('v=0') || d.sdp.length > DIRECT.maxSdp) return null;
  return { id: String(d.id ?? '').slice(0, 24), sdp: d.sdp };
}

const ALL = BTN.ACCEL | BTN.BRAKE | BTN.DRIFT | BTN.ITEM | BTN.PAUSE | BTN.RESET;

/** A phone's direct input message, checked like the room does: ['i', seq, steer, buttons, [[seq, buttons], ...]] or null. */
export function cleanInput(m, racing) {
  if (!Array.isArray(m) || m[0] !== 'i' || !Number.isSafeInteger(m[1]) || m[1] < 1) return null;
  const half = NET_CONST.steerLevels / 2, mask = racing ? ALL : ALL & ~(BTN.ITEM | BTN.RESET);
  const history = (Array.isArray(m[4]) ? m[4].slice(-8) : []).filter((h) => Array.isArray(h) && Number.isSafeInteger(h[0]) && h[0] <= m[1]).map((h) => [h[0], (h[1] | 0) & mask]);
  return { seq: m[1], steer: Math.max(-half, Math.min(half, m[2] | 0)), buttons: (m[3] | 0) & mask, history };
}
