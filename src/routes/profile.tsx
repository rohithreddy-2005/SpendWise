import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, LogOut, Monitor, Moon, Sparkles, Sun } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { InstallAppButton } from "@/components/InstallAppButton";
import { OnboardingDialog } from "@/components/OnboardingDialog";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import {
  ALL_MODULE_KEYS,
  DEFAULT_USER_PREFERENCES,
  LIFESTYLE_OPTIONS,
  MODULE_META,
  useSaveUserPreferences,
  useUserPreferences,
  type ModuleKey,
} from "@/lib/preferences";
import {
  useCategories,
  usePoints,
  usePrivateProfile,
  useProfile,
  useRecentExpenses,
  useUpdateProfile,
} from "@/lib/data";
import {
  addDays,
  formatMoney,
  isUuid,
  monthKey,
  TIER_CLASS,
  tierFor,
  toISODate,
} from "@/lib/spendwise";
import {
  normalizeUsername,
  PRIVACY_COPY,
  useSetUsername,
  useUsernameCheck,
  type PrivacyMode,
} from "@/lib/social";
import { applyTheme, readTheme, type ThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/profile")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Profile & settings — SpendItWise" },
      {
        name: "description",
        content:
          "Set your display name and currency, choose light or dark mode, customize workspace modules, and manage your account.",
      },
      { property: "og:title", content: "Profile & settings — SpendItWise" },
      {
        property: "og:description",
        content: "Display name, currency, theme, privacy and demo data in one place.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Profile">
      <ProfilePage />
    </AppShell>
  ),
});

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SEK", "BRL"];

function ProfilePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, isGuest, signOut, upgradeWithGoogle, signInWithGoogle, openAuthModal } =
    useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: privateProfile } = usePrivateProfile(user?.id);
  const { data: prefs, isLoading: prefsLoading } = useUserPreferences(user?.id);
  const savePrefs = useSaveUserPreferences(user?.id);
  const { data: points = [] } = usePoints(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const update = useUpdateProfile(user?.id);
  const setUsername = useSetUsername();

  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [seeding, setSeeding] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [showAccountExistsModal, setShowAccountExistsModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [pendingModules, setPendingModules] = useState<Partial<Record<ModuleKey, boolean>>>({});

  const resolvedPrefs = prefs ?? DEFAULT_USER_PREFERENCES;

  async function toggleModule(key: ModuleKey, enabled: boolean) {
    setPendingModules((p) => ({ ...p, [key]: enabled }));
    try {
      await savePrefs.mutateAsync({
        enabled_modules: {
          ...resolvedPrefs.enabled_modules,
          [key]: enabled,
        },
      });
      toast.success(
        enabled
          ? `${MODULE_META[key].label} shown in navigation`
          : `${MODULE_META[key].label} hidden — still accessible directly anytime`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update module visibility");
    } finally {
      setPendingModules((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
    }
  }

  const hasDemo = useMemo(() => expenses.some((e) => Boolean(e.is_demo)), [expenses]);

  const usernameState = useUsernameCheck(handle, profile?.username);

  useEffect(() => setTheme(readTheme()), []);
  useEffect(() => {
    if (profile?.display_name) setName(profile.display_name);
  }, [profile?.display_name]);
  useEffect(() => {
    if (profile?.username) setHandle(profile.username);
  }, [profile?.username]);

  const currency = profile?.currency ?? "INR";
  const totalPoints = points.reduce((s, p) => s + p.points, 0);
  const tier = tierFor(totalPoints);
  const lifetime = useMemo(() => expenses.reduce((s, e) => s + Number(e.amount), 0), [expenses]);

  function pickTheme(mode: ThemeMode) {
    setTheme(mode);
    applyTheme(mode);
  }

  async function saveName() {
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      toast.error("Display name should be 2–40 characters");
      return;
    }
    await update.mutateAsync({ display_name: trimmed });
    toast.success("Profile updated");
  }

  async function seedDemo() {
    if (!user || categories.length === 0) return;
    if (!categories.every((c) => isUuid(c.id))) {
      toast.error("Default categories are not seeded in the database yet.");
      return;
    }
    setSeeding(true);
    try {
      const pick = (n: string) => categories.find((c) => c.name === n) ?? categories[0]!;
      const plan: { name: string; amount: number; note: string; daysAgo: number }[] = [
        { name: "Food", amount: 180, note: "Lunch bowl", daysAgo: 0 },
        { name: "Transport", amount: 40, note: "Metro", daysAgo: 0 },
        { name: "Food", amount: 1800, note: "Weekly groceries", daysAgo: 1 },
        { name: "Entertainment", amount: 450, note: "Cinema", daysAgo: 2 },
        { name: "Alcohol", amount: 1200, note: "Friday round", daysAgo: 3 },
        { name: "Food", amount: 260, note: "Coffee + pastry", daysAgo: 4 },
        { name: "Shopping", amount: 3499, note: "Running shoes", daysAgo: 6 },
        { name: "Subscriptions", amount: 499, note: "Streaming", daysAgo: 8 },
        { name: "Transport", amount: 380, note: "Cab home", daysAgo: 9 },
        { name: "Health", amount: 650, note: "Pharmacy", daysAgo: 12 },
        { name: "Food", amount: 1450, note: "Groceries", daysAgo: 14 },
        { name: "Alcohol", amount: 1100, note: "Bar tab", daysAgo: 18 },
      ];

      const rows = plan.map((p) => ({
        category_id: pick(p.name).id,
        amount: p.amount,
        note: p.note,
        spent_on: toISODate(addDays(new Date(), -p.daysAgo)),
      }));
      const { error } = await supabase.rpc("seed_demo_expenses", { p_rows: rows });
      if (error) throw error;

      const budgetPlan: Record<string, number> = {
        Food: 12000,
        Transport: 3000,
        Entertainment: 3000,
        Shopping: 5000,
        Alcohol: 3000,
        Subscriptions: 1000,
      };
      const budgets = Object.entries(budgetPlan).map(([n, limit]) => ({
        user_id: user.id,
        category_id: pick(n).id,
        month: monthKey(),
        limit_amount: limit,
        is_demo: true,
      }));
      // Do not overwrite or modify existing real budgets for this user
      const { data: existingBudgets } = await supabase
        .from("budgets")
        .select("category_id")
        .eq("user_id", user.id)
        .eq("month", monthKey());

      const existingCatIds = new Set((existingBudgets ?? []).map((b) => b.category_id));
      const demoBudgets = budgets.filter((b) => !existingCatIds.has(b.category_id));

      if (demoBudgets.length > 0) {
        const { error: be } = await supabase.from("budgets").insert(demoBudgets);
        if (be) throw be;
      }

      const { error: ge } = await supabase.rpc("sync_gamification");
      if (ge) {
        console.warn("Gamification sync notice:", ge.message);
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["expenses"] }),
        qc.invalidateQueries({ queryKey: ["budgets"] }),
        qc.invalidateQueries({ queryKey: ["points"] }),
        qc.invalidateQueries({ queryKey: ["gamification"] }),
      ]);
      toast.success("Demo data loaded — take a look at Home and Reports");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load demo data");
    } finally {
      setSeeding(false);
    }
  }

  async function clearDemo() {
    if (!user) return;
    setClearing(true);
    try {
      const { error: ee } = await supabase.rpc("clear_demo_expenses");
      if (ee) throw ee;

      const { error: be } = await supabase
        .from("budgets")
        .delete()
        .eq("user_id", user.id)
        .eq("is_demo", true);
      if (be) throw be;

      const { error: ge } = await supabase.rpc("sync_gamification");
      if (ge) {
        console.warn("Gamification sync notice:", ge.message);
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["expenses"] }),
        qc.invalidateQueries({ queryKey: ["budgets"] }),
        qc.invalidateQueries({ queryKey: ["points"] }),
        qc.invalidateQueries({ queryKey: ["gamification"] }),
      ]);
      toast.success("Demo data cleared");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear demo data");
    } finally {
      setClearing(false);
    }
  }

  function handleSignOutClick() {
    if (isGuest) {
      setShowSignOutModal(true);
    } else {
      void performSignOut();
    }
  }

  async function performSignOut() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    toast("You have been signed out.");
  }

  async function handleUpgradeClick() {
    setUpgrading(true);
    try {
      const res = await upgradeWithGoogle();
      if (res.error) {
        const msg = res.error.message.toLowerCase();
        const code =
          "code" in res.error && typeof res.error.code === "string"
            ? res.error.code.toLowerCase()
            : "";
        if (
          code.includes("identity_already_exists") ||
          code.includes("user_already_exists") ||
          msg.includes("already linked") ||
          msg.includes("already exists")
        ) {
          setShowAccountExistsModal(true);
        } else if (
          msg.includes("provider is not enabled") ||
          msg.includes("unsupported provider")
        ) {
          toast.error("Google sign-in isn't set up yet.");
        } else if (msg.includes("failed to fetch") || msg.includes("network")) {
          toast.error("Can't reach the server. Check your internet or enable Secure DNS.");
        } else {
          toast.error(res.error.message);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not connect Google account");
    } finally {
      setUpgrading(false);
    }
  }

  async function handleConfirmSwitchAccount() {
    setShowAccountExistsModal(false);
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    await signInWithGoogle();
  }

  if (!user) {
    return (
      <div className="space-y-6">
        <PageTitle title="Profile" subtitle="Sign in to view your profile and settings." />
        <div className="rise-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center shadow-sm">
          <h2 className="font-display text-xl font-semibold text-foreground">
            Sign in to view your profile
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Continue with Google or as a guest to manage your display name, currency, and theme.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="press mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title="Profile"
        subtitle={isGuest ? "Guest session · this device only" : (user?.email ?? undefined)}
      />

      {/* Permanent Create Account card for guest mode */}
      {isGuest ? (
        <section className="rise-in rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/15 via-primary/10 to-transparent p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  Guest Mode
                </span>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Save your account permanently
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your expenses, budgets, and badges live only on this device until you sign up. Sign
                in with Google to sync across devices and access social features safely.
              </p>
            </div>
            <button
              type="button"
              disabled={upgrading}
              onClick={handleUpgradeClick}
              className="press shrink-0 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:opacity-50"
            >
              {upgrading ? "Connecting Google…" : "Save account with Google"}
            </button>
          </div>
        </section>
      ) : null}

      <section className="panel p-5">
        <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt="" className="size-14 rounded-full object-cover" />
          ) : (
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-muted font-display text-xl font-semibold text-muted-foreground">
              {(profile?.display_name ?? "S").slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-semibold">
              {profile?.display_name ?? "Saver"}
            </p>
            <p className="truncate font-mono text-xs text-faint">@{profile?.username ?? "…"}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] font-medium",
              TIER_CLASS[tier.name],
            )}
          >
            <Sparkles className="size-3.5" />
            {totalPoints} pts · {tier.name}
          </span>
          {tier.next ? (
            <span className="font-mono text-[11px] text-faint">
              {tier.next - totalPoints} pts to the next tier
            </span>
          ) : (
            <span className="font-mono text-[11px] text-faint">Top tier reached</span>
          )}
          <span className="ml-auto font-mono text-[11px] text-faint">
            {formatMoney(lifetime, currency)} tracked
          </span>
        </div>
      </section>

      <section className="space-y-4 panel p-5">
        <h2 className="label-meta text-muted-foreground">Account</h2>

        <div>
          <label className="mb-1.5 block text-sm font-medium" htmlFor="display-name">
            Display name
          </label>
          <div className="flex gap-2">
            <input
              id="display-name"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
            <button
              onClick={saveName}
              disabled={update.isPending}
              className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {update.isPending ? "Saving..." : "Save"}
            </button>
          </div>
        </div>

        {/* Username & Privacy: Gated for guests to avoid triggering DB restrictions */}
        {isGuest ? (
          <div className="space-y-3 rounded-xl border border-dashed border-border bg-surface/50 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">Username & Privacy</span>
              <span className="font-mono text-muted-foreground">
                @{profile?.username ?? "guest"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Custom usernames and public/friends privacy controls are locked for guests.
            </p>
            <button
              type="button"
              onClick={handleUpgradeClick}
              disabled={upgrading}
              className="press inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50"
            >
              {upgrading ? "Connecting Google…" : "Create an account to use this →"}
            </button>
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="username">
                Username
              </label>
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-faint">
                    @
                  </span>
                  <input
                    id="username"
                    value={handle}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={20}
                    onChange={(e) => setHandle(normalizeUsername(e.target.value))}
                    className="w-full rounded-xl border border-input bg-elevated py-3 pl-7 pr-3.5 font-mono text-base outline-none focus:ring-2 focus:ring-ring/40 sm:text-sm"
                  />
                </div>
                <button
                  disabled={usernameState !== "free" || setUsername.isPending}
                  onClick={() =>
                    setUsername.mutate(handle, {
                      onSuccess: () => toast.success(`You're now @${handle}`),
                      onError: (e) =>
                        toast.error(e instanceof Error ? e.message : "Could not change username"),
                    })
                  }
                  className="press min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
                >
                  Claim
                </button>
              </div>
              <p
                className={cn(
                  "mt-1.5 text-xs",
                  usernameState === "free"
                    ? "text-good"
                    : usernameState === "taken" || usernameState === "invalid"
                      ? "text-bad"
                      : "text-muted-foreground",
                )}
              >
                {usernameState === "checking"
                  ? "Checking availability…"
                  : usernameState === "free"
                    ? `@${handle} is available`
                    : usernameState === "taken"
                      ? "That username is taken"
                      : usernameState === "invalid"
                        ? "3–20 characters: letters, numbers or underscore"
                        : `Up to 3 changes a year · ${3 - (privateProfile?.username_changes ?? 0)} left`}
              </p>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-medium">Who can find you</span>
              <div className="grid gap-2 sm:grid-cols-3">
                {(Object.keys(PRIVACY_COPY) as PrivacyMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() =>
                      update.mutate(
                        { privacy: mode },
                        { onSuccess: () => toast.success("Privacy updated") },
                      )
                    }
                    className={cn(
                      "press min-h-11 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors",
                      (profile?.privacy ?? "public") === mode
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    <span className="block text-sm font-medium">{PRIVACY_COPY[mode].label}</span>
                    <span className="mt-0.5 block leading-snug">{PRIVACY_COPY[mode].hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div>
          <label className="mb-1.5 block text-sm font-medium" htmlFor="currency">
            Currency
          </label>
          <select
            id="currency"
            value={currency}
            onChange={(e) => {
              update.mutate(
                { currency: e.target.value },
                { onSuccess: () => toast.success("Currency updated") },
              );
            }}
            className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {!isGuest ? (
          <label className="flex items-center justify-between gap-4 pt-1">
            <span>
              <span className="block text-sm font-medium">Anonymous on leaderboards</span>
              <span className="block text-xs text-muted-foreground">
                Friends see your points, not your name or photo.
              </span>
            </span>
            <input
              type="checkbox"
              checked={profile?.anonymous_leaderboard ?? false}
              onChange={(e) => update.mutate({ anonymous_leaderboard: e.target.checked })}
              className="size-5 shrink-0 accent-[var(--color-primary)]"
            />
          </label>
        ) : null}
      </section>

      <section className="panel p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="label-meta text-muted-foreground">Workspace &amp; modules</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Customize which sections appear in navigation and on Home. All modules are free and
              never locked.
              {resolvedPrefs.lifestyle
                ? ` Profile: ${LIFESTYLE_OPTIONS.find((o) => o.key === resolvedPrefs.lifestyle)?.label ?? resolvedPrefs.lifestyle}.`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowOnboarding(true)}
            className="press rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-primary hover:bg-accent"
          >
            {resolvedPrefs.onboarding_completed ? "Re-run setup" : "Personalize setup"}
          </button>
        </div>
        <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
          {ALL_MODULE_KEYS.map((key) => (
            <li key={key} className="flex items-center justify-between gap-4 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{MODULE_META[key].label}</p>
                <p className="text-xs text-muted-foreground">{MODULE_META[key].description}</p>
              </div>
              <input
                type="checkbox"
                aria-label={`Toggle ${MODULE_META[key].label}`}
                checked={pendingModules[key] ?? resolvedPrefs.enabled_modules[key]}
                disabled={prefsLoading || savePrefs.isPending}
                onChange={(e) => void toggleModule(key, e.target.checked)}
                className="size-5 shrink-0 accent-[var(--color-primary)]"
              />
            </li>
          ))}
        </ul>
      </section>

      <InstallAppButton variant="card" />

      <section className="panel p-5">
        <h2 className="label-meta mb-3 text-muted-foreground">Appearance</h2>
        <div className="grid grid-cols-3 gap-2">
          {[
            { mode: "light" as const, label: "Light", Icon: Sun },
            { mode: "dark" as const, label: "Dark", Icon: Moon },
            { mode: "system" as const, label: "System", Icon: Monitor },
          ].map(({ mode, label, Icon }) => (
            <button
              key={mode}
              onClick={() => pickTheme(mode)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-2xl border py-4 text-xs font-medium transition-colors",
                theme === mode
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.8} />
              {label}
            </button>
          ))}
        </div>
      </section>

      {import.meta.env["VITE_ENABLE_DEMO"] === "true" ? (
        <section className="rounded-2xl border border-dashed border-border bg-surface p-5">
          <h2 className="label-meta mb-2 text-muted-foreground">Demo data</h2>
          <p className="text-sm text-muted-foreground">
            Load a few weeks of realistic expenses, budgets and points so you can see reports and
            insights working right away.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={seedDemo}
              disabled={seeding || clearing || categories.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-medium disabled:opacity-50"
            >
              {seeding ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Loading…</span>
                </>
              ) : (
                "Load demo data"
              )}
            </button>
            {hasDemo ? (
              <button
                onClick={clearDemo}
                disabled={seeding || clearing}
                className="inline-flex items-center gap-2 rounded-xl border border-bad/30 bg-bad/5 px-4 py-2.5 text-sm font-medium text-bad hover:bg-bad/10 disabled:opacity-50"
              >
                {clearing ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Clearing…</span>
                  </>
                ) : (
                  "Clear demo data"
                )}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <button
        onClick={handleSignOutClick}
        className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-bad transition hover:bg-destructive/10"
      >
        <LogOut className="size-4" />
        {isGuest ? "End guest session" : "Sign out"}
      </button>

      {/* Warning modal before signing out of a guest session */}
      <AlertDialog open={showSignOutModal} onOpenChange={setShowSignOutModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lose guest data?</AlertDialogTitle>
            <AlertDialogDescription>
              Guest data will be lost unless you sign in with Google first. Signing out of your
              guest session will clear your session on this device. Any expenses, budgets, and
              badges logged as a guest will be permanently lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowSignOutModal(false)}>
              Keep my data
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setShowSignOutModal(false);
                await performSignOut();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Sign out & delete data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation modal if Google identity already linked to another account */}
      <AlertDialog open={showAccountExistsModal} onOpenChange={setShowAccountExistsModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Account already exists</AlertDialogTitle>
            <AlertDialogDescription>
              This Google account already has a SpendItWise profile. Signing in will switch to that
              account, and your guest data on this device will NOT be merged. Do you want to switch
              accounts?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowAccountExistsModal(false)}>
              Keep guest data
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmSwitchAccount}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Switch account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <OnboardingDialog
        open={showOnboarding}
        onOpenChange={setShowOnboarding}
        userId={user?.id}
        initialPreferences={resolvedPrefs}
      />
    </div>
  );
}
