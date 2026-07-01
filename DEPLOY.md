# Deploying ROOMBLAST

ROOMBLAST is a single Node.js process — no build step, no separate frontend server.
The same process serves the HTTP pages AND the WebSocket connections.

---

## Option 1 — Railway (Recommended, Free tier available)

Railway auto-detects Node.js, supports persistent WebSockets, and gives you a
public HTTPS/WSS URL with zero config.

### Steps

1. Push your code to GitHub (make sure `.env` is in `.gitignore` — it is)

2. Go to https://railway.app → New Project → Deploy from GitHub repo

3. Select your repo. Railway detects `package.json` automatically.

4. Go to your service → **Variables** tab → add:
   ```
   NVIDIA_API_KEY   =   nvapi-your-key-here
   ```
   (Don't commit your key — set it here in the dashboard)

5. Railway assigns a public URL like `https://roomblast-production.up.railway.app`

6. Click **Deploy**. Done.

The client JS auto-detects `wss://` vs `ws://` based on `location.protocol`,
so no code changes are needed for production.

---

## Option 2 — Render (Free tier, spins down after inactivity)

1. Push to GitHub

2. Go to https://render.com → New → Web Service

3. Connect your repo, set:
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Environment: Node

4. Add environment variable: `NVIDIA_API_KEY`

5. Deploy. Render gives you `https://roomblast.onrender.com`

Note: Free tier sleeps after 15 min of inactivity. First request takes ~30s to wake.
Upgrade to a paid plan ($7/month) to avoid cold starts.

---

## Option 3 — Fly.io (Free tier, always-on)

1. Install flyctl: https://fly.io/docs/hands-on/install-flyctl/

2. From the project root:
   ```
   fly launch
   ```
   Accept defaults, choose a region close to your players.

3. Set the secret:
   ```
   fly secrets set NVIDIA_API_KEY=nvapi-your-key-here
   ```

4. Deploy:
   ```
   fly deploy
   ```

The `fly.toml` in this repo is pre-configured for WebSocket support.

---

## Option 4 — VPS (DigitalOcean / Linode / Hetzner)

```bash
# On your server
git clone https://github.com/you/roomblast.git
cd roomblast
npm install

# Create .env
echo "NVIDIA_API_KEY=nvapi-your-key-here" > .env

# Run with pm2 (keeps it alive on crashes/reboots)
npm install -g pm2
pm2 start server/index.js --name roomblast
pm2 save
pm2 startup

# Optional: put nginx in front on port 80/443
# Then proxy pass to localhost:3000 with WebSocket upgrade headers
```

---

## Environment Variables

| Variable        | Required | Description                                      |
|-----------------|----------|--------------------------------------------------|
| `NVIDIA_API_KEY`| Optional | Enables AI judging in VoltDraw                   |
| `PORT`          | Optional | HTTP port (default 3000, set automatically by most platforms) |

---

## What happens without NVIDIA_API_KEY

VoltDraw falls back to synonym matching automatically. All other games are
unaffected. The home page shows `⚙️ AI judging OFF`.
