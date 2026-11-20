# DeployHub — Full-UI Polish Audit (Read-Only)

**Scope:** Electron + React renderer; preserve current look and feel. **No fixes proposed.**

**Audit date:** 2026-11-19

---

## 1. Snapshot

### Stack & package manager

| Item | `package.json` range | Installed (`npm ls --depth=0`) |
|------|----------------------|--------------------------------|
| **Electron** | `^33.2.0` | **33.4.11** |
| **React / React DOM** | `^19.0.0` | **19.3.1** |
| **TypeScript** | `^5.7.2` | **5.9.3** |
| **Bundler** | electron-vite `^2.3.0` + Vite `^5.4.11` | electron-vite **2.3.0**, Vite **5.4.21** |
| **@vitejs/plugin-react** | `^4.3.4` | **4.7.0** |
| **electron-builder** | `^25.1.8` | **25.1.8** |
| **vitest** | `^3.0.5` | (not listed at depth 0) |
| **Runtime deps** | adm-zip, ssh2 | **0.5.18**, **1.17.0** |

- **Language:** TypeScript (renderer + main + preload + `shared/`).
- **Package manager:** **npm** (`package-lock.json`, lockfileVersion 3).
- **UI frameworks/libs:** NOT FOUND (no MUI, Tailwind, shadcn, etc.).

### Renderer folder tree (3 levels, excluding `node_modules` / `dist` / `out`)

```
src/
├── App.tsx
├── styles.css
├── vite-env.d.ts
├── components/
│   ├── ConfigWizardModal.tsx
│   ├── ConfirmDeployModal.tsx
│   ├── ProjectDeployCard.tsx
│   ├── ProjectSettingsCard.tsx
│   ├── SshKeysPage.tsx
│   └── TrustedHostsPanel.tsx
└── renderer/
    ├── index.html
    └── main.tsx
```

Related (not renderer, but IPC/types): `electron/`, `shared/`.

### Entry points

| Process | Source | Built output |
|---------|--------|--------------|
| **Main** | `electron/main/index.ts` | `out/main/index.js` (`package.json` `"main"`) |
| **Preload** | `electron/preload/index.ts` | `out/preload/index.js` |
| **Renderer** | `src/renderer/index.html` → `src/renderer/main.tsx` | Vite bundle under `out/renderer/` |

`electron.vite.config.ts` sets renderer root to `src/renderer`, aliases `@shared` / `@renderer`, and uses `@vitejs/plugin-react`.

### Routing & state

| Concern | Implementation |
|---------|------------------|
| **Routing library** | NOT FOUND — in-app navigation via `useState<Page>` in `App.tsx` (`'deploy' \| 'projects' \| 'ssh-keys'`) |
| **Global state** | NOT FOUND — local React `useState` / `useCallback` / `useEffect` only |

### Screens / views / overlays

| Type | ID | File(s) | Notes |
|------|-----|---------|--------|
| **Screen** | Deploy | `src/App.tsx` | Project cards, search, Node version select, output pane |
| **Screen** | Projects | `src/App.tsx` | Settings cards, add project, template download |
| **Screen** | SSH Keys | `src/components/SshKeysPage.tsx` | Key list + detail + trusted hosts |
| **Modal** | Confirm deploy | `src/components/ConfirmDeployModal.tsx` | Dirty-repo block + deploy summary |
| **Modal** | Config wizard | `src/components/ConfigWizardModal.tsx` | Folder FE/BE setup |
| **Modal** | Generate SSH key | `SshKeysPage.tsx` (`GenerateKeyModal`) | |
| **Modal** | Import SSH key | `SshKeysPage.tsx` (`ImportKeyModal`) | |
| **Modal** | Test SSH connection | `SshKeysPage.tsx` (`TestConnectionModal`) | |
| **Native dialog** | `confirm()` / `alert()` | `App.tsx`, `SshKeysPage.tsx`, `TrustedHostsPanel.tsx` | OS-styled, not app-themed |
| **Toast / in-app notification UI** | NOT FOUND | — | Main process uses `Notification` API only (`electron/main/index.ts`) |
| **Popover / tooltip component** | NOT FOUND | — | `title` on refresh button only |

---

## 2. Styling System

### Approach

**Single global plain CSS file** — no CSS Modules, SCSS, Tailwind, styled-components, or component library.

- Imported once: `src/renderer/main.tsx` → `import '../styles.css'`.
- Markup uses string `className` utilities (`.btn`, `.card`, `.modal`, etc.).
- **Supplemental inline styles** in TSX (~20 occurrences) for layout hints and muted copy.

### Global stylesheets

| File | Role |
|------|------|
| `src/styles.css` (417 lines) | **Reset-lite** (`box-sizing`, margin 0 on `html/body/#root`), **design tokens** (`:root` CSS variables), **all layout + components** |
| Other global CSS | NOT FOUND |

### UI / component library

NOT FOUND.

### Theme / token system

Defined on `:root` in `src/styles.css`:

```1:21:src/styles.css
:root {
  --bg: #1a1b1e;
  --bg-elevated: #25262b;
  --bg-card: #2c2d33;
  --border: #3d3f45;
  --text: #e8e8ea;
  --text-muted: #9b9da3;
  --accent: #4f8cff;
  --accent-hover: #6ba0ff;
  --danger: #e5484d;
  --success: #46a758;
  --sidebar-min: 200px;
  --sidebar-max: 520px;
  --output-min: 88px;
  --output-max: 520px;
  --output-collapsed-height: 40px;
  font-family: 'Segoe UI', system-ui, sans-serif;
  font-size: 14px;
  color: var(--text);
  background: var(--bg);
}
```

**Runtime layout tokens** (set from JS, not in CSS file): `--sidebar-width`, `--output-height` via `document.documentElement.style.setProperty` in `App.tsx` (lines 190–196).

---

## 3. Design Token Inventory

### Colors (unique values in `src/`)

| Role | Values | Notes |
|------|--------|--------|
| **Background** | `#1a1b1e` (`--bg`), `#25262b` (`--bg-elevated`), `#2c2d33` (`--bg-card`), `#141517` (`.output-pane`) | `#141517` hardcoded; not a token — near `--bg` family |
| **Text** | `#e8e8ea` (`--text`), `#9b9da3` (`--text-muted`), `#fff` (`.btn-primary` text) | |
| **Border** | `#3d3f45` (`--border`) | |
| **Accent** | `#4f8cff`, `#6ba0ff` | |
| **Success** | `#46a758` | |
| **Danger (token)** | `#e5484d` (`--danger`) | **Defined but unused** in TSX/CSS selectors |
| **Warning (ad hoc)** | `#e5a000` | `.test-result.status-host_key_*` only — no `--warning` token |
| **Overlay** | `rgba(0, 0, 0, 0.55)` | `.modal-backdrop` |

**Near-duplicates / bypassing tokens:** `#141517` vs `#1a1b1e`; warning `#e5a000` vs no semantic token; `--danger` unused.

### Typography

| Property | Unique values (count) | Source |
|----------|----------------------|--------|
| **Families** | `'Segoe UI', system-ui, sans-serif`; `Consolas, 'Cascadia Mono', monospace` (2) | `:root`, `.output-log`, `.ssh-key-detail textarea` |
| **Font sizes** | 11, 12, 13, 14, 15, 18 px + inline 13/14 in modals (**7+**) | Mostly `styles.css`; modals add 13/14 inline |
| **Font weights** | 600 only (`.title-bar`, `.card-title`; `strong` in modals) (**1** in CSS) | |
| **Line heights** | 1.45 (log), 0 (`.btn-icon`), 1.5 inline in modal (**3**) | |

**Font loading:** System fonts only — no `@font-face`, no CDN.

### Spacing

**Padding / margin / gap values observed:** 4, 6, 8, 10, 12, 14, 16, 20 px (+ composite `16px 20px 8px`, `4px 8px 12px`, etc.).

- **Dominant rhythm:** multiples of **4** and **8** (not strict — also 6, 10, 14).
- **Inline gap:** `8` px in flex rows (LinkField, SSH modals) — matches CSS `gap: 8px`.

### Border radius

| Value | Usage |
|-------|--------|
| **6px** | Buttons, inputs, nav, wizard rows |
| **8px** | Cards |
| **10px** | Modals |

### Borders

Uniform `1px solid var(--border)` except status-colored `.test-result` borders.

### Box shadow

**1 usage:** `inset 3px 0 0 var(--accent)` on `.nav-btn.selected`.

### Z-index

**100** — `.modal-backdrop` only.

### Opacity

`0.45` (`.btn:disabled`), `0.25` (`.resize-col:hover`).

### Transitions / animations

NOT FOUND in `src/` (no `transition`, `animation`, `@keyframes`).

### Icons

| Approach | Where |
|----------|--------|
| **Inline SVG** | `SyncIcon` in `ProjectDeployCard.tsx` (16×16) |
| **Unicode text** | `▼` / `▲` output toggle (`App.tsx`); `✖` in log strings |
| **Icon library** | NOT FOUND |

Sizes: SVG fixed 16px; no shared icon size token.

---

## 4. Component Audit

### Reusable components table

| Name | File | ~Used in | Hover | Focus | Active | Disabled | Loading | Error | Empty |
|------|------|----------|-------|-------|--------|----------|---------|-------|-------|
| `App` (shell) | `src/App.tsx` | 1 (root) | partial† | N | N | partial‡ | partial§ | N | Y |
| `ManualResizeCol` | `src/App.tsx` | 1 | Y | N | N | N | N | N | N |
| `ManualResizeRow` | `src/App.tsx` | 1 | N | N | N | N | N | N | N |
| `ProjectDeployCard` | `components/ProjectDeployCard.tsx` | N projects | Y | N | N | Y | Y¶ | Y** | N |
| `ProjectSettingsCard` | `components/ProjectSettingsCard.tsx` | N projects | Y | N | N | N | N | Y** | N |
| `LinkField` | `ProjectSettingsCard.tsx` | 2×/card | Y | N | N | N | N | N | N |
| `SyncIcon` | `ProjectDeployCard.tsx` | 1 | N | N | N | via parent | N | N | N |
| `ConfigWizardModal` | `components/ConfigWizardModal.tsx` | 1 | Y | N | N | N | N | N | N |
| `ConfirmDeployModal` | `components/ConfirmDeployModal.tsx` | 1 | Y | N | N | N | N | Y | N |
| `SshKeysPage` | `components/SshKeysPage.tsx` | 1 | Y | partial†† | N | Y | Y | Y | Y |
| `Modal` | `SshKeysPage.tsx` (local) | 3 modals | Y | N | N | N | N | N | N |
| `ModalActions` | `SshKeysPage.tsx` (local) | 3 | — | — | — | — | — | — | — |
| `GenerateKeyModal` | `SshKeysPage.tsx` | 1 | Y | N | N | Y | Y | Y‡‡ | N |
| `ImportKeyModal` | `SshKeysPage.tsx` | 1 | Y | N | N | Y | Y | Y‡‡ | N |
| `TestConnectionModal` | `SshKeysPage.tsx` | 1 | Y | N | N | Y | Y | Y | N |
| `TrustedHostsPanel` | `components/TrustedHostsPanel.tsx` | 1 | Y | N | N | N | N | N | Y |

† Nav/card hover via CSS. ‡ Deploy actions disabled when `busy`. § `outputStatus` text only; no spinner. ¶ Summary text `"Loading…"`. ** Error text in `summary` / `status`. †† SSH list: `tabIndex={0}` + Enter only. ‡‡ `alert()` on failure.

### Duplicated / near-duplicated UI

- **Modal shell:** `ConfirmDeployModal` + `ConfigWizardModal` duplicate `modal-backdrop` + `modal` markup; `SshKeysPage` uses local `Modal` / `ModalActions` wrappers (same classes, different structure).
- **Browse row:** `LinkField` vs copy-pasted `display: flex; gap: 8` rows in `ImportKeyModal` / passphrase field in `GenerateKeyModal`.
- **Button styles:** Single `.btn` / `.btn-primary` system — no duplicate button components.

### Inline styles & magic numbers

| Location | Example |
|----------|---------|
| `App.tsx` | `sidebarWidth` 240, clamp 200–520; `outputHeight` 168, clamp 88–520; log cap 200_000 / 150_000 |
| `ProjectSettingsCard` | `LinkField` flex `gap: 8` |
| Modals | Muted `color: var(--text-muted)`, fixed `fontSize: 13` |

### Forms / inputs

- **Pattern:** `<label>` + child `input`/`select` in `.form-grid` (label styling in CSS).
- **Validation UI:** Mostly status strings (`ProjectSettingsCard`), `formatHint` (import), `alert()` / `confirm()` — no consistent field-level error classes.
- **Inconsistency:** `select.field` in toolbar/deploy vs **bare `<select>`** in `ProjectSettingsCard` (SSH library) and SSH modals — different padding/background (`select.field` uses `--bg`; form inputs use `--bg` too, but field has `min-width: 140px` and `6px 8px` padding vs form `8px 10px`).
- **Checkboxes:** Native, unstyled.
- **Password fields:** `type="password"` with optional Show/Hide in generate modal only.

### Lists / tables / cards

- **Lists:** Vertical `.cards` column with `overflow: auto` (Deploy/Projects).
- **SSH layout:** `.ssh-key-layout` 2-column grid; list scrolls inside column.
- **Trusted hosts:** `<ul class="trusted-host-list">` — flex rows, no table.
- **Long text:** `.card-path` uses `word-break: break-all`; log `<pre>` uses `pre-wrap`.
- **Empty data:** Muted `<p>` in Deploy, SSH keys, Trusted hosts.

---

## 5. Layout & Responsiveness

### Main layout

```42:47:src/styles.css
.app-root {
  display: grid;
  grid-template-columns: var(--sidebar-width, 240px) 6px 1fr;
  grid-template-rows: 1fr var(--output-height, 168px);
  height: 100%;
}
```

- **Sidebar:** column 1, spans both rows; fixed drag column 6px; **main** column 3 row 1; **output** column 3 row 2.
- **Sidebar content:** flex column (title + nav buttons).
- **Main pane:** flex column; toolbars + scrollable `.cards` on Deploy/Projects.

### Window constraints

From `electron/main/index.ts` `createWindow()`:

```81:86:electron/main/index.ts
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 900,
    minHeight: 640,
```

- **No `maxWidth` / responsive breakpoints** in renderer CSS.
- **Fixed widths:** modal `max-width: 520px` / `640px`; `min-width: 160px` search; `min-width: 140px` on `select.field`.
- **Height:** `html, body, #root { height: 100% }` — not `100vh` (appropriate for Electron).
- **Modal:** `max-height: 80vh` — only `vh` usage in app CSS.

### Small-window / overflow risks

- **SSH Keys page:** `SshKeysPage` is **not** wrapped in `.cards` (`flex: 1; overflow: auto`). Toolbar + 2-col grid + `TrustedHostsPanel` stack in `main-pane` without a dedicated scroll container — risk of **clipped or nested overflow** at `minHeight: 640`.
- **`.ssh-key-layout`:** always 2 columns — no collapse at narrow width inside main pane (~660px content at min window).
- **Horizontal scroll:** possible on long paths (`word-break: break-all` mitigates).

### Scroll containers

| Element | Scrolls |
|---------|---------|
| `.cards` | Y |
| `.output-log` | Y |
| `.ssh-key-list` | Y |
| `.ssh-key-layout` | Y (`overflow: auto`) |
| `.modal` | Y when content exceeds `80vh` |

**Nested scrollbars:** Possible (e.g. modal over main cards). **Scrollbar styling:** NOT FOUND (OS default).

### Output pane collapse

`App.tsx` toggles class `output-pane collapsed`, but **no `.output-pane.collapsed` rules** in `styles.css` — only JS sets `--output-height` to `var(--output-collapsed-height)` (40px).

---

## 6. Electron-Specific Behavior

### `BrowserWindow` options (observed)

| Option | Value |
|--------|--------|
| `width` / `height` | 1100 × 820 |
| `minWidth` / `minHeight` | 900 × 640 |
| `title` | `'DeployHub'` |
| `webPreferences.preload` | `../preload/index.js` |
| `contextIsolation` | `true` |
| `sandbox` | `false` |
| **Custom** `frame`, `titleBarStyle`, `titleBarOverlay`, `transparent`, `backgroundColor`, `show: false`, `ready-to-show` | NOT SET (OS default frame; default show behavior) |

**White flash on launch:** Not mitigated in code (no `backgroundColor` matching `--bg`, no `ready-to-show` pattern).

### Custom title bar

NOT FOUND — no `-webkit-app-region`, no custom drag header (`.title-bar` is in-app branding text only).

### Dark / light mode

- **UI:** Dark-only tokens; no `prefers-color-scheme`, no `nativeTheme`, no in-app theme toggle, no persistence.
- **OS:** Follows system window chrome only.

### Selection, cursor, context menu, focus, zoom

| Topic | Finding |
|-------|---------|
| `user-select` | NOT FOUND |
| Focus outlines | NOT FOUND (`:focus` rules absent) |
| Context menu | Default Electron **Edit / View / Window** menus (`electron/main/appMenu.ts`) |
| Zoom | `viewMenu` role — standard Chromium zoom |
| Text selection | Default in inputs/log |

### Platforms

- **Builder target:** Windows NSIS only (`package.json` `build.win`).
- **Menu:** macOS template branches exist in `appMenu.ts` (`process.platform === 'darwin'`) but shipping config is Win-focused.
- **Platform-specific CSS:** NOT FOUND.

### CSP

`src/renderer/index.html`: `style-src 'self' 'unsafe-inline'` (allows inline styles in React).

---

## 7. Interaction & Motion

### Transitions / motion libraries

NOT FOUND — no CSS transitions, no framer-motion / react-spring.

### Abrupt state changes

- Modal open/close (conditional render, no fade).
- Page switch (`deploy` / `projects` / `ssh-keys`) — instant swap.
- Output expand/collapse — instant height via CSS variable.
- List refresh — no list animation.

### Loading / async feedback

| Area | Feedback |
|------|----------|
| Deploy / logs | `busy` disables buttons; `outputStatus` string; log stream |
| `ProjectDeployCard` | `"Loading…"` summary text |
| SSH generate/import/test | `busy` disables primary button — **no spinner** |
| Settings load | **None** (`settings` null initially — possible blank flash) |
| Node download | Logs only (main → renderer) |

**Spinners / skeletons:** NOT FOUND.

---

## 8. Accessibility & Keyboard

### Focus & ARIA

- **`:focus-visible` / `:focus` styles:** NOT FOUND.
- **Icon-only button:** Refresh branches has `aria-label` + `title` (`ProjectDeployCard.tsx`).
- **SSH key cards:** `role="button"`, `tabIndex={0}`, Enter only — **no Space**, no `aria-selected`.
- **Deploy/Settings cards:** clickable `div` without keyboard support.
- **Modals:** No `role="dialog"`, `aria-modal`, focus trap, or Escape handler.
- **Nav buttons:** Real `<button>` elements — good semantics.

### Contrast (estimated from tokens)

| Pair | Estimate | Flag |
|------|----------|------|
| `--text` on `--bg` | ~12:1 | OK |
| `--text` on `--bg-card` | ~10:1 | OK |
| `--text-muted` on `--bg-card` | ~4.5–5:1 | Borderline for small **11–12px** meta text |
| `--accent` border on `--bg-card` | N/A (non-text) | OK |
| `#fff` on `--accent` | ~4.6:1+ | OK for button label |
| Muted inline on dark output `#141517` | Similar to above | OK |

**`--danger`:** unused — no error-state contrast in UI.

### Keyboard shortcuts

| Documented | In code |
|------------|---------|
| README: **Ctrl+Shift+,** → open settings in editor | **NOT FOUND** in menu or `globalShortcut` |
| Menu | File → **Show settings.json in folder** (not “open in editor”) |

Discoverability: minimal — no shortcuts help in UI.

---

## 9. Code-Level Red Flags Affecting UI Quality

| Issue | Count / detail |
|-------|----------------|
| `!important` in `src/` | **0** |
| CSS Modules / scoping | NOT USED — global classes by design |
| Nested selectors | Shallow (mostly single class); no deep chains |
| Unused CSS tokens | `--danger`; `.modal-wide` used; **no `.btn-danger`** |
| **Large components** | `SshKeysPage.tsx` **~596 lines**; `App.tsx` **~406 lines** — logic + markup + 3 modals in one file |
| Dead CSS class? | `output-pane.collapsed` — **no rules** |
| React keys | `App.tsx` Node `<option key={l + i}>` — weak keys if labels duplicate |
| Controlled inputs | Appear consistently controlled |
| `eslint-disable` | `ProjectDeployCard` exhaustive-deps on `load()` |
| List virtualization | NOT FOUND — all projects/cards rendered |
| **IPC on mount** | Each `ProjectDeployCard` fetches branches/config — scale risk |
| Native `confirm`/`alert` | Breaks visual consistency with app modals |
| `StrictMode` | Enabled in `main.tsx` — double effects in dev |

**Console warnings (likely in dev, not verified at runtime):** duplicate keys risk; StrictMode double-fetch exacerbates card load churn.

---

## 10. Top 10 Biggest Inconsistencies (visual impact)

1. **No focus ring anywhere** — keyboard users get browser defaults or nothing (`src/styles.css`; all interactive components).
2. **Native `alert`/`confirm` vs styled modals** — `SshKeysPage.tsx`, `App.tsx`, `TrustedHostsPanel.tsx` vs `ConfirmDeployModal` / `Modal`.
3. **`<select>` styling split** — `.field` on deploy toolbar vs raw selects in settings/SSH (`ProjectSettingsCard.tsx`, `SshKeysPage.tsx`, `ConfigWizardModal.tsx`).
4. **Hardcoded output background `#141517`** bypasses `--bg` token (`src/styles.css` ~line 84).
5. **Warning color `#e5a000` ad hoc** while `--danger` unused (`styles.css` vs test-result classes).
6. **Duplicate modal implementations** — `ConfigWizardModal` / `ConfirmDeployModal` vs `SshKeysPage` `Modal` helper.
7. **SSH Keys page scroll model** — missing `.cards` wrapper unlike Deploy/Projects (`App.tsx` vs `SshKeysPage.tsx`).
8. **Typography size drift** — base 14px CSS vs inline 13px in modals (`ConfigWizardModal.tsx`, `ConfirmDeployModal.tsx`, `TrustedHostsPanel.tsx`).
9. **Loading states are text/disable only** — no shared spinner; `"Loading…"` on one card type only (`ProjectDeployCard.tsx`).
10. **Output toggle uses unicode arrows + unstyled collapsed class** — `App.tsx` + missing `.output-pane.collapsed` CSS.

---

## 11. Open Questions

1. Should polish include **replacing native `confirm`/`alert`** with in-app modals, or keep OS dialogs for destructive actions?
2. Is **README shortcut Ctrl+Shift+,** intended but not wired, or outdated relative to `appMenu.ts`?
3. Should **sidebar width / output height** persist across sessions (currently in-memory only in `App.tsx`)?
4. Is **macOS/Linux** packaging planned? Menu template exists but `electron-builder` only targets Windows.
5. WinUI port parity: are there **legacy UX patterns** in the desktop reference app that this audit should treat as required?
6. Target **minimum content width** for SSH Keys 2-column layout — collapse to one column below a breakpoint?
7. Should **`--danger`** drive Remove/Delete/Deploy-blocked styling, or stay unused?
8. Any expectation of **custom window chrome** (frameless + drag region) for polish, or keep native title bar?
9. Is **initial settings null** state acceptable visually, or should shell show a loading skeleton?
10. **Checkbox/radio** styling: stay native OS controls or match dark theme?

---

*End of audit. Source: repository at `C:\Users\Tejas\IDMS\Projects\DeployHub` (read-only inspection).*