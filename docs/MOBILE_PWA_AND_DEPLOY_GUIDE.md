# SpendItWise — Mobile PWA, Capacitor & Vercel Deployment Guide

**Last Updated:** 2026-12-30  
**Target Branch:** `phase1a-security`  
**Authorized Dev Supabase Ref:** `oxsnubephyhdpjrldzqz` (free tier)

---

## 1. Test the Installable PWA on Your Physical Android Phone (USB Port Forwarding — Free, No Public Deploy)

Chrome treats `http://localhost:<port>` on Android as a **secure context**, so the Service Worker, `beforeinstallprompt`, offline drafts, and full-screen standalone Home Screen install work directly on your phone without deploying publicly.

> **Important:** The Service Worker (`public/sw.js`) only registers in the **production build** (`import.meta.env.PROD === true`), not in `npm run dev`.

### Step A — Start the local production server on your PC

```powershell
cd C:\Users\andem\Desktop\SpendWise\SpendWise
npm run build
npx vite preview --port 4173 --strictPort
```

_(Alternatively, run `node .output/server/index.mjs` after ensuring `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `PORT=4173` are set in your shell environment.)_

### Step B — Forward the port over USB to Android

**Option 1 — Chrome DevTools GUI (no `adb` setup needed):**

1. On your Android phone: **Settings → About phone → tap Build number 7 times** → **Settings → System → Developer options → enable USB debugging**.
2. Connect the phone to your PC with a USB data cable and tap **Allow** on the USB debugging prompt.
3. On your PC, open Chrome and go to `chrome://inspect/#devices`.
4. Click **Port forwarding...**, add Port **`4173`** → **`localhost:4173`**, check **Enable port forwarding**, and click **Done**.

**Option 2 — Android `adb` CLI:**

```powershell
adb devices
adb reverse tcp:4173 tcp:4173
```

### Step C — Install & verify on Android Chrome

1. Open **Google Chrome** on your Android phone and navigate to:
   `http://localhost:4173`
2. Tap **Profile** → **Install SpendItWise** (or **Chrome menu `⋮` → Install app / Add to Home screen**).
3. Launch **SpendItWise** from your Home Screen:
   - Opens **full-screen standalone** (no browser address bar).
   - Displays the Emerald Light splash screen (`#174C3B` / `#F4F6F2` + SpendItWise icon).
   - Test **Airplane Mode**: log an expense, income, or transfer on `/add`, confirm the offline banner shows queued draft(s), turn Airplane Mode off, and verify automatic sync + exact balances.
4. When done testing, stop the preview server and run `adb reverse --remove tcp:4173` (if using `adb`).

> **Note on Google OAuth during USB testing:** Make sure `http://localhost:4173` is temporarily listed in Supabase Auth **Redirect URLs** only if testing Google sign-in on port `4173`. Guest mode works immediately over USB forwarding with `VITE_AUTH_REDIRECT_URL`.

---

## 2. Capacitor Compatibility Assessment (TanStack Start + Nitro)

### Current Architecture (`vite.config.ts` & `package.json`)

- **Framework:** React 19 + TanStack Start (`@tanstack/react-start@1.168.60`) + TanStack Router + TanStack Query + Tailwind CSS v4 + **Nitro** (`server: { entry: "server" }`).
- **SSR & Server Functions:** Authenticated routes already use `ssr: false` (`/add`, `/accounts`, `/profile`, etc.), **but** server functions (`src/lib/ai-coach.functions.ts`, `src/lib/receipt.functions.ts`) and `src/lib/env.server.ts` run inside Nitro's Node/serverless runtime.
- **Capacitor constraint:** Capacitor bundles **static HTML/JS/CSS** into an Android WebView (`webDir`). It **cannot** run Nitro SSR or Node.js server functions locally inside the phone.

### Recommended Paths to an Installable Android APK (Zero Backend Changes)

| Option                                         | Effort      | Keeps SSR & Server Functions?                | Cost                | Best For                                                                          |
| :--------------------------------------------- | :---------- | :------------------------------------------- | :------------------ | :-------------------------------------------------------------------------------- |
| **A. PWA / WebAPK (already working)**          | Done        | Yes                                          | Free                | Personal Android install right now via Chrome                                     |
| **B. Trusted Web Activity (TWA / Bubblewrap)** | Low         | Yes (loads `https://spenditwise.vercel.app`) | Free (sideload APK) | Real installable Android APK + Play Store later, zero code fork                   |
| **C. Capacitor Static SPA Bundle**             | Medium–High | Calls hosted HTTPS API for server functions  | Free                | Offline-first native plugins (biometric lock, local notifications, share intents) |

### How Option C (Capacitor APK) Would Work Without Changing Supabase or Auth

1. **Keep the exact same Supabase project (`oxsnubephyhdpjrldzqz`)** — all PostgreSQL tables, RLS policies, integer-paise RPCs, and Auth stay 100% unchanged.
2. **Add a static SPA build target** (do **not** remove Nitro for web!): configure a Vite SPA entry (or TanStack Start SPA mode when migrating; verify the exact `spa` flag against `@tanstack/react-start` docs before changing `vite.config.ts`).
3. **Host server endpoints on HTTPS**: point future AI/receipt calls (`src/lib/ai.server.ts`) to `https://spenditwise.vercel.app/api/...` instead of relative in-process server calls.
4. **Native OAuth callback handling**:
   - Install `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, and `@capacitor/browser` **only when approved**.
   - Register an Android custom scheme or App Link (e.g., `com.spenditwise.app://auth-callback`) in `AndroidManifest.xml`.
   - Add that callback URL to Supabase Auth **Redirect URLs**.
   - Open Google OAuth in Chrome Custom Tabs (`@capacitor/browser`) and handle the deep-link return via `supabase.auth.exchangeCodeForSession(...)` / `setSession(...)` (never inside an embedded WebView user agent, which Google blocks).
5. **Android Safe Areas & Keyboard:** `viewport-fit=cover`, `env(safe-area-inset-top)`, and `env(safe-area-inset-bottom)` are **already wired** in `AppShell.tsx`, `OfflineSyncBanner.tsx`, and `__root.tsx`.

---

## 3. Secure Vercel Deployment Readiness Checklist (Do Not Deploy Until Approved)

### A. Environment Variables (`Settings → Environment Variables`)

> **Critical Vercel Rule:** Variables prefixed with `VITE_` are embedded in the client bundle and **must** use **`Config`** visibility (never `Secret`). Server secrets must **never** start with `VITE_`.

| Variable                        | Visibility | Scope                | Value / Notes                                             |
| :------------------------------ | :--------- | :------------------- | :-------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | **Config** | Production & Preview | `https://oxsnubephyhdpjrldzqz.supabase.co`                |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Config** | Production & Preview | Publishable / anon key only (never service-role)          |
| `VITE_AUTH_REDIRECT_URL`        | **Config** | Production           | `https://spenditwise.vercel.app`                          |
| `VITE_ENABLE_DEMO`              | **Config** | Production           | `false` (hide demo-data button on public launch)          |
| `SUPABASE_URL`                  | **Secret** | Production & Preview | Same Supabase URL for Nitro server validation             |
| `SUPABASE_PUBLISHABLE_KEY`      | **Secret** | Production & Preview | Same publishable key for server-side JWT verification     |
| `AI_API_KEY` _(postponed)_      | **Secret** | Production           | Add later when AI integration is approved (never `VITE_`) |

### B. Supabase Authentication Callbacks

1. **Site URL:** `https://spenditwise.vercel.app` (never `localhost` in production).
2. **Additional Redirect URLs:**
   - `https://spenditwise.vercel.app`
   - `https://spenditwise.vercel.app/**`
   - `http://localhost:8080` (local dev only)
3. **Auth Security Settings:**
   - Enable **Leaked Password Protection** in Supabase Auth.
   - Verify **Anonymous sign-ins** and **Manual Identity Linking** match launch intent.
   - Confirm rate limits on anonymous sign-ins before opening publicly.

### C. Google Cloud Console OAuth

1. **Authorized redirect URI:** `https://oxsnubephyhdpjrldzqz.supabase.co/auth/v1/callback`
2. **Authorized JavaScript origins:** `https://spenditwise.vercel.app`
3. Keep the **Google Client Secret** strictly inside the Supabase Dashboard — never in Git or `.env`.

### D. HTTPS, Headers & Security Pre-Flight

- Confirm `@tanstack/react-start` stays `>= 1.168.60` (already `^1.168.60`, fixes CVE-2026-102989).
- Add recommended response headers in `vercel.json` when approved:
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - Ensure `/sw.js` and `/manifest.webmanifest` are served with `Cache-Control: no-cache` so users always receive Service Worker updates promptly.
- Enable **2FA** on your Vercel and GitHub accounts.
- Verify `git status` excludes `.env`, `.agents/plugins/*/mcp_config.json`, `scratch/`, and service-role keys before merging `phase1a-security` into `main`.
- Remember: **Supabase free tier auto-pauses** after ~7 days of inactivity — upgrade or use an approved uptime strategy before public launch.
- Execute the `8` HTTP tests in `tests/db-security.test.ts` against a separate non-production test project prior to public launch.
