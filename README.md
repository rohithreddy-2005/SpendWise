# SpendWise

SpendWise is a modern personal finance tracking web application designed for fast and effortless expense tracking, budget management, visual reports, and financial goal tracking.

---

## Features

- **Fast Expense Logging**: Quick-add interface with customizable categories, category tagging (essential, discretionary, health-conscious), custom notes, and date selection.
- **Budgeting & Alerts**: Category-based monthly limits with visual progress meters, nearing/exceeding indicators, and auto-budget planning.
- **Reports & Visualizations**: Interactive weekly and monthly breakdown charts (category share, spending trends over time, discretionary ratios).
- **Plan to Buy (Wishlist)**: Goal-oriented purchase planning without guilt. Set target dates and target amounts, track visual progress bars, calculate needed monthly savings, and mark as bought (logging as an expense and earning points). Full privacy, owner-only RLS, and 200 active item limit.
- **Gamification & Streaks**: Earn points for logging consistently and staying under budget, with tier badges (Bronze, Silver, Gold).
- **Friends & Shared Expenses**: Connect with friends, track leaderboard standings with privacy controls (share summaries vs. full details), and manage shared expenses.
- **Currency & Localization**: Indian Rupee (`INR` / `₹`) as the default currency with Indian number grouping (`₹1,00,000`) across all screens, charts, and exports. Full support for 8 global currencies (`INR`, `USD`, `EUR`, `GBP`, `AUD`, `CAD`, `SEK`, `BRL`) with locale-aware formatting.
- **Provider-Agnostic AI Ready**: Architecture designed for plug-and-play AI assistants (spending coaching, smart budgeting suggestions, receipt extraction).

---

## Tech Stack

- **Framework**: [TanStack Start](https://tanstack.com/start) (Full-stack React framework with SSR and server functions)
- **Routing**: [TanStack Router](https://tanstack.com/router) (Type-safe client & server routing)
- **State Management & Data Fetching**: [TanStack Query](https://tanstack.com/query)
- **UI & Styling**: React 19, [Tailwind CSS v4](https://tailwindcss.com), [Lucide React](https://lucide.dev) icons, [Sonner](https://sonner.emilkowal.ski) toasts
- **Charts**: [Recharts](https://recharts.org)
- **Backend & Database**: [Supabase](https://supabase.com) (PostgreSQL with Row Level Security, Supabase Auth)
- **Server Engine**: [Nitro](https://nitro.unjs.io)
- **Build Tool**: [Vite 8](https://vite.dev) with TypeScript

---

## Local Setup

### Prerequisites

- [Node.js](https://nodejs.org/) (v20.x or higher recommended)
- `npm` (v10.x or higher)

### 1. Clone the repository and install dependencies

```bash
git clone <repository-url>
cd SpendWise
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `.env` and configure your Supabase project credentials (see [Environment Variables](#environment-variables)).

### 3. Start the Development Server

```bash
npm run dev
```

The application will be available at `http://localhost:8080`.

### 4. Build for Production

```bash
npm run build
```

---

## Environment Variables

The application requires the following environment variables defined in `.env`:

| Variable                        | Description                                                             |
| ------------------------------- | ----------------------------------------------------------------------- |
| `SUPABASE_URL`                  | Your Supabase project URL (e.g. `https://your-ref.supabase.co`)         |
| `SUPABASE_PROJECT_ID`           | Your Supabase project reference ID                                      |
| `SUPABASE_PUBLISHABLE_KEY`      | Supabase anon/publishable API key                                       |
| `SUPABASE_SERVICE_ROLE_KEY`     | Supabase service role key (used server-side only for admin operations)  |
| `VITE_SUPABASE_URL`             | Client-exposed Supabase project URL                                     |
| `VITE_SUPABASE_PROJECT_ID`      | Client-exposed Supabase project reference ID                            |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client-exposed Supabase anon/publishable API key                        |
| `VITE_AUTH_REDIRECT_URL`        | Client redirect URL after authentication (e.g. `http://localhost:8080`) |
| `AI_API_KEY`                    | _(Optional)_ API key for AI features once an AI provider is added       |
| `AI_MODEL`                      | _(Optional)_ Model identifier for AI features                           |

---

## Database & Migrations

Database migrations are located in `supabase/migrations/`.

### Applying Migrations via Supabase CLI

1. Install or run the Supabase CLI:

   ```bash
   npx supabase login
   ```

2. Link your local project to your remote Supabase instance:

   ```bash
   npx supabase link --project-ref your-project-ref
   ```

3. Push the migrations to your remote database:

   ```bash
   npx supabase db push
   ```

All required tables (`profiles`, `categories`, `expenses`, `budgets`, `friendships`, `groups`, `group_members`, `points_log`, `reactions`, `reports`, `blocks`, `user_badges`, `wishlist_items`) along with Row Level Security (RLS) policies and functions will be applied.

---

## Guest Mode (Anonymous Sessions)

SpendWise features seamless **Guest Mode** powered by Supabase Anonymous Authentication. First-time visitors land directly on the dashboard with full expense logging and budgeting capabilities without encountering a login screen.

### How It Works

1. **Instant Onboarding**: On initial visit, SpendWise creates an anonymous session via `supabase.auth.signInAnonymously()`. React StrictMode singleton guards ensure only one guest account is created per browser.
2. **Device-Local Data**: Guests can log expenses, track monthly budgets, plan future purchases with the wishlist, view analytics, and earn gamification badges. All records are tied to their temporary `user.id`.
3. **Seamless Account Upgrade**:
   - **Email & Password**: When a guest creates an account via `/auth`, `supabase.auth.updateUser({ email, password })` upgrades the existing user record in place. All logged expenses, budgets, wishlist items, and history remain intact.
   - **Google OAuth**: Guests can click "Save account with Google", which invokes `supabase.auth.linkIdentity({ provider: 'google' })` to attach Google credentials directly to their current session without data loss.
4. **Sign-In Replacement Safety**: If a guest chooses to sign in to an _existing_ account, a confirmation modal warns them that un-upgraded device data will not merge and will be replaced.
5. **Server-Side Social Restrictions**:
   - Migration `supabase/migrations/20261014220000_guest_mode_server_enforcement.sql` enforces database-level RLS policies and triggers.
   - Guests cannot send friend requests, send cheers/reactions, search for people, claim custom usernames, or appear on the leaderboard.
   - A `BEFORE UPDATE` trigger on `public.profiles` blocks guests from altering their username or setting profile privacy away from `'private'`.

### Required Supabase Dashboard Settings

To support Guest Mode and in-place upgrades, enable these two settings in your Supabase project dashboard:

1. **Allow Anonymous Sign-ins**:
   - Navigate to: **Authentication** → **Providers** → **Anonymous**.
   - Toggle **Enable Anonymous Sign-ins** to **ON**.
2. **Allow Manual Linking**:
   - Navigate to: **Authentication** → **Advanced Settings** (or **Configuration**).
   - Toggle **Allow Manual Linking** to **ON**. This allows `linkIdentity` to connect Google OAuth accounts to active guest sessions.

### Production Abuse Prevention (CAPTCHA)

Before launching SpendWise to public traffic, it is strongly recommended to enable bot protection for anonymous endpoints:

- In Supabase Dashboard, navigate to **Authentication** → **Bot Protection / Security**.
- Enable **Cloudflare Turnstile** or **hCaptcha** to protect `signInAnonymously()` from automated spam creation.

### Maintenance & Inactive Guest Cleanup (Documentation Only)

To prevent orphaned guest records from accumulating indefinitely, you can schedule a periodic cleanup query (e.g., via `pg_cron` or Supabase Scheduled Functions):

```sql
-- Periodic cleanup for stale anonymous sessions (run weekly or monthly)
-- Cascades automatically to public.profiles, public.expenses, and public.budgets
DELETE FROM auth.users
WHERE is_anonymous = true
  AND last_sign_in_at < NOW() - INTERVAL '30 days';
```
