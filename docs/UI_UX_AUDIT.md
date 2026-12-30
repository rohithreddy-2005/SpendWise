# SpendItWise — UI/UX, Responsive & Accessibility Audit

**Audit Date:** 2026-12-30  
**Visual Benchmark:** Approved reference-refined soft pastel + slim `#141517` dark desktop rail + `28px`-rounded workspace + offline **Inter Variable**.  
**Evidence:** Live production build at `http://localhost:4173` — `e2e/redesign-audit.spec.ts` (`OVERFLOWS: []`), `scratch/live_audit.mjs` (all 9 secondary routes × `320/360/390/1440px`, `OVERFLOWS: []`), and visual inspection of screenshots across all 16 routes.

---

## 1. Typography, Color & Brand Consistency

- **Self-hosted Inter Variable:** Verified `LOADED_FONTS: ["Inter","Inter"]` (`latin` + `latin-ext` covering `₹`), `0` requests to `fonts.googleapis.com` / `fonts.gstatic.com`.
- **Legacy class sweep:** **0** leftover `font-display`, `font-mono`, `shadow-jar`, `shadow-lift`, `shadow-gold`, `shadow-card`, `uppercase`, or `tracking-*` occurrences across all `src/routes/*.tsx` and app `src/components/*.tsx` (only 5 untouched shadcn primitives contain internal utilities).
- **Brand mark & icons:** Consistent stacked-chevron cream/obsidian `<BrandMark />`, `spenditwise-icon.svg`, maskable Android icon, `apple-touch-icon.png`, and `favicon.ico`. Missing Lucide icons (`Percent`, `Briefcase`, `FileMinus2`, `TrendingDown`, `Coins`, `Wallet`, etc.) are mapped cleanly.
- **Residual copy inconsistency:** `/wishlist` subtitle still mentions `"a jar"` (`"Give every big purchase a timeline and a jar."`) — legacy wording from pre-redesign UI.

---

## 2. Screen-by-Screen Screenshot Findings

| Route                   | Desktop Light (`1440px`) | Desktop Dark (`1440px`) |     Mobile Light/Dark (`320–390px`)     | Key Issues Spotted                                                                                                                                                            |
| :---------------------- | :----------------------: | :---------------------: | :-------------------------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`/` (Overview)**      |        Inspected         |        Inspected        | Inspected (`320/360/390/768/1024/1920`) | Gorgeous reference fidelity, exact math, clean empty state, crisp `%`/`Briefcase` icons, zero `320px` clipping. Sparkline silently caps at `120` tx.                          |
| **`/transactions`**     |        Inspected         |  Overflow checked only  |      Overflow checked (`320–1920`)      | Clean borderless table, pill search & filter chips, crisp red/green amounts.                                                                                                  |
| **`/add`**              |     Overflow checked     |    Overflow checked     |        Inspected (`390px` Light)        | Fast 3-tab pill, pastel Repeat-last card, dark category tiles, bottom-center toast avoids blocking tabs.                                                                      |
| **`/accounts`**         |        Inspected         |    Overflow checked     |            Overflow checked             | Clean 3 pastel cards, symmetrical `Activity`/`Reconcile`/`Edit`/`Archive` buttons.                                                                                            |
| **`/cards`**            |        Inspected         |    Overflow checked     |        Inspected (`390px` Dark)         | Crisp cream selected card with subtle `ring-1`, dark `"Next statement due"` card with `"Review & record payment"`, clear `"Not spendable cash"` label.                        |
| **`/reports`**          |        Inspected         |    Overflow checked     |            Overflow checked             | Clean single heading, Inter Recharts bar & donut, pastel summary strip. Native `<input type="month">` renders `"December , 2026"` awkward comma on Chrome desktop.            |
| **`/profile`**          |     Overflow checked     |    Overflow checked     |    Inspected (`390px` Light & Dark)     | Clean pastel-blue guest card, Material 3 `role="switch"` toggles, Achievements/Streaks cleanly relocated here. **Bug:** currency selector allows unsupported non-INR options. |
| **`/budgets`**          |        Inspected         |    **Not captured**     |      Overflow checked (`320–1440`)      | **UX issue:** unconfigured `Auto-budget` AI panel dominates above the fold. **13** `Save` buttons are **`32px`** tall.                                                        |
| **`/wishlist`**         |        Inspected         |    **Not captured**     |            Overflow checked             | Pastel Lavender/Mint/Blue strip looks great; leftover `"jar"` copy; filter pills are **`28px`** tall; `"Plan your first purchase"` is **`32px`**.                             |
| **`/recurring`**        |        Inspected         |    **Not captured**     |            Overflow checked             | Clean empty state & tab strip; tabs are **`32px`** tall; `"Run auto-due"` wording is slightly technical.                                                                      |
| **`/loans`**            |        Inspected         |    **Not captured**     |            Overflow checked             | Cohesive 4-pastel summary row; filter tabs are **`32px`** tall.                                                                                                               |
| **`/investments`**      |        Inspected         |    **Not captured**     |            Overflow checked             | Crisp 4-pastel summary row; `₹0` baseline misaligned across cards with vs without subtitles.                                                                                  |
| **`/import`**           |        Inspected         |    **Not captured**     |            Overflow checked             | Clean drop zone; lacks sample CSV download & accepted date format hints.                                                                                                      |
| **`/simulator`**        |        Inspected         |    **Not captured**     |            Overflow checked             | Clean calculator layout; tabs **`32px`** tall; default `500000` values should clarify `"Example inputs"`.                                                                     |
| **`/friends`**          |        Inspected         |    **Not captured**     |            Overflow checked             | Clean guest lock state; `More` sheet promises `"groups"` which do not exist here.                                                                                             |
| **`/insights`**         |        Inspected         |    **Not captured**     |            Overflow checked             | **UX issue:** unconfigured `Your AI coach` card dominates above the fold; quick-prompt chips are **`34px`** tall.                                                             |
| **`All modules` sheet** |           N/A            |           N/A           |        Inspected (`390px` Light)        | Crisp pastel icon tiles, `Install SpendItWise`, `Save with Google`.                                                                                                           |
| **`AuthPopup`**         |   Inspected (`1440px`)   |    **Not captured**     |        Checked via `pwa-mobile`         | Single clean top-bar `"Sign in"` pill, crisp BrandMark; lacks email/password link.                                                                                            |

_(Explicit note: Dark mode screenshots for the 8 secondary routes `/budgets`–`/insights`, and physical Android hardware rendering/keyboard overlap tests, were **not** performed.)_

---

## 3. Accessibility & WCAG 2.2 AA Audit

| Check                                                  |         Result         | Details                                                                                                                                                                                                                       |
| :----------------------------------------------------- | :--------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unnamed buttons / links (9 audited secondary routes)   |      **0 issues**      | Every button & link exposes text or `aria-label`.                                                                                                                                                                             |
| Unlabeled form inputs (9 audited secondary routes)     |      **0 issues**      | Every input has matching `<label for>` or `aria-label`/`placeholder`.                                                                                                                                                         |
| Primary contrast (Light mode)                          |   **12.77–18.27:1**    | `.pastel-blue` `13.85`, `.pastel-cream` `13.04`, `.pastel-mint` `12.77`, `.pastel-peach` `12.84`, `.dark-feature-card` `17.92`, `main` `18.27` (all AAA).                                                                     |
| Primary contrast (Dark mode)                           |   **11.09–16.15:1**    | `.pastel-blue` `11.18`, `.pastel-cream` `11.14`, `.pastel-mint` `11.44`, `.pastel-peach` `11.09`, `.dark-feature-card` `13.83`, `main` `16.15` (all AAA).                                                                     |
| Secondary `.pastel-sub` / `.dark-feature-sub` contrast |   **PASS (AA+/AAA)**   | Measured directly post-stabilization: Light `.pastel-sub` **`6.06–6.94:1`**, Light `.dark-feature-sub` **`7.95:1`**, Dark `.pastel-sub` **`6.95–7.10:1`**, Dark `.dark-feature-sub` **`6.65:1`**.                             |
| Heading hierarchy                                      |     **Minor note**     | `PageTitle` uses `sr-only <h2>`; `/wishlist` empty state jumps to `<h3>` (`H1 → H2 → H3` OK).                                                                                                                                 |
| Touch targets (`48px` Android target)                  | **Improved (partial)** | `/budgets` `Save` buttons raised from `32px` → **`44px`** (`saveHeightPx: 44` verified). Secondary tabs/chips (`/wishlist` `28px`, `/recurring`/`/loans`/`/simulator` `32px`, `/insights` chips `34px`) remain Wave 3 polish. |
| Chart text alternatives                                |      **Partial**       | Recharts `<ResponsiveContainer>` lacks accessible summary table/caption for screen readers.                                                                                                                                   |
| Keyboard trap / modal focus / screen reader            |     **UNVERIFIED**     | Radix dialogs manage focus natively, but manual VoiceOver/TalkBack & full tab-order sweep was not executed.                                                                                                                   |
| Reduced motion                                         |    **Implemented**     | `@media (prefers-reduced-motion: reduce)` globally disables transitions/animations; Recharts respects `usePrefersReducedMotion()`.                                                                                            |

---

## 4. Mobile Android & PWA Native Feel

- **What feels native:** Edge-to-edge canvas, `viewport-fit=cover` safe-area insets, `overscroll-behavior-y: contain`, `16px` mobile inputs preventing iOS/Android zoom, 5-tab bottom bar with rounded active blue indicator pill, bottom-center toasts above nav bar, standalone manifest (`#141517`/`#FFFFFF`), offline Inter font.
- **What still feels web-like:**
  - `28–34px` pill tabs and `Save` buttons on secondary routes.
  - Native `<input type="month">` rendering awkward `"December , 2026"` spacing on Chrome.
  - Blank page on direct offline load of unvisited routes (`/reports`).
  - No `"New version available — Reload"` toast when `sw.js` updates.
  - **Physical Android device** (WebAPK icon, splash screen, soft keyboard pushing bottom inputs, Android gesture back button) remains **UNVERIFIED**.
