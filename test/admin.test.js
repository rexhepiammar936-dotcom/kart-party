import test from 'node:test';
import assert from 'node:assert/strict';
import { TV_COMMANDS, cleanRaceInfo } from '../src/shared/admin-commands.js';
import { cleanGameOpts } from '../src/shared/game-opts.js';
import { RaceLogic } from '../src/game/race-logic.js';
import { TrackPath, TRACKS } from '../src/game/track.js';

test('race info from a TV: only valid values are kept', () => {
  assert.equal(cleanRaceInfo(null), null);
  assert.equal(cleanRaceInfo({ track: '<b>' }), null);
  assert.deepEqual(cleanRaceInfo({ track: 'city', laps: 99, weather: 'x' }), { track: 'city', laps: 9, weather: 'day' });
  assert.deepEqual(cleanRaceInfo({ track: 'snow', laps: 3, weather: 'rain', race: 9, races: 3, cup: 'Wild Cup' }), { track: 'snow', laps: 3, weather: 'rain', races: 3, race: 3, cup: 'Wild Cup' });
});

test('race control only offers commands for the state they fit', () => {
  assert.deepEqual(TV_COMMANDS.start, ['lobby']);
  assert.ok(!TV_COMMANDS.pause.includes('results') && !TV_COMMANDS.again.includes('racing'));
});

test('time left after the winner is a setting', () => {
  assert.deepEqual(cleanGameOpts({ grace: '30' }), { grace: 30 });
  assert.deepEqual(cleanGameOpts({ grace: 5 }), {});
  const r = new RaceLogic(new TrackPath(TRACKS.meadow), { humans: new Set([0]), grace: 10 });
  r.state = 'racing'; r.time = 50; r.firstFinish = 46;
  assert.equal(r.endsIn, 6);
  assert.equal(new RaceLogic(new TrackPath(TRACKS.meadow), { humans: new Set([0]) }).grace, 20);
});
