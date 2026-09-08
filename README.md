# SpendWise

Build a personal finance tracking app called "SpendWise" (or let me pick a name) — a responsive web app that works seamlessly on mobile, tablet, and desktop.

Core Features:

1. Expense Logging (keep this fast — 2 taps max)

Quick-add screen: tap a category icon (grid layout) → enter amount on a numeric keypad → optional note → Save

Default date to "today," with an option to backdate

Recently-used categories pinned at the top

Default categories: Food, Transport, Rent, Shopping, Entertainment, Health, Alcohol, Tobacco, Subscriptions, Other — plus ability for users to add custom categories with icons

Tag each category internally as essential, discretionary, or health-risk (used later for advice/nudges)

2. Budgets

Users set a monthly budget per category

Visual progress bars showing spent vs. limit, color-coded (green/yellow/red as they approach the limit)

Push/in-app notification when a category nears or exceeds its budget

3. Reports

Weekly report: total spent vs. budget, top 3 categories, % change vs. previous week, points earned

Monthly report: full category breakdown (bar and pie charts), budget vs. actual, spending trend line across the month, health-risk/discretionary category summary, leaderboard position among friends

Auto-generate monthly report on the 1st of each month

Allow export as PDF or CSV

4. Points & Gamification

Award points for staying under budget, reducing spend vs. previous month, and logging consistently (streaks)

Points formula: reward proportional to how much under budget a user stays in each category

Show current streak (days logged, days under budget) with simple badges/tiers (Bronze/Silver/Gold)

5. Smart Advice / Nudges

Rule-based system that triggers gentle, factual (non-preachy) messages:

If spend/frequency in a health-risk category (alcohol, tobacco) increases notably vs. previous period, show a supportive health-conscious tip

If spend in discretionary categories spikes, suggest a small actionable change

Always pair any warning with positive reinforcement when the user improves

Nudges should appear in a dedicated "Insights" section, not interrupt the logging flow

6. Friends & Social

Friend requests (send/accept/decline), friend list

Per-friendship privacy setting: user chooses to share "full detail" or "summary only" (points/streaks only, no raw amounts) with each friend individually

Friends leaderboard: ranks by points, resets weekly and monthly (not all-time, to keep it motivating)

Shared/group budgets: create a group (e.g., trip, roommates) where multiple users log expenses against one shared budget, with even or custom split logic

Lightweight social reactions (cheer/encourage) on friends' milestones — no shaming, no negative reactions

Optional anonymous mode for leaderboard participation

Design requirements:

Fully responsive: clean layout on mobile, tablet, and desktop (test breakpoints for all three)

Clean, modern, minimal UI — finance apps succeed when logging feels effortless

Dark mode support

The "Add Expense" screen must stay minimal — no charts, no warnings, no clutter — to keep logging fast

Use clear data visualizations (bar charts, pie charts, progress bars, trend lines) for reports and insights

Bottom navigation bar on mobile/tablet (Home, Add, Reports, Friends, Profile); sidebar navigation on desktop

Data structure (for reference):

Users: profile, avatar

Expenses: user, amount, category, note, date

Categories: name, icon, type (essential/discretionary/health-risk), custom or default

Budgets: user, category, month, limit

Friendships: user, friend, status, privacy setting

Shared budgets: group name, members, category, limit, individual contributions

Points log: user, points, reason, date

Reports: user, period type, period range, cached summary data

Please set up authentication (email/password + optionally Google sign-in) and a database to persist all this data.

Generate complete Supabase schema, Row Level Security policies, database migrations, TypeScript types, and API integrations. Use production-ready architecture and responsive design. Create sample seed data for testing.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/8890555b-83d6-4509-b0c0-d8417cb54947).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
