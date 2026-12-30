# SpendItWise — User Flow & Navigation Audit

**Audit Date:** 2026-12-30  
**Scope:** End-to-end journeys for first-time users, guests, returning users, simple expense trackers, and advanced multi-module users (updated post-Wave-3–4).

---

## 1. Common Task Step Counts (Verified on Live App)

| Task                                      | Path                                                                                          |      Steps / Taps      | Post-Wave-3–4 Status                                                                                                                         |
| :---------------------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------: | :------------------------------------------------------------------------------------------------------------------------------------------- |
| **Start as guest**                        | Land `/` → popup `Continue as guest`                                                          |       **1 tap**        | Smooth; no redirect to separate login page.                                                                                                  |
| **Create first account**                  | `/` → `Add entry` (or `Accounts`) → `Add account` → fill name/type/opening → `Create account` |  **5 taps + typing**   | Clear inline prompt; no silent auto-creation.                                                                                                |
| **Log standard expense (returning user)** | Bottom bar `Add` → Category tile → Keypad digits → `Save expense`                             | **4+ taps** (~6–9 sec) | Quick-text `"lunch 180"` + `Repeat last expense` reduce to **2 taps**.                                                                       |
| **Log income**                            | `Add` → `Income` tab → Amount → Source → `Save income`                                        |  **5 taps + typing**   | Clean pastel-mint hero; defaults to first asset account & source.                                                                            |
| **Log transfer**                          | `Add` → `Transfer` tab → Amount → From/To → `Save transfer`                                   |  **5 taps + typing**   | Clear note that transfers are excluded from income/expenses.                                                                                 |
| **Record credit card payment**            | `More` → `Credit cards` → `Record payment` → Amount → Submit                                  |       **5 taps**       | Verified in `e2e/phase2e.spec.ts` (manual record only).                                                                                      |
| **Edit an expense from Reports/Activity** | `More` → `Reports` or `Activity` → tap row → edit → `Save changes`                            |       **4 taps**       | **Fixed:** arbitrary 365-day cap removed (`minDate = "1900-01-01"`).                                                                         |
| **Sign in with Email/Password**           | `AuthPopup` → `Use email & password` → `/auth`                                                |       **2 taps**       | **Fixed:** `/auth` reachable for logged-out visitors and guests (`linkIdentity`).                                                            |
| **Reset forgotten password**              | `/auth` → `Forgot password?` → email link → `/auth?reset=1`                                   |       **2 taps**       | **Fixed:** UI + `PASSWORD_RECOVERY` handler implemented (live email click unrun).                                                            |
| **Import CSV statements**                 | `More` → `CSV import` → `Download sample CSV` / drop file → preview                           |       **3 taps**       | **Improved:** sample CSV download + accepted Indian date formats listed on screen.                                                           |
| **Delete account**                        | Not yet enabled                                                                               |   **Proposal ready**   | Single-TX SQL ready in [ACCOUNT_DELETION_PROPOSAL.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/ACCOUNT_DELETION_PROPOSAL.md). |

---

## 2. Journey Fixes Completed (Waves 1–4)

- **Discovery → Auth / Guest Upgrade (`SW-P1-01`, `SW-P1-02`, `SW-P1-08`):** `/auth` is reachable directly and from `AuthPopup` (`Use email & password`), stays open for guests so they can upgrade via Google or Email without losing data (verified in `e2e/smoke.spec.ts` step 9), handles `PASSWORD_RECOVERY` / `?reset=1`, and routes `identity_already_exists` through a single shared modal in `SessionProvider`.
- **Onboarding & Module Discovery:** New users who haven't completed onboarding see a clear **`Customize`** text label beside the sliders icon on `/` (`src/routes/index.tsx`). Hidden modules keep balances intact in net worth and stay reachable by direct URL.
- **Historical Editing (`SW-P2-04` + 365-day cap removal):** Verified live `record_ledger_transaction` and `update_ledger_transaction` enforce only `opening_balance_date`, `refund >= expense`, and `expense <= earliest_refund` (no 365-day SQL cap). Both `EditExpenseDialog.tsx` and `add.tsx` now allow dates back to `1900-01-01` (still capped at `+1` day IST).
- **Daily Clarity & Mistake Recovery:** AI stubs (`Auto-budget`, `AI money coach`) sit collapsed below real financial data with `Coming soon` badges. `OfflineSyncBanner` prompts before discarding unsynced drafts and guides re-authentication when a session expires. `/recurring` renamed `"Run auto-due"` → `"Check due rules"`. `/simulator` explicitly notes `"Example values only — does not read your tracked loans or alter balances."`
- **Navigation Safety (`SW-P3-08`, `SW-P2-08`):** External-referrer back-arrow guard added in `AppShell.tsx`. `More` sheet Friends description updated to `"Leaderboard, cheers & per-friend sharing"` (no false promise of missing Groups UI).
- **Remaining Gap:** Self-service account deletion UI/RPC awaits approval of [ACCOUNT_DELETION_PROPOSAL.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/ACCOUNT_DELETION_PROPOSAL.md).

---

## 3. Updated User Flow & Navigation Map (Post-Wave-4)

```mermaid
flowchart LR
  Visitor["First-time visitor"] --> Home["Overview (/) · Customize cue"]
  Visitor --> Popup["AuthPopup"]
  Popup -->|"Continue as guest"| Home
  Popup -->|"Continue with Google"| OAuth["Google OAuth"]
  Popup -->|"Use email & password"| Auth["/auth (Sign in / Sign up / Verify)"]
  Auth --> Forgot["Forgot password"]
  Forgot --> Reset["/auth?reset=1 (Set new password)"]
  Home --> Activity["Activity (/transactions)"]
  Home --> Add["Add (/add · 1900+ dates)"]
  Home --> Accounts["Accounts (/accounts)"]
  Home --> More["More sheet"]
  More --> Profile["Profile (/profile: INR locked, Modules, Install PWA)"]
  More --> Secondary["Cards / Loans / Recurring / Investments / Budgets / Wishlist / Reports / Import / Simulator / Friends / Insights"]
  Secondary -->|"Offline unvisited route"| OfflineCard["Branded Offline Fallback (Try again / Overview / Log draft)"]
  Profile -.->|"Pending SW-P1-03 approval"| DeleteAcct["Atomic delete_my_account() + CSV Export"]
```
