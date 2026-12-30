# SpendItWise — User Flow & Navigation Audit

**Audit Date:** 2026-12-30  
**Scope:** End-to-end journeys for first-time users, guests, returning users, simple expense trackers, and advanced multi-module users.

---

## 1. Common Task Step Counts (Measured on Live App)

| Task                                      | Path                                                                                          |      Steps / Taps      | Friction Notes                                                                  |
| :---------------------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------: | :------------------------------------------------------------------------------ |
| **Start as guest**                        | Land `/` → popup `Continue as guest`                                                          |       **1 tap**        | Very smooth. No redirect to separate login page.                                |
| **Create first account**                  | `/` → `Add entry` (or `Accounts`) → `Add account` → fill name/type/opening → `Create account` |  **5 taps + typing**   | Clear inline prompt; no silent auto-creation.                                   |
| **Log standard expense (returning user)** | Bottom bar `Add` → Category tile → Keypad digits → `Save expense`                             | **4+ taps** (~6–9 sec) | Fast! Quick-text `"lunch 180"` + `Repeat last expense` reduce it to **2 taps**. |
| **Log income**                            | `Add` → `Income` tab → Amount → Source → `Save income`                                        |  **5 taps + typing**   | Clean pastel-mint amount hero; defaults to first asset account & source.        |
| **Log transfer**                          | `Add` → `Transfer` tab → Amount → From/To → `Save transfer`                                   |  **5 taps + typing**   | Clear note that transfers aren't income/expense.                                |
| **Record credit card payment**            | `More` → `Credit cards` → `Record payment` → Amount → Submit                                  |       **5 taps**       | Clearly states manual record only (no fake bank payment).                       |
| **Edit an expense from Reports**          | `More` → `Reports` → tap row → edit → `Save changes`                                          |       **4 taps**       | **Bug:** blocked for dates older than **30 days** (`EditExpenseDialog.tsx:41`). |
| **Sign in with Email/Password**           | Navigate to `/auth`                                                                           |      **DEAD END**      | Immediately redirects to `/` (`auth.tsx:53–60`)!                                |
| **Reset forgotten password**              | Not available                                                                                 |      **MISSING**       | No `resetPasswordForEmail` UI anywhere.                                         |
| **Delete account**                        | Not available                                                                                 |      **MISSING**       | Plus DB `ON DELETE RESTRICT` blocks cascading deletion for loans/investments.   |

---

## 2. Journey-by-Journey Friction Analysis

### A. Discovery → Login → Registration

- **Strength:** Visitors immediately see the clean Overview shell behind the dismissible Auth popup (`Browse first` works cleanly — no forced redirect!).
- **Friction / Dead Ends:**
  - **Dead `/auth` route (`P1`):** Email/password registration, sign-in, and verification confirmation live in `src/routes/auth.tsx`, which unconditionally redirects to `/` once `loading` becomes `false`. Users have **no way** to use email/password auth even though `PRODUCT_REQUIREMENTS.md` requires it.
  - **Missing Password Recovery (`P1`):** Zero forgot-password or update-password flow.
  - **Guest upgrade error handling gap on `/friends` (`P1`):** Clicking `Save account with Google` on `/friends` calls `upgradeWithGoogle()` without catching/handling `identity_already_exists` (unlike `/profile`, which shows an explicit Account Exists modal).
  - **No Account Deletion (`P1`):** Permanent users cannot delete their account or export-then-erase their financial data.

### B. Onboarding & Personalization

- **Strength:** Module defaults keep **Home** clean (`cards`, `loans`, `recurring`, `investments` default to `false`), and disabling a module hides nav only without deleting balances or removing direct URL access.
- **Friction:**
  - Onboarding dialog was moved off Home into `/profile` (`Personalize setup`) to keep Home clean — **good for calm UI**, but first-time users who dismiss the popup never discover that they can enable **Credit cards**, **Loans**, **Recurring**, or **Investments** unless they open `Profile` or `More`.
  - **Profile `currency` trap (`P1`):** Offers 8 currencies (`INR`, `USD`, `EUR`, …) even though ledger accounts only allow `INR`. Selecting `USD` causes contradictory `$` and `₹` labels on different routes with zero FX conversion.
  - Simple users still trigger **16 Home Supabase requests** including `credit_card_summary`, `loan_summary`, and `complete_net_worth_summary`.

### C. Daily Usage & Mistake Recovery

- **Strength:** `Undo` toast immediately after logging voids via `void_ledger_transaction`; soft-voiding preserves audit history; `OfflineSyncBanner` opens a Drafts Recovery dialog with exact server error messages and per-draft removal.
- **Friction:**
  - **Unconfigured AI disappointment:** Clicking **`Suggest budgets`** (`/budgets`) or **`Get this month's briefing`** (`/insights`) immediately replies `"coming soon"`, yet both sit **above** the user's real budgets and insights.
  - **CSV Import guess-work:** `/import` has no sample CSV download and doesn't list accepted Indian date formats on screen.
  - **Offline direct navigation:** Opening `/reports` (or any unvisited route) while offline produces a **blank page** (`offlineReportsStatus: "empty"`).

### D. Navigation & Information Architecture

- **Mobile 5-Tab Bottom Bar (`Home | Activity | Add | Accounts | More`):** Intuitive, thumb-friendly, native Android feel. No hamburger menu. Secondary routes show a clean back arrow in the header.
- **Desktop Slim Rail (`78px` ↔ `216px`):** Matches approved reference; tooltips present on every icon.
- **Back Navigation Note:** `AppShell.tsx:346` uses `window.history.length > 1 ? window.history.back() : navigate("/")`, which can unexpectedly leave the app if a user lands on `/cards` directly from a bookmark/notification when `history.length > 1` holds an external referrer. Track internal navigation or fall back safely to `/`.
- **Discoverability Gap:** Groups are promised in the `More` sheet description (`"Optional shared expenses & groups"`), yet `/friends` has **zero Groups UI**.

---

## 3. Updated Post-Stabilization Navigation Map (2026-12-30)

```mermaid
flowchart LR
  Visitor["First-time visitor"] --> Home["Overview (/)"]
  Visitor --> Popup["AuthPopup"]
  Popup -->|"Continue as guest"| Home
  Popup -->|"Continue with Google"| OAuth["Google OAuth"]
  Popup -->|"Use email & password"| Auth["/auth (Sign in / Sign up / Verify)"]
  Auth --> Forgot["Forgot password"]
  Forgot --> Reset["/auth?reset=1 (Set new password)"]
  Home --> Activity["Activity (/transactions)"]
  Home --> Add["Add (/add)"]
  Home --> Accounts["Accounts (/accounts)"]
  Home --> More["More sheet"]
  More --> Profile["Profile (/profile: INR locked, Modules, Install PWA)"]
  More --> Secondary["Cards / Loans / Recurring / Investments / Budgets / Wishlist / Reports / Import / Simulator / Friends / Insights"]
  Secondary -->|"Offline unvisited route"| OfflineCard["Branded Offline Fallback (Try again / Overview / Log draft)"]
```

Implemented flow fixes verified on `http://localhost:4173`:

- **`/auth` restored:** Reachable directly or from `AuthPopup` (`Use email & password`), supporting Sign In, Sign Up (10+ char tip + email verification screen), Forgot Password, and `/auth?reset=1` Set New Password.
- **Shared guest-upgrade error handling:** `SessionProvider` handles `identity_already_exists`, network, and disabled-provider errors consistently across `AppShell`, Overview, `Friends`, `Profile`, and `/auth`.
- **`EditExpenseDialog` date cap:** Expanded from `30` days to `365` days (matching `/add` and `TransactionDialog`).
- **Offline fallback & draft protection:** Direct unvisited offline routes render a branded recovery card; removing an unsynced draft requires confirmation; expired-session sync errors keep drafts stored and prompt sign-in.
- **Honest UI copy:** `More` sheet Friends description updated to `"Leaderboard, cheers & per-friend sharing"`; unconfigured AI panels collapsed below real content with `Coming soon` badges.
- **Still pending approval:** Self-service account deletion flow (`SW-P1-03`).
