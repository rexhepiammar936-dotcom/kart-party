// npm run dev: rebuild the site on change (Vite) and run the Worker + Durable Objects locally (wrangler dev).
import { spawn, spawnSync } from 'node:child_process';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const opts = { stdio: 'inherit', shell: process.platform === 'win32' };
const extra = process.argv.slice(2); // e.g. npm run dev -- --ip 0.0.0.0
spawnSync(npx, ['vite', 'build'], opts);
const vite = spawn(npx, ['vite', 'build', '--watch', '--mode', 'development'], opts);
const wrangler = spawn(npx, ['wrangler', 'dev', ...extra], opts);
const stop = () => { vite.kill(); wrangler.kill(); process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
wrangler.on('exit', stop);
