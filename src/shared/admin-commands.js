// Race control from the admin page: what the TV can be told to do, and in which room state it makes sense.
import { TRACK_INFO, MAX_RACES } from './results.js';
import { GAME_OPTS } from './game-opts.js';

export const TV_COMMANDS = {
  start: ['lobby'],
  pause: ['racing'], resume: ['racing'], restart: ['racing'],
  reset: ['racing'],              // put one player's kart back on the road
  again: ['results'],             // the same race again, or the next race of a cup
  lobby: ['racing', 'results'],
  say: ['lobby', 'racing', 'results'], // show a message on the TV
};

/** What the TV says about the race it starts: {track, laps, weather, race, races, cup}. Only valid values are kept. */
export function cleanRaceInfo(i) {
  if (!i || !Object.hasOwn(TRACK_INFO, i.track)) return null;
  const n = (v, max) => Math.max(1, Math.min(max, Number(v) | 0));
  const out = { track: i.track, laps: n(i.laps, 9), weather: Object.hasOwn(GAME_OPTS.weather.values, i.weather) ? i.weather : 'day' };
  if (i.races) { out.races = n(i.races, MAX_RACES); out.race = n(i.race, out.races); out.cup = String(i.cup || 'Cup').slice(0, 30); }
  return out;
}
