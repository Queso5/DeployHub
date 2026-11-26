# DeployHub (Electron)

> **Platform:** DeployHub’s desktop app is **Windows-only** for now. Frontend builds run through **`cmd.exe`**, and optional in-app Node installs use **Windows x64 zip** downloads from nodejs.org. Linux/macOS builds are not supported yet.

One-click deploy: pick project → pick branch → Deploy.

Flow: git checkout/pull → npm run build (frontends) → pack → SFTP upload → install → pm2 restart → live logs.

**Local backups (library):** When the deploy engine is wired, each deploy can download the current server tree into a chosen `DeployHub-Backups` folder first. Archives exclude `node_modules`, `.git`, `.env`, `.env.*`, `*.pem`, and `*.key` (`.env.example` is kept when present). `meta.json` records excluded secret pattern names only — never file contents. GNU `tar` exit code **1** (“file changed as we read it”) does not abort a deploy if the downloaded archive still verifies.

This is an Electron + React port of the WinUI 3 app in `C:\Users\Tejas\Desktop\DeployHub`, with the same `deploy.config.json` format and `%AppData%\DeployHub\settings.json` location.

## Prerequisites

- **Git** and **Node/npm** on PATH (or use in-app **Download Node** for frontend builds only)
- **Docker Desktop** (optional) for one-command verify/test/build — see [Docker](#docker)
- **tar** (included on Windows 10+)
- SSH private key (`.pem`, OpenSSH, or `.ppk`; encrypted `.ppk` works best with [PuTTY puttygen](https://www.putty.org/) on PATH)
- Or generate/import keys under **SSH Keys** in the app (`%AppData%\DeployHub\ssh-keys\`)
- Each repo needs `deploy.config.json` in the project root (see `resources/deploy.config.example.json`)

## Docker

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Engine running).

| Goal | Command |
|------|---------|
| Verify project (install in container, test, build) | `docker compose up --build` or `npm run docker:run` |
| Windows: verify + open the app | `.\run.ps1` |
| Linux / WSL: verify + dev in Docker | `./run.sh` |
| Dev only (profile) | `npm run docker:dev` |
| Interactive shell in the image | `npm run docker:shell` |

**Windows note:** The Electron window uses native Windows binaries. Docker runs **tests and production build** reliably for every clone; `.\run.ps1` runs that verify step, then `npm run dev` on the host when Node.js is installed. You do not need a global Node install just to confirm the repo — `docker compose up --build` is enough.

**Linux / WSL:** Set `DISPLAY` (WSLg on Windows 11 sets this automatically) for a visible UI in the `dev` profile, or use `xvfb` headless when it is unset.

## Develop

```bash
npm install
npm run dev
```

**Menu bar:** **File → Open settings.json in editor** opens `%AppData%\DeployHub\settings.json` in your default editor (e.g. Notepad, VS Code). Use this to fix `knownHosts`, projects, or other saved settings. Shortcut: **Ctrl+Shift+,**.

## Build installer

```bash
npm run dist
```

## Settings migration from WinUI

- Projects, `knownHosts`, and Node version selection reuse the same `settings.json`.
- Passphrases were encrypted with **Windows DPAPI** in WinUI. Re-enter the key passphrase once per project in **Projects** if deploy fails to unlock the key.
- Host key fingerprints use the same SHA-256 base64 format as SSH.NET (`FingerPrintSHA256`).

## What the server install never touches

**Backend:** `.env`, `uploads`, `shared`, and other paths outside the swap set are left alone. Deploy replaces `src`, `package.json`, `package-lock.json`, and `server.js` (each previous copy kept as `*.old` / `src.old` for rollback). With `installDeps: "auto"` and changed dependencies, `node_modules` is also swapped using the same trap/rollback.

**Frontend:** the `dist` folder under each remote frontend path is replaced (`dist.old` kept for rollback); other files in that remote folder are not removed.

Remote install scripts do **not** apply a restrictive umask to deployed files (extract uses `umask 022` and `tar -p`). Temporary work dirs (`.deployhub-*`) are created **next to** the live tree on the same filesystem so swaps are atomic renames; uploaded archives use mode `0600` on the server.

### Backend `installDeps` (optional per backend)

| Value | Behavior |
|-------|----------|
| `warn` (default) | Log when `package.json` / lock hash differs or `node_modules` is missing |
| `fail` | Abort before swapping files |
| `auto` | Before swapping live files, install deps into `.deployhub-deps-staging`, then swap `node_modules` with the same trap/rollback as `src` and root files |

```json
"installDeps": "auto"
```

**Disk space (auto):** when `node_modules` already exists, the remote script requires roughly **current `node_modules` size + 200 MB** free on the same filesystem before running npm.

**Marker file:** each successful backend swap writes `.deployhub-last-swap` (one swapped item name per line). Health-check rollback restores only items listed there (including `node_modules` when this deploy swapped it). Older installs without a marker restore code files only.

**Native addons:** dependencies are built in the staging directory, then moved into place. Projects with native modules (e.g. bcrypt, sharp) should be verified once on a staging server.

## Manual test checklist

- [ ] Add project, pick folder + SSH key, save
- [ ] deploy.config wizard when config missing
- [ ] Branch list / refresh; deploy confirm with dirty repo warning
- [ ] Multi-frontend and multi-backend deploy (staging project)
- [ ] Host key change refused after first connect
- [ ] Live pm2 logs + Stop
- [ ] Download Node version and build with bundled npm
- [ ] `.ppk` key (with puttygen on PATH if encrypted)
- [ ] Desktop notification on success/failure

## SSH key management

Supported **client** key algorithms: **Ed25519** (recommended) and **RSA 4096**.

Supported **private key** formats on import:

| Format | Notes |
|--------|--------|
| OpenSSH (`id_ed25519`, `.key`) | PEM / OpenSSH private key |
| PEM (`.pem`) | PKCS#1 / PKCS#8 |
| PuTTY `.ppk` | v2/v3; unencrypted in-app; encrypted via PuTTY **puttygen** if installed |

Passphrases are encrypted with Electron **safeStorage** (Windows DPAPI) when you choose **Save passphrase**. You can always use a temporary passphrase without saving.

**Server host-key fingerprints** use SHA-256 base64 (same as WinUI / SSH.NET). Deploy auto-trusts the first fingerprint (existing behaviour). **Test Connection** in SSH Keys requires you to **Trust this host** before saving a new fingerprint; mismatches are refused until you explicitly replace the trusted value.

### Add your public key to Ubuntu (DigitalOcean example)

On the server:

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
nano ~/.ssh/authorized_keys   # paste the public key line from DeployHub
chmod 600 ~/.ssh/authorized_keys
```

In DeployHub: **SSH Keys** → generate or import → **Copy public key** → **Test connection** with host, user, and port.

### Troubleshooting SSH tests

| Symptom | What to check |
|---------|----------------|
| Authentication failed | Username, `authorized_keys`, key type |
| Incorrect passphrase | Re-enter or update saved passphrase on the key |
| Host key unknown | Review fingerprint, then **Trust this host** |
| Host key mismatch | Server changed; verify with provider before replacing trust |
| Invalid PPK | Install PuTTY puttygen or convert to `.pem` |

Keys and passphrases are never written to the git repo or app install folder.

## Automated tests

```bash
npm test
```

Covers key generation, host verifier policy, and fingerprint formatting.


