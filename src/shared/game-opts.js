import { cleanRaces } from './results.js';

// Race settings of a room (the TV lobby's options). The TV reports them to its room; the admin page can
// change them per room. Shared by the TV, the Worker and the admin page so all three agree on what is valid.
export const GAME_OPTS = {
  mode: { label: 'Mode', values: { single: 'Single race', trial: 'Time trial', classic: 'Classic Cup', wild: 'Wild Cup', street: 'Street Cup', tour: 'Grand Tour', custom: 'Custom cup' } },
  track: { label: 'Track', values: { meadow: 'Meadow GP', dunes: 'Sunset Dunes', alpine: 'Alpine Twist', woods: 'Autumn Woods', volcano: 'Volcano Ridge', lagoon: 'Lagoon Coast', city: 'City Circuit', snow: 'Snow Peak' } },
  laps: { label: 'Laps', values: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, number: true },
  difficulty: { label: 'CPU', values: { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert', off: 'Off (players only)' } },
  items: { label: 'Items', values: { on: 'On', off: 'Off' } },
  weather: { label: 'Weather', values: { day: 'Day', sunset: 'Sunset', night: 'Night', rain: 'Rain', random: 'Random' } },
  ghost: { label: 'Ghost', values: { on: 'On', off: 'Off' } },
  direct: { label: 'Direct connection', values: { on: 'On', off: 'Off' } }, // admin page only: phones talk straight to the TV when they can
  grace: { label: 'Time left after the winner', values: { 10: '10 s', 20: '20 s', 30: '30 s', 60: '60 s' }, number: true }, // admin page only
  catchUp: { label: 'Catch-up', values: { off: 'Off', on: 'On' } },
  equal: { label: 'Equal karts', values: { off: 'Off', on: 'On' } }, // on: every kart drives the same, without special abilities
  sound: { label: 'Sound', values: { on: 'On', off: 'Off' } },
  split: { label: '2 players', values: { side: 'Side by side', stacked: 'Stacked' } },
  quality: { label: 'Graphics', values: { auto: 'Auto', high: 'High', low: 'Low (faster)' } },
};

/** Keeps only known settings with allowed values. */
export function cleanGameOpts(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  for (const [k, def] of Object.entries(GAME_OPTS)) {
    if (o[k] === undefined || !Object.hasOwn(def.values, String(o[k]))) continue;
    out[k] = def.number ? Number(o[k]) : String(o[k]);
  }
  const races = cleanRaces(o.races); // custom cup: track ids in the order they are played
  if (races) out.races = races;
  return out;
}
