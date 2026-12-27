// Phone-side send policy. Shared by the real controller and the Node simulator so that the
// budget measurement uses exactly the same rules as real phones.
//
// Rules:
//  - Buttons are sent immediately on press and release, together with the current steering value.
//  - Steering is sent at most `steerHz` times per second, only when it moved by >= `steerThreshold`
//    quantised steps (or returned to exactly centre / full lock).
//  - A token bucket refilled at `steerHz` caps ALL messages from this phone (buttons included) at
//    about steerHz per second on average. Buttons may borrow (go into debt) so they are never delayed;
//    steering then waits until the bucket is positive again.
//  - Heartbeat: if nothing was sent for heartbeatMs, send the text "ping" (the room answers "pong"
//    automatically without waking up).
//  - Every input message has a sequence number. Every ~10th message carries the last measured RTT.
//  - Direct connection (shared/direct.js): while it is up, input goes there instead, every tick after a change,
//    with the latest button changes repeated. The room then only gets heartbeats. When it drops, the room gets
//    the current state at once, plus any button change the TV hasn't confirmed.
import { NET_CONST } from './config.js';
import { DIRECT } from './direct.js';

const HALF = NET_CONST.steerLevels / 2;

export function quantiseSteer(v) {
  const c = Math.max(-1, Math.min(1, v || 0));
  return Math.round(c * HALF);
}

export class InputSender {
  constructor({ net, send, now = () => performance.now() }) {
    this.net = net;
    this.send = send;           // (string) => void
    this.now = now;
    this.seq = 0;
    this.steer = 0;             // current quantised value
    this.sentSteer = 0;         // last value the TV knows about
    this.buttons = 0;
    this.tokens = NET_CONST.bucketBurst;
    this.lastRefill = now();
    this.lastSteerSend = -1e9;
    this.nextSteerAt = -1e9;
    this.lastAnySend = now();
    this.sentAt = new Map();    // seq -> send time (for RTT)
    this.rtt = 0;
    this.rttSmoothed = 0;
    this.direct = null;         // (string) => void while the direct connection is up
    this.changedAt = -1e9;      // last change of steering or buttons
    this.lastDirect = -1e9;
    this.history = [];          // recent button changes: [seq, buttons, time]
    this.acked = 0;             // newest seq the TV confirmed
    this.counter = { msgs: 0, steer: 0, buttons: 0, pings: 0 };
  }

  setNet(net) { this.net = net; }

  setDirect(send) {
    if (!!send === !!this.direct) return;
    this.direct = send;
    if (send) { this.changedAt = this.now(); return; }
    // Back to the room: repeat what may have been lost, then the current state
    const now = this.now(), current = this.buttons;
    for (const [seq, mask, t] of this.history) if (seq > this.acked && now - t < DIRECT.historyMs && mask !== current) { this.buttons = mask; this.emit('buttons'); }
    this.buttons = current;
    this.emit('buttons');
  }

  sendDirect(t) {
    this.seq++;
    this.history = this.history.filter((h) => t - h[2] < DIRECT.historyMs).slice(-8);
    this.sentAt.set(this.seq, t);
    if (this.sentAt.size > 64) this.sentAt.delete(this.sentAt.keys().next().value);
    this.sentSteer = this.steer;
    this.lastDirect = t;
    const msg = ['i', this.seq, this.steer, this.buttons];
    if (this.history.length) msg.push(this.history.map((h) => [h[0], h[1]]));
    this.direct(JSON.stringify(msg));
  }

  refill(t) {
    const dt = (t - this.lastRefill) / 1000;
    this.lastRefill = t;
    this.tokens = Math.min(NET_CONST.bucketBurst, this.tokens + dt * this.net.steerHz);
  }

  emit(kind) {
    const t = this.now();
    this.refill(t);
    this.tokens -= 1;
    this.seq++;
    const msg = ['i', this.seq, this.steer, this.buttons];
    if (this.rttSmoothed && this.seq % 10 === 0) msg.push(Math.round(this.rttSmoothed));
    this.sentAt.set(this.seq, t);
    if (this.sentAt.size > 64) this.sentAt.delete(this.sentAt.keys().next().value);
    this.sentSteer = this.steer;
    this.lastAnySend = t;
    this.counter.msgs++;
    this.counter[kind]++;
    this.send(JSON.stringify(msg));
  }

  setSteer(value) { this.steer = quantiseSteer(value); }

  setButtons(mask) {
    if (mask === this.buttons) return;
    this.buttons = mask;
    const t = this.now();
    this.history.push([this.seq + 1, mask, t]); // the number of the message that will carry it first
    if (this.history.length > 16) this.history.shift();
    if (this.direct) { this.changedAt = t; this.sendDirect(t); return; }
    if (this.tokens > -NET_CONST.bucketDebt) this.emit('buttons');
    else { // extreme button mashing: still never drop a state change, but defer by one tick
      this.pendingButtons = true;
    }
  }

  /** Call often (e.g. every animation frame or every 20 ms). */
  tick() {
    const t = this.now();
    this.refill(t);
    if (this.direct) {
      this.pendingButtons = false;
      if (this.steer !== this.sentSteer) this.changedAt = t;
      if (t - this.changedAt < DIRECT.burstMs || t - this.lastDirect >= DIRECT.idleMs) this.sendDirect(t);
      this.heartbeat(t);
      return;
    }
    if (this.pendingButtons && this.tokens > -NET_CONST.bucketDebt) { this.pendingButtons = false; this.emit('buttons'); return; }
    const diff = Math.abs(this.steer - this.sentSteer);
    const important = this.steer !== this.sentSteer && (this.steer === 0 || Math.abs(this.steer) === HALF);
    if ((diff >= this.net.steerThreshold || important) &&
        t >= this.nextSteerAt && this.tokens >= 1) {
      // Keep to the exact rate on average even though ticks come every 20 ms (e.g. 23.5 Hz, not 16.7):
      // the next slot follows the previous one, unless we were idle (then it starts from now, no burst).
      const gap = 1000 / this.net.steerHz;
      this.nextSteerAt = t - this.nextSteerAt > gap ? t + gap : this.nextSteerAt + gap;
      this.lastSteerSend = t;
      this.emit('steer');
      return;
    }
    this.heartbeat(t);
  }

  heartbeat(t) {
    if (t - this.lastAnySend >= NET_CONST.heartbeatMs) {
      this.lastAnySend = t;
      this.counter.msgs++;
      this.counter.pings++;
      this.send('ping');
    }
  }

  /** The TV broadcast tells us the last seq it got from us and how long it held it before broadcasting. */
  onAck(ackSeq, heldMs) {
    if (ackSeq > this.acked) this.acked = ackSeq;
    const sent = this.sentAt.get(ackSeq);
    if (sent === undefined) return;
    this.sentAt.delete(ackSeq);
    const rtt = this.now() - sent - (heldMs || 0);
    if (rtt <= 0 || rtt > 10000) return;
    this.rtt = rtt;
    this.rttSmoothed = this.rttSmoothed ? this.rttSmoothed * 0.8 + rtt * 0.2 : rtt;
  }

  /** Reset per-connection state (after a reconnect the TV resets its seq tracking for our slot). */
  resetConnection() {
    this.sentAt.clear();
    this.sentSteer = -999; // force the current steering to be sent soon
    this.lastAnySend = this.now();
  }
}
