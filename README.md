<div align="center">

```
 ____             _             _   _       _     
|  _ \  ___ _ __ | | ___  _   _| | | |_   _| |__  
| | | |/ _ \ '_ \| |/ _ \| | | | |_| | | | | '_ \ 
| |_| |  __/ |_) | | (_) | |_| |  _  | |_| | |_) |
|____/ \___| .__/|_|\___/ \__, |_| |_|\__,_|_.__/ 
           |_|            |___/                   

      pick project  ->  pick branch  ->  DEPLOY
```

**One-click deploys from your desktop to your own server.**

`Windows` · `Electron` · `React` · `Node.js` · `SSH` · `pm2`

</div>

---

## What is DeployHub?

DeployHub is a Windows desktop app that turns a multi-step server deploy into one click. You choose a project, choose a branch, and press **Deploy**. DeployHub then does the rest:

```
 YOUR PC                                          YOUR SERVER (VPS)
┌──────────────────────────────┐                 ┌──────────────────────────────┐
│ 1. git checkout + pull       │                 │                              │
│ 2. build frontends           │                 │                              │
│ 3. back up current server    │ <── download ── │  current live files          │
│    files (optional)          │                 │                              │
│ 4. package the release       │ ──── upload ──> │  new release                 │
│                              │                 │ 5. swap old for new          │
│                              │                 │ 6. pm2 restart + health check│
│ 7. prune old local backups   │ <── success ─── │ 7. remove temporary aside    │
└──────────────────────────────┘                 └──────────────────────────────┘
                                                   health check fails? -> auto rollback
```

It is an Electron + React port of an earlier WinUI 3 app and uses the same `deploy.config.json` format and `%AppData%\DeployHub\settings.json` location.

## What is it used for?

- Deploying **frontends** (built locally, uploaded as static files) and **Node backends** (managed by pm2) to a VPS such as DigitalOcean.
- Replacing manual SSH, scp and pm2 routines with one repeatable, safe flow.
- Keeping **local, timestamped backups** of whatever is on the server before it gets replaced.
- Managing SSH keys (generate or import Ed25519, RSA 4096, OpenSSH, PEM and PuTTY `.ppk`) and trusted host fingerprints in one place.
- Deploying several frontends and backends from a single project in one run.

## Tech stack

```
┌─────────────────────────────────────────────────────────┐
│  UI            React                                    │
│  Desktop       Electron (Windows)                       │
│  Runtime       Node.js + npm                            │
│  Transport     SSH (key-based) + tar archives           │
│  Server        Ubuntu VPS + pm2                         │
│  Packaging     NSIS installer                           │
│  Updates       GitHub Releases (in-app updater)         │
│  CI            GitHub Actions (Linux test suite)        │
└─────────────────────────────────────────────────────────┘
```

## Build and run locally

> DeployHub is **Windows-only** for now. Frontend builds run through `cmd.exe`.

### Prerequisites

- Windows 10 or newer (includes `tar`)
- [Git](https://git-scm.com/) and [Node.js / npm](https://nodejs.org/) on your PATH
- An SSH private key for your server (or generate one inside the app)
- A `deploy.config.json` in each project you deploy (see `resources/deploy.config.example.json`)

### Run in development

```bash
git clone https://github.com/Queso5/DeployHub.git
cd DeployHub
npm install
npm run dev
```

On Windows you can also run `.\run.ps1`, which installs dependencies if needed and starts the app.

### Build the installer

```bash
npm run dist
```

The installer (`DeployHub Setup X.Y.Z.exe`) is written to the `release/` folder.
