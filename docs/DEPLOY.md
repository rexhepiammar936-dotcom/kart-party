# Development and deployment

Everything runs on one Cloudflare account on the **Workers Free plan**. No credit card and no paid add-ons.

## 1. Local development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

`npm run dev` builds the site with Vite (and rebuilds on every change) and runs `wrangler dev`, which serves the site, the Worker and both Durable Objects locally on **http://localhost:8787**. Reload the browser after a change.

Local secrets go in a file called `.dev.vars` in the project root (it is git-ignored):

```
ADMIN_PASSWORD=choose-a-local-password
```

Useful commands:

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server (Vite build --watch + wrangler dev) |
| `npm run dev -- --ip 0.0.0.0` | Same, reachable from other devices on your network |
| `npm test` | Unit tests (tilt maths, send policy, TV input handling, budget maths) |
| `npm run sim -- --test` | Automated protocol tests with 4 simulated phones and a simulated TV |
| `npm run sim -- --budget --minutes 5` | Budget measurement (realistic tilt). Add `--noise 0.5` for the worst case |
| `npm run sim -- --join ABCD --phones 3` | Add 3 bot phones to a real TV's room `ABCD` |
| `npm run sim -- --url https://… --test` | Run the tests against the deployed site |
| `npm run deploy` | Build and deploy from your computer (alternative to GitHub auto-deploy) |

## 2. Testing tilt on a real phone locally

Phone browsers only give motion-sensor data to **secure (https) pages**. On plain `http://192.168.x.x:8787` the controller falls back to touch steering (and says so). Two free ways to get HTTPS:

**A. Cloudflare quick tunnel (simplest, no account needed)**

```bash
npm run dev                                   # terminal 1
npx cloudflared tunnel --url http://localhost:8787   # terminal 2
```

cloudflared prints an address like `https://random-words.trycloudflare.com`. Open that address on the TV computer, so the QR code points to it. The phone can be on any network, including mobile data. (Optional: set `PUBLIC_URL` in `.dev.vars` to that address.)

**B. Just deploy** (section 3) and test on your `*.workers.dev` address. Deploying takes under a minute and stays free.

(`wrangler dev --remote` also gives you an https preview, but it needs `wrangler login` and behaves differently from local Durable Objects, so the tunnel is the recommended way.)

## 3. GitHub → Cloudflare (automatic deploys on every push)

### 3.1 Put the code on GitHub

```bash
git init
git add .
git commit -m "Kart Party"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/kart-party.git   # create an empty repo on github.com first
git push -u origin main
```

### 3.2 Create a free Cloudflare account

Sign up at https://dash.cloudflare.com/sign-up. The Workers Free plan is the default; you do not need to add a payment method. On first visit to **Workers & Pages** you may be asked to choose a `*.workers.dev` subdomain; pick any name.

### 3.3 Connect the repository (Workers Builds)

1. Dashboard → **Workers & Pages** → **Create** → **Import a repository**.
2. Connect your GitHub account and choose the `kart-party` repository.
3. Settings:
   * **Project name:** `kart-party` (must match `"name"` in `wrangler.jsonc`)
   * **Build command:** `npm run build`
   * **Deploy command:** `npx wrangler deploy`
   * **Root directory:** `/` and **production branch:** `main`
4. **Save and Deploy.** The first deploy creates the Worker, the static assets and both Durable Object classes (from the `migrations` in `wrangler.jsonc`).

From now on, every push to `main` builds and deploys automatically. The site is at `https://kart-party.YOUR-SUBDOMAIN.workers.dev`. WSS is automatic.

### 3.4 Set the admin password (a Worker secret)

Either:

* Dashboard → **Workers & Pages** → `kart-party` → **Settings** → **Variables and Secrets** → **Add** → type **Secret**, name `ADMIN_PASSWORD`, any long password → **Deploy**; or
* from your computer: `npx wrangler login` once, then `npx wrangler secret put ADMIN_PASSWORD`.

Secrets are never stored in the code or the repository, and they survive future deploys.

### 3.5 Check it

* Open `https://kart-party.YOUR-SUBDOMAIN.workers.dev` on the TV computer → a room code and QR code appear.
* Scan with a phone on mobile data → you appear in the lobby.
* Open `/admin`, log in, and check the dashboard.

## 4. Environment variables and config

| Name | Where | Default | Meaning |
|---|---|---|---|
| `PUBLIC_URL` | `vars` in `wrangler.jsonc` (or `.dev.vars` locally) | empty | Address put in the QR code, e.g. `https://kart-party.you.workers.dev` (no trailing slash). When empty, the address the TV page was opened with is used, which is correct on workers.dev and on a custom domain. Set it only if the TV opens the site under a different address than phones should use. |
| `ADMIN_PASSWORD` | Worker **secret** (or `.dev.vars` locally) | none | Admin login. Without it, `/admin` explains how to set it. |
| `ROOM`, `STATS` | `durable_objects` in `wrangler.jsonc` | — | Durable Object bindings (SQLite-backed via `new_sqlite_classes`, which the free plan supports). |
| `ASSETS` | `assets` in `wrangler.jsonc` | `./dist` | Static site built by Vite. |

Network rates live in `src/shared/config.js` (`DEFAULT_NET`) and can be changed on the admin page without a deploy:

| Setting | Default | Safe range | Meaning |
|---|---|---|---|
| `steerHz` | 10 | 0.5–50 (any number, one decimal) | Max steering messages per second per phone; also the phone's overall message cap |
| `steerThreshold` | 2 | 1–8 | Steering must move this many of 64 steps before it's sent again |
| `tvHz` | 3 | 1–5 | TV → phones broadcast rate while racing |

New rooms use the new values; running rooms keep theirs.

## 5. Admin page

`https://YOUR-SITE/admin`. Log in with `ADMIN_PASSWORD`. The session is a signed, HttpOnly, Secure cookie valid for 7 days. Five wrong passwords from one IP (or 30 overall) within 15 minutes block further attempts for 15 minutes.

It shows today's free-plan usage (the game's own estimate), hours of racing left today, live rooms, 30-day history, problems, and the network settings. You can close a stuck room and change the network rates.

The official usage numbers are in the Cloudflare dashboard: **Workers & Pages → Durable Objects** (choose the `kart-party_Room` namespace → **Metrics**), and account-wide usage under **Workers & Pages → Overview**.

## 6. Optional: custom domain

If you have a domain on Cloudflare (adding a domain to a Cloudflare account is free; buying one isn't): Dashboard → `kart-party` Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain** → e.g. `kart.example.com`. Leave `PUBLIC_URL` empty (or set it to the new address).
