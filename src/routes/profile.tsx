import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Flame, Loader2, LogOut, Monitor, Moon, Sparkles, Sun } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { BadgeShelf } from "@/components/BadgeShelf";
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
  useGamification,
  usePoints,
  usePrivateProfile,
  useProfile,
  useRecentExpenses,
  useUpdateProfile,
} from "@/lib/data";
import { addDays, formatMoney, isUuid, monthKey, tierFor, toISODate } from "@/lib/spendwise";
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
        content: "Display name, currency, theme, privacy and workspace modules in one place.",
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
  const qc = useQueryClient();
  const { user, isGuest, signOut, upgradeWithGoogle, signInWithGoogle, openAuthModal } =
    useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: privateProfile } = usePrivateProfile(user?.id);
  const { data: prefs, isLoading: prefsLoading } = useUserPreferences(user?.id);
  const savePrefs = useSaveUserPreferences(user?.id);
  const { data: points = [] } = usePoints(user?.id);
  const { data: gamification } = useGamification(user?.id);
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
  const totalPoints = gamification?.points ?? points.reduce((s, p) => s + p.points, 0);
  const streak = gamification?.streak ?? 0;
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
      <div className="space-y-6 pb-8">
        <PageTitle title="Profile" subtitle="Sign in to view your profile and settings." />
        <div className="panel rise-in flex flex-col items-center justify-center px-6 py-14 text-center">
          <h2 className="text-xl font-bold text-foreground">Sign in to view your profile</h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Continue with Google or as a guest to manage your display name, currency, modules, and
            theme.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="press mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      <PageTitle
        title="Profile"
        subtitle={isGuest ? "Guest session · this device only" : (user?.email ?? undefined)}
      />

      {/* Guest upgrade prompt */}
      {isGuest ? (
        <section className="pastel-blue rise-in rounded-[22px] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  Guest mode
                </span>
                <h2 className="text-[16px] font-bold">Save your account permanently</h2>
              </div>
              <p className="pastel-sub text-[13px] leading-relaxed">
                Your data lives only on this device until you link Google. Linking preserves your
                existing accounts, expenses, and settings.
              </p>
            </div>
            <button
              type="button"
              disabled={upgrading}
              onClick={handleUpgradeClick}
              className="press min-h-11 shrink-0 rounded-full bg-primary px-5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
            >
              {upgrading ? "Connecting Google…" : "Save account with Google"}
            </button>
          </div>
        </section>
      ) : null}

      {/* Profile identity summary */}
      <section className="panel p-5">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt="" className="size-14 rounded-full object-cover" />
          ) : (
            <span className="dark-icon-tile grid size-14 shrink-0 place-items-center rounded-full text-xl font-bold">
              {(profile?.display_name ?? "S").slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-lg font-bold">{profile?.display_name ?? "Saver"}</p>
            <p className="truncate text-[13px] text-muted-foreground">
              @{profile?.username ?? "…"} · {formatMoney(lifetime, currency)} tracked
            </p>
          </div>
        </div>
      </section>

      {/* Appearance */}
      <section className="panel p-5">
        <h2 className="mb-3 text-[15px] font-semibold">Appearance</h2>
        <div className="grid grid-cols-3 gap-2 rounded-full bg-muted p-1">
          {[
            { mode: "light" as const, label: "Light", Icon: Sun },
            { mode: "dark" as const, label: "Dark", Icon: Moon },
            { mode: "system" as const, label: "System", Icon: Monitor },
          ].map(({ mode, label, Icon }) => (
            <button
              key={mode}
              type="button"
              onClick={() => pickTheme(mode)}
              className={cn(
                "press inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-[13px] font-medium transition-colors",
                theme === mode
                  ? "bg-surface text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" strokeWidth={1.9} />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Workspace modules with Material 3 toggle switches */}
      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold">Workspace &amp; modules</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Toggle which sections appear in navigation and on Home. All modules stay free and
              accessible anytime.
              {resolvedPrefs.lifestyle
                ? ` Setup: ${LIFESTYLE_OPTIONS.find((o) => o.key === resolvedPrefs.lifestyle)?.label ?? resolvedPrefs.lifestyle}.`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowOnboarding(true)}
            className="press min-h-10 rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-muted"
          >
            {resolvedPrefs.onboarding_completed ? "Re-run setup" : "Personalize setup"}
          </button>
        </div>
        <ul className="divide-y divide-border/70">
          {ALL_MODULE_KEYS.map((key) => {
            const checked = pendingModules[key] ?? resolvedPrefs.enabled_modules[key];
            return (
              <li key={key} className="flex min-h-[58px] items-center justify-between gap-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium">{MODULE_META[key].label}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {MODULE_META[key].description}
                  </p>
                </div>
                <ToggleSwitch
                  checked={checked}
                  disabled={prefsLoading || savePrefs.isPending}
                  label={`Toggle ${MODULE_META[key].label}`}
                  onChange={(next) => void toggleModule(key, next)}
                />
              </li>
            );
          })}
        </ul>
      </section>

      {/* Account settings */}
      <section className="panel space-y-4 p-5">
        <h2 className="text-[15px] font-semibold">Account details</h2>

        <div>
          <label
            className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
            htmlFor="display-name"
          >
            Display name
          </label>
          <div className="flex gap-2">
            <input
              id="display-name"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
            <button
              type="button"
              onClick={saveName}
              disabled={update.isPending}
              className="press min-h-12 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {update.isPending ? "Saving..." : "Save"}
            </button>
          </div>
        </div>

        {isGuest ? (
          <div className="space-y-2.5 rounded-2xl bg-muted/60 p-4">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-foreground">Username &amp; privacy</span>
              <span className="text-muted-foreground">@{profile?.username ?? "guest"}</span>
            </div>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Custom usernames and social privacy controls unlock once you link a Google account.
            </p>
            <button
              type="button"
              onClick={handleUpgradeClick}
              disabled={upgrading}
              className="press inline-flex min-h-9 items-center text-[13px] font-medium text-foreground underline underline-offset-4 disabled:opacity-50"
            >
              {upgrading ? "Connecting Google…" : "Link Google to unlock →"}
            </button>
          </div>
        ) : (
          <>
            <div>
              <label
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
                htmlFor="username"
              >
                Username
              </label>
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-faint">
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
                    className="min-h-12 w-full rounded-xl border border-input bg-elevated pl-7 pr-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
                <button
                  type="button"
                  disabled={usernameState !== "free" || setUsername.isPending}
                  onClick={() =>
                    setUsername.mutate(handle, {
                      onSuccess: () => toast.success(`You're now @${handle}`),
                      onError: (e) =>
                        toast.error(e instanceof Error ? e.message : "Could not change username"),
                    })
                  }
                  className="press min-h-12 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-40"
                >
                  Claim
                </button>
              </div>
              <p
                className={cn(
                  "mt-1.5 text-[12px]",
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
              <span className="mb-1.5 block text-[13px] font-medium text-muted-foreground">
                Who can find you
              </span>
              <div className="grid gap-2 sm:grid-cols-3">
                {(Object.keys(PRIVACY_COPY) as PrivacyMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      update.mutate(
                        { privacy: mode },
                        { onSuccess: () => toast.success("Privacy updated") },
                      )
                    }
                    className={cn(
                      "press min-h-12 rounded-2xl border px-3.5 py-2.5 text-left text-[12px] transition-colors",
                      (profile?.privacy ?? "public") === mode
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <span className="block text-[14px] font-medium">
                      {PRIVACY_COPY[mode].label}
                    </span>
                    <span className="mt-0.5 block leading-snug opacity-80">
                      {PRIVACY_COPY[mode].hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div>
          <label
            className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
            htmlFor="currency"
          >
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
            className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {!isGuest ? (
          <div className="flex min-h-[54px] items-center justify-between gap-4 pt-1">
            <div>
              <span className="block text-[14px] font-medium">Anonymous on leaderboards</span>
              <span className="block text-[12px] text-muted-foreground">
                Friends see your points, not your name or photo.
              </span>
            </div>
            <ToggleSwitch
              checked={profile?.anonymous_leaderboard ?? false}
              label="Anonymous on leaderboards"
              onChange={(next) => update.mutate({ anonymous_leaderboard: next })}
            />
          </div>
        ) : null}
      </section>

      {/* Install PWA */}
      <InstallAppButton variant="card" />

      {/* Achievements & Streaks (moved cleanly off Home dashboard) */}
      <section className="space-y-3">
        <div className="pastel-lavender flex flex-wrap items-center justify-between gap-3 rounded-[20px] p-4">
          <div className="flex items-center gap-3">
            <span className="white-icon-tile grid size-10 place-items-center rounded-xl">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-[15px] font-bold">
                {tier.name} · {totalPoints} pts
              </p>
              <p className="pastel-sub text-[12px]">
                {tier.next ? `${tier.next - totalPoints} pts to next tier` : "Top tier reached"}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[12px] font-semibold text-foreground tabular">
            <Flame className="size-3.5" />
            {streak} day streak
          </span>
        </div>
        <BadgeShelf earned={gamification?.badges ?? []} />
      </section>

      {import.meta.env["VITE_ENABLE_DEMO"] === "true" ? (
        <section className="panel border-dashed p-5">
          <h2 className="mb-1 text-[15px] font-semibold">Demo data</h2>
          <p className="text-[13px] text-muted-foreground">
            Load sample expenses, budgets, and points to preview charts and reports right away.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={seedDemo}
              disabled={seeding || clearing || categories.length === 0}
              className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium disabled:opacity-50"
            >
              {seeding ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Loading…</span>
                </>
              ) : (
                "Load demo data"
              )}
            </button>
            {hasDemo ? (
              <button
                type="button"
                onClick={clearDemo}
                disabled={seeding || clearing}
                className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-bad/30 px-4 text-sm font-medium text-bad disabled:opacity-50"
              >
                {clearing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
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
        type="button"
        onClick={handleSignOutClick}
        className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-5 text-sm font-medium text-bad hover:bg-muted"
      >
        <LogOut className="size-4" />
        {isGuest ? "End guest session" : "Sign out"}
      </button>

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
              Sign out &amp; delete data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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

function ToggleSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-8 w-[52px] shrink-0 items-center rounded-full border transition-colors disabled:opacity-50",
        checked ? "border-primary bg-primary" : "border-input bg-muted",
      )}
    >
      <span
        className={cn(
          "inline-block size-6 rounded-full transition-transform",
          checked
            ? "translate-x-[23px] bg-primary-foreground"
            : "translate-x-[3px] bg-foreground/60",
        )}
      />
    </button>
  );
}
