# SpendWise

SpendWise is a modern personal finance tracking web application designed for fast and effortless expense tracking, budget management, visual reports, and financial goal tracking.

---

## Features

- **Fast Expense Logging**: Quick-add interface with customizable categories, category tagging (essential, discretionary, health-conscious), custom notes, and date selection.
- **Budgeting & Alerts**: Category-based monthly limits with visual progress meters, nearing/exceeding indicators, and auto-budget planning.
- **Reports & Visualizations**: Interactive weekly and monthly breakdown charts (category share, spending trends over time, discretionary ratios).
- **Gamification & Streaks**: Earn points for logging consistently and staying under budget, with tier badges (Bronze, Silver, Gold).
- **Friends & Shared Expenses**: Connect with friends, track leaderboard standings with privacy controls (share summaries vs. full details), and manage shared expenses.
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

| Variable | Description |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL (e.g. `https://your-ref.supabase.co`) |
| `SUPABASE_PROJECT_ID` | Your Supabase project reference ID |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase anon/publishable API key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (used server-side only for admin operations) |
| `VITE_SUPABASE_URL` | Client-exposed Supabase project URL |
| `VITE_SUPABASE_PROJECT_ID` | Client-exposed Supabase project reference ID |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client-exposed Supabase anon/publishable API key |
| `VITE_AUTH_REDIRECT_URL` | Client redirect URL after authentication (e.g. `http://localhost:8080`) |
| `AI_API_KEY` | *(Optional)* API key for AI features once an AI provider is added |
| `AI_MODEL` | *(Optional)* Model identifier for AI features |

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

All required tables (`profiles`, `categories`, `expenses`, `budgets`, `friendships`, `groups`, `group_members`, `points_log`, `reactions`, `reports`, `blocks`, `user_badges`) along with Row Level Security (RLS) policies and functions will be applied.
