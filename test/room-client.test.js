import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomClient } from '../src/tv/room-client.js';

test('TV ignores stale/duplicate input and smooths steering over ~100 ms', () => {
  const rc = new RoomClient();
  rc.onMessage(JSON.stringify(['join', 0, 'Ana', '#ff0000', false]));
  rc.onMessage(JSON.stringify(['i', 0, 5, 32, 1]));
  rc.onMessage(JSON.stringify(['i', 0, 4, -32, 0])); // older seq
  rc.onMessage(JSON.stringify(['i', 0, 5, -32, 0])); // duplicate seq
  assert.equal(rc.players[0].input.seq, 5);
  assert.equal(rc.players[0].input.buttons, 1);
  const inp = rc.players[0].input;
  assert.equal(inp.steerTarget, 1);
  assert.ok(Math.abs(rc.steerValue(0, inp.steerT0 + 50) - 0.5) < 1e-9);
  assert.equal(rc.steerValue(0, inp.steerT0 + 150), 1);
});

test('TV resets seq tracking for a slot when the phone (re)joins', () => {
  const rc = new RoomClient();
  rc.onMessage(JSON.stringify(['join', 1, 'B', '#00ff00', false]));
  rc.onMessage(JSON.stringify(['i', 1, 50, 0, 0]));
  rc.onMessage(JSON.stringify(['leave', 1, 'closed']));
  assert.equal(rc.buttons(1), 0);
  rc.onMessage(JSON.stringify(['join', 1, 'B', '#00ff00', true]));
  rc.onMessage(JSON.stringify(['i', 1, 1, 10, 1])); // refreshed page restarts at seq 1
  assert.equal(rc.players[1].input.seq, 1);
  assert.equal(rc.buttons(1), 1);
});
