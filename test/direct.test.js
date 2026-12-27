import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InputSender } from '../src/shared/input-sender.js';
import { cleanInput, cleanSignal } from '../src/shared/direct.js';
import { BTN, DEFAULT_NET } from '../src/shared/config.js';
import { RoomClient } from '../src/tv/room-client.js';

function setup() {
  let t = 1000;
  const room = [], direct = [], s = new InputSender({ net: DEFAULT_NET, send: (m) => room.push(m), now: () => t });
  s.setDirect((m) => direct.push(JSON.parse(m)));
  return { s, room, direct, run: (ms, f) => { for (let e = t + ms; t < e; t += 20) { f?.(); s.tick(); } } };
}

test('direct: input skips the room, which only gets heartbeats', () => {
  const { s, room, direct, run } = setup();
  let k = 0; run(4000, () => s.setSteer(Math.sin(k++ / 5)));
  assert.ok(direct.length > 180, `${direct.length}`); // about 50 per second
  assert.ok(room.every((m) => m === 'ping') && room.length <= 3);
  direct.length = 0; s.setSteer(0); run(400); direct.length = 0; run(2000);
  assert.ok(direct.length >= 15 && direct.length <= 22, `idle: ${direct.length}`); // about 10 per second
});

test('direct: a short press survives a lost packet, once', () => {
  const { s, direct, run } = setup(), rc = new RoomClient(), seen = [];
  rc.onMessage(JSON.stringify(['join', 0, 'A', '#ff0000', false]));
  rc.state = 'racing';
  rc.addEventListener('buttons', (e) => seen.push(e.detail.buttons));
  run(200);
  s.setButtons(BTN.ACCEL | BTN.ITEM); s.setButtons(BTN.ACCEL); // both packets get lost
  const lost = direct.length; run(300);
  for (const m of direct.slice(lost)) { const i = cleanInput(m, true); rc.input(0, i.seq, i.steer, i.buttons, i.history); }
  assert.deepEqual(seen, [BTN.ACCEL | BTN.ITEM, BTN.ACCEL]);
});

test('direct: when it drops, the room gets unconfirmed presses and the current state', () => {
  const { s, room, run } = setup();
  s.setButtons(1); run(100); s.onAck(s.seq, 0); room.length = 0;
  s.setButtons(1 | BTN.ITEM); s.setButtons(1); s.setSteer(1);
  s.setDirect(null);
  assert.deepEqual(room.map((m) => JSON.parse(m).slice(2, 4)), [[32, 1 | BTN.ITEM], [32, 1]]);
});

test('direct: late messages from the other route are ignored, smoothing fits the route', () => {
  const rc = new RoomClient();
  rc.onMessage(JSON.stringify(['join', 0, 'A', '#ff0000', false]));
  rc.input(0, 10, 32, 1, []);
  rc.onMessage(JSON.stringify(['i', 0, 9, -32, 0]));
  assert.equal(rc.buttons(0), 1);
  assert.equal(rc.steerValue(0, rc.players[0].input.steerT0 + 40), 1);
  rc.players[0].input.steerT0 -= 200;
  rc.onMessage(JSON.stringify(['i', 0, 11, 0, 1]));
  assert.ok(rc.steerValue(0, rc.players[0].input.steerT0 + 40) > 0.5);
});

test('direct: the TV checks input itself, the room checks offers', () => {
  assert.equal(cleanInput(['x', 1, 0, 0], true), null);
  assert.equal(cleanInput(['i', 'a', 0, 0], true), null);
  assert.deepEqual(cleanInput(['i', 5, 999, 255, [[4, 255], [9, 1], 'x']], false), { seq: 5, steer: 32, buttons: 23, history: [[4, 23]] });
  assert.equal(cleanSignal({ id: 1, sdp: 'hello' }), null);
  assert.equal(cleanSignal({ sdp: 'v=0' + 'x'.repeat(9000) }), null);
  assert.deepEqual(cleanSignal({ id: 'a', sdp: 'v=0\r\n', more: 1 }), { id: 'a', sdp: 'v=0\r\n' });
});
