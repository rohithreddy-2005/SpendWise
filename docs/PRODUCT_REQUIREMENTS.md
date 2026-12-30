# SpendItWise — Product Requirements Document

**Last Updated:** 2026-12-30  
**Status:** Active Blueprint (Phases 1A–3E Implemented on Localhost Dev DB `oxsnubephyhdpjrldzqz`; Live AI API, Vercel Deploy & `main` Merge Postponed)

---

## 1. Brand Identity

- **Official Product Name:** SpendItWise
- **Tagline:** _Your financial life, simplified._
- **Future Deployment URL:** `https://spenditwise.vercel.app`
- **Identity:** Premium international fintech identity
- **Initial Language:** English
- **Initial Currency:** INR (`₹`, Indian `en-IN` grouping and formatting)
- **Repository / Supabase Project:** Existing repo and Supabase project (`oxsnubephyhdpjrldzqz`) remain unchanged (not renamed).

---

## 2. Product Vision & Principles

SpendItWise is a **completely free, privacy-first, comprehensive personal financial management PWA**.

- Simple enough for someone recording everyday expenses in ~10 seconds.
- Capable enough to support full personal financial management for experienced users.
- **No paid feature locks.**
- **No permanent feature restrictions based on occupation or lifestyle.**
- **Private individual financial workspaces by default.**
- **Optional social features only with explicit per-side sharing consent** (never exposing private account balances, income, or account metadata).
- **Never request banking passwords, full card numbers, UPI PINs, or OTPs.**

---

## 3. Target Audience

- Students
- Working professionals
- Freelancers
- Self-employed individuals
- Everyday users
- Advanced financial users

---

## 4. Confirmed User Experience Direction

- Personalized onboarding based on financial goals (Phase 2C+).
- Optional lifestyle or occupation selection — strictly for tailored defaults, never locking features.
- Simple experience by default with individually customizable advanced modules (Phase 2C+).
- Quick transaction entry (~10 seconds for a standard expense) with optional advanced details tucked out of the way.
- Authentication options: **Google OAuth**, **email/password**, and **guest mode** (with safe guest-to-Google upgrade via `linkIdentity`).
- Offline transaction drafts with safe idempotent synchronization in a future PWA phase.

---

## 5. Complete Product Feature Scope

### Phase 2A & 2B (Current Scope)

- Unified financial ledger and exact monetary arithmetic (single authoritative source of truth).
- Financial accounts (`cash`, `savings_bank`, `current_bank`, `digital_wallet`, `custom`) with opening balances, reconciliation adjustments, and safe archiving.
- Income tracking (`Salary`, `Pocket money`, `Allowance`, `Freelance`, `Business / Self-employment`, `Gifts`, `Other income`, plus custom sources).
- Expense tracking integrated cleanly with the unified ledger, existing categories, budgets, reports, wishlist, gamification, and groups.
- Atomic account-to-account transfers (excluded from income/expense totals).
- Refund and balance-adjustment support.
- Unified transaction history (type/account/category/date filters, search, sorting, pagination, edit, void/reverse).
- Quick transaction entry (`Expense`, `Income`, `Transfer`) with duplicate-submit protection and draft preservation.
- Accurate dashboard summaries distinguishing **Available money** from **Monthly surplus (Income − Expenses)**.

### Implemented Roadmap Features (Phases 2C–3E)

- Full brand & visual redesign (Emerald light + Obsidian dark themes) — **Implemented (Phase 2C)**.
- Personalized onboarding & customizable module toggles — **Implemented (Phase 2C/2D)**.
- Credit cards (purchases, billing cycles, frozen statements, repayments, cashback/rewards, overpayments) — **Implemented (Phase 2E, optional module)**.
- Loans, debts, and EMIs (disbursal, principal/interest split, estimated schedules, receivables, forgiveness/write-offs) — **Implemented (Phase 2E, optional module)**.
- Recurring transactions, reminders, bounded auto-recording & unified financial calendar — **Implemented (Phase 3A, optional module)**.
- Manual investment portfolio management (exact-micro units, buys, sells, dividends, realized gain/loss, manual valuations — no live market data APIs) — **Implemented (Phase 3B, optional module)**.
- Complete net worth (`complete_net_worth_summary` — cash + investments + receivables − liabilities, zero double-counting) — **Implemented (Phase 3B)**.
- CSV bank statement imports (client-side RFC-4180 parsing, column mapping, duplicate protection, no auto bank sync) — **Implemented (Phase 3C)**.
- Savings goals (unified with Plan to Buy) & deterministic financial simulator (loan prepayment + SIP/goal projection) — **Implemented (Phase 3D)**.
- PWA manifest, minimal app-shell service worker (never caches auth/API), and per-user offline draft queue with idempotent sync — **Implemented (Phase 3E)**.

### Postponed (Awaiting Explicit Request)

- AI chatbot & proactive personalized insights (live provider key via `src/lib/ai.server.ts`).
- Vercel production deployment & public launch (`main` merge).

---

## 6. Approved Design Direction (Implemented — Reference-Refined Soft Pastel System)

Premium minimalist fintech UI/UX with self-hosted **Inter Variable** (100% offline, tabular lining numerals, zero serif/monospace/uppercase noise), slim dark desktop rail framing a `28px`-rounded workspace, native Android 5-tab bottom bar (**Home | Activity | Add | Accounts | More**), soft pastel financial summary cards, minimal borders/shadows, and independently crafted Light and Dark tonal surfaces.

### Light Mode (Workspace inside `#141517` slim desktop rail)

| Token          | Hex       |
| :------------- | :-------- |
| Workspace bg   | `#FFFFFF` |
| Elevated       | `#F4F5F7` |
| Desktop rail   | `#141517` |
| Primary text   | `#141517` |
| Secondary text | `#5F646D` |
| Divider        | `#EDEEF0` |
| Pastel Blue    | `#E3EFFB` |
| Pastel Lavender| `#ECE5F6` |
| Pastel Mint    | `#DFF3E4` |
| Pastel Cream   | `#F7F1D9` |
| Pastel Peach   | `#F8E4DC` |
| Feature Card   | `#16171A` |

### Dark Mode (Workspace inside `#0A0B0D` slim desktop rail)

| Token          | Hex       |
| :------------- | :-------- |
| Workspace bg   | `#16181C` |
| Surface        | `#1D2026` |
| Elevated       | `#252830` |
| Desktop rail   | `#0A0B0D` |
| Primary text   | `#F3F4F6` |
| Secondary text | `#A2A7B1` |
| Divider        | `#2A2D35` |
| Muted Blue     | `#223547` |
| Muted Lavender | `#312940` |
| Muted Mint     | `#1F362B` |
| Muted Cream    | `#383323` |
| Muted Peach    | `#422D27` |
| Feature Card   | `#24272E` |

---

## 7. Non-Goals & Technical Constraints

- Stay on existing stack: React + TypeScript + TanStack Start / Router / Query + Nitro + Tailwind CSS + shadcn/ui + Supabase PostgreSQL.
- Free tier only on localhost pre-launch (`oxsnubephyhdpjrldzqz`).
- No Docker, no extra Supabase projects, no paid services, no automatic bank sync, no live market data APIs, no live AI APIs until explicitly approved.
