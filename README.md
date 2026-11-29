# DeployHub (Electron)

> **Platform:** DeployHub’s desktop app is **Windows-only** for now. Frontend builds run through **`cmd.exe`**, and optional in-app Node installs use **Windows x64 zip** downloads from nodejs.org. Linux/macOS builds are not supported yet.

One-click deploy: pick project → pick branch → Deploy.

**One-click flow:** git checkout/pull → build frontends → **local backup** (optional per target) → upload + swap on the server → pm2 restart + health (backends) → remove the temporary server aside + prune old local backups on success.

**Local backups:** Each target’s current server files are downloaded into your chosen `DeployHub-Backups` folder (`settings.json` → Browse). Each version is a timestamped folder with `backup.tgz` + `meta.json`. Archives exclude `node_modules`, `.git`, `.env`, `.env.*`, `*.pem`, and `*.key` (`.env.example` is kept when present). `meta.json` records excluded secret pattern names only — never file contents. GNU `tar` exit code **1** (“file changed as we read it”) does not abort a deploy if the downloaded archive still verifies.

**On the VPS:** During a deploy, replaced files sit in **one** aside folder: `.deployhub-prev` next to the live tree. It is removed after health succeeds (frontends: immediately after install). The VPS does **not** keep `*.old` copies or `.deployhub-last-swap`; optional one-time cleanup can remove legacy `.old` leftovers after a verified local backup.

Set `"backup": { "enabled": false, "keep": 3 }` in `deploy.config.json` to skip the download (the aside is then the only safety net).

**Leftover aside:** If `.deployhub-prev` already exists when a new deploy starts, the install script aborts before touching live files — delete the aside on the server after inspection, then retry.

**Disk peak on server:** While swapping, expect up to **live + uploaded release + aside** on the same filesystem (frontends: brief window without `dist` during two renames).

This is an Electron + React port of the WinUI 3 app in `C:\Users\Tejas\Desktop\DeployHub`, with the same `deploy.config.json` format and `%AppData%\DeployHub\settings.json` location.

## Prerequisites

- **Git** and **Node/npm** on PATH (or use in-app **Download Node** for frontend builds only)
- **tar** (included on Windows 10+)
- SSH private key (`.pem`, OpenSSH, or `.ppk`; encrypted `.ppk` works best with [PuTTY puttygen](https://www.putty.org/) on PATH)
- Or generate/import keys under **Settings → SSH** in the app (`%AppData%\DeployHub\ssh-keys\`)
- Each repo needs `deploy.config.json` in the project root (see `resources/deploy.config.example.json`). Real configs may use `//` comments (parsed by DeployHub). Optional: `user`, `shellInit`, `backup` (`enabled`, `keep`), frontend `remoteLayout` (`nested` | `flat`), frontend `preserveRemote`, backend `health`, `installDeps` (`warn` | `auto` | `fail`).

## Develop

```bash
npm install
npm run dev
```

On Windows you can also run `.\run.ps1` (runs `npm run dev` after `npm ci` if needed).

### Tests

- **Windows (`npm test`):** unit tests run; bash **exec** tests (remote install scripts) are skipped.
- **CI (GitHub Actions `ubuntu-latest`):** full suite including exec tests; job sets `REQUIRE_EXEC_TESTS=1` and must finish with **0 skipped**.
- **Optional locally:** run `npm test` on Linux or WSL (bash + tar on PATH) to execute the same exec tests as CI.

Push to `main`; the `verify-linux` workflow must be green with 0 skipped before relying on script changes.

**Menu bar:** **File → Open settings.json in editor** opens `%AppData%\DeployHub\settings.json` in your default editor (e.g. Notepad, VS Code). Use this to fix `knownHosts`, projects, or other saved settings. Shortcut: **Ctrl+Shift+,**.

## Build installer

```bash
npm run dist
```

Output is under `release/` (NSIS `DeployHub Setup X.Y.Z.exe` and `latest.yml`).

### Over-the-air updates (GitHub, private repo)

Packaged builds can check [GitHub Releases](https://github.com/Queso5/DeployHub/releases) for newer versions: on startup the app checks for updates; if one exists, a modal shows the version, release notes, and **Download and install**. After download, **Restart now** applies the update.

**Tester onboarding (once):** Add the tester as a collaborator on the private repo, then have them install from the **Setup** `.exe` on Releases (not the unpacked `win-unpacked` folder).

**Later releases:** Bump `version` in `package.json`, build, publish to GitHub. Installed apps pick up the new release without a manual reinstall.

**Tokens (see [.env.example](.env.example); copy to `.env`, never commit secrets):**

| Variable | Purpose |
| -------- | ------- |
| `DEPLOYHUB_GH_UPDATE_TOKEN` | **Read-only** GitHub token embedded at **build time** so installed apps can read private release assets. Fine-grained PAT with repository contents/releases read on `Queso5/DeployHub`. |
| `GH_TOKEN` | **Publish only** on your machine or CI when uploading releases (`dist:publish`). Never ship this in the app. |

**Publish a release (PowerShell example):**

```powershell
$env:DEPLOYHUB_GH_UPDATE_TOKEN = 'ghp_…'   # read token, for embedding in the installer build
$env:GH_TOKEN = 'ghp_…'                   # write token, for electron-builder upload
npm run dist:publish
```

**Manual publish:** Run `npm run dist`, then create a GitHub Release tagged `vX.Y.Z` and upload `DeployHub Setup X.Y.Z.exe`, `latest.yml`, and the `.blockmap` files from `release/`.

**Release notes:** Fill in the GitHub release description when publishing; that text appears in the in-app update modal.

**Security:** The read-only update token is embedded in shipped binaries—reasonable for a small closed beta; rotate the token if it leaks. Unsigned Windows builds still work; SmartScreen warnings may remain without a code-signing certificate.

**Help → Check for updates…** runs a manual check (native dialog when already up to date).

## Settings migration from WinUI

- Projects, `knownHosts`, and Node version selection reuse the same `settings.json`.
- Passphrases were encrypted with **Windows DPAPI** in WinUI. Re-enter the key passphrase once per project in **Projects** if deploy fails to unlock the key.
- Host key fingerprints use the same SHA-256 base64 format as SSH.NET (`FingerPrintSHA256`).

## What the server install never touches

**Backend:** `.env`, `uploads`, `shared`, and other paths outside the swap set are left alone. Deploy replaces `src`, `package.json`, `package-lock.json`, and `server.js` (previous copies move into `.deployhub-prev` until finalize). With `installDeps: "auto"` and changed dependencies, `node_modules` is also swapped using the same trap/rollback.

**Frontend:** per-target `remoteLayout` in `deploy.config.json`:

| `remoteLayout` | Behavior |
|----------------|----------|
| **`nested`** (default) | Replaces `remotePath/distFolder` only (e.g. `…/frontend-ess/dist`). Other files under `remotePath` are untouched. |
| **`flat`** | Replaces **top-level names** from the local build output into `remotePath` (e.g. `index.html`, `assets/`). Optional `preserveRemote` lists server-only names to never swap (e.g. `env.js`). Files on the server that are not in the new build are **not** deleted. |

Remote install scripts do **not** apply a restrictive umask to deployed files (extract uses `umask 022` and `tar -p`). Staging dirs (`.deployhub-deps-staging`, run temp) are created **next to** the live tree on the same filesystem so swaps are atomic renames; uploaded archives use mode `0600` on the server.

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

**Health rollback:** failed health runs the rollback script using the install `PLAN:*` lines, restarts pm2, then fails the deploy. If the aside is missing, the error points at the latest local backup when available.

**Native addons:** dependencies are built in the staging directory, then moved into place. Projects with native modules (e.g. bcrypt, sharp) should be verified once on a staging server.

**Generated scripts:** see `docs/generated-scripts.md` (`npm run scripts:regenerate` to refresh from builders).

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


