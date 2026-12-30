import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  BarChart3,
  Calculator,
  CalendarClock,
  CreditCard,
  FileSpreadsheet,
  HandCoins,
  House,
  Landmark,
  Lightbulb,
  Loader2,
  Menu,
  Plus,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InstallAppButton } from "@/components/InstallAppButton";
import { useSession } from "@/hooks/useSession";
import { DEFAULT_ENABLED_MODULES, useUserPreferences, type ModuleKey } from "@/lib/preferences";
import { cn } from "@/lib/utils";

type NavItem = { to: string; label: string; icon: LucideIcon; moduleKey?: ModuleKey };

const HOME: NavItem = { to: "/", label: "Home", icon: House };
const REPORTS: NavItem = {
  to: "/reports",
  label: "Reports",
  icon: BarChart3,
  moduleKey: "reports",
};
const TRANSACTIONS: NavItem = { to: "/transactions", label: "Transactions", icon: ArrowLeftRight };
const FRIENDS: NavItem = { to: "/friends", label: "Friends", icon: Users, moduleKey: "friends" };
const PROFILE: NavItem = { to: "/profile", label: "Profile", icon: UserRound };

const DESKTOP_EXTRA: NavItem[] = [
  { to: "/accounts", label: "Accounts", icon: Landmark, moduleKey: "accounts" },
  { to: "/cards", label: "Credit cards", icon: CreditCard, moduleKey: "cards" },
  { to: "/loans", label: "Loans & debts", icon: HandCoins, moduleKey: "loans" },
  { to: "/recurring", label: "Bills & calendar", icon: CalendarClock, moduleKey: "recurring" },
  { to: "/investments", label: "Investments", icon: TrendingUp, moduleKey: "investments" },
  { to: "/import", label: "Import CSV", icon: FileSpreadsheet },
  { to: "/simulator", label: "Simulator", icon: Calculator },
  TRANSACTIONS,
  { to: "/budgets", label: "Budgets", icon: Target, moduleKey: "budgets" },
  { to: "/wishlist", label: "Plan to buy", icon: Sparkles, moduleKey: "wishlist" },
  { to: "/insights", label: "Insights", icon: Lightbulb, moduleKey: "insights" },
];

function Wordmark() {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-display text-[22px] font-semibold tracking-tight leading-none">
        SpendItWise
      </span>
    </div>
  );
}

export function AppShell({ children, title }: { children: ReactNode; title?: string }) {
  const { session, user, loading, isGuest, openAuthModal, upgradeWithGoogle } = useSession();
  const { data: prefs } = useUserPreferences(user?.id);
  const modules = prefs?.enabled_modules ?? DEFAULT_ENABLED_MODULES;
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
        <Loader2 className="size-6 animate-spin text-primary" />
        <div className="label-meta text-muted-foreground">Setting up SpendItWise…</div>
      </div>
    );
  }

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));
  const navItems = [HOME, REPORTS, ...DESKTOP_EXTRA, FRIENDS, PROFILE].filter(
    (item) => !item.moduleKey || modules[item.moduleKey],
  );
  const isMoreActive =
    isActive("/accounts") ||
    isActive("/cards") ||
    isActive("/loans") ||
    isActive("/recurring") ||
    isActive("/investments") ||
    isActive("/import") ||
    isActive("/simulator") ||
    isActive("/transactions") ||
    isActive("/budgets") ||
    isActive("/wishlist") ||
    isActive("/insights") ||
    isActive("/profile");

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-sidebar px-4 py-6 lg:flex">
        <div className="px-2">
          <Wordmark />
          <p className="label-meta mt-1 text-muted-foreground">Your financial life, simplified.</p>
        </div>

        <nav className="mt-8 flex flex-1 flex-col gap-1">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                isActive(item.to)
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
              )}
            >
              <item.icon className="size-[18px]" strokeWidth={1.75} />
              {item.label}
            </Link>
          ))}
        </nav>

        <Link
          to="/add"
          className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition-[background-color,transform] hover:bg-primary/90 active:translate-y-px"
        >
          <Plus className="size-4" strokeWidth={2.25} />
          Add transaction
        </Link>

        {!session ? (
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="press mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm font-medium text-primary hover:bg-primary/20"
          >
            Sign in
          </button>
        ) : null}

        {isGuest ? (
          <button
            type="button"
            onClick={() => upgradeWithGoogle()}
            className="press mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            <Sparkles className="size-3.5" />
            Save with Google
          </button>
        ) : null}

        <InstallAppButton variant="sidebar" />
      </aside>

      {/* Mobile header */}
      <header className="no-print sticky top-0 z-20 border-b border-border bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between px-5">
          <Wordmark />
          <div className="flex items-center gap-2.5">
            {!session ? (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="press rounded-xl bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                Sign in
              </button>
            ) : null}
            {title ? <span className="label-meta text-muted-foreground mr-1">{title}</span> : null}
            <TopNavMenu
              isActive={isMoreActive}
              isGuest={isGuest}
              hasSession={Boolean(session)}
              modules={modules}
              onSignIn={() => openAuthModal()}
              onUpgrade={() => upgradeWithGoogle()}
            />
          </div>
        </div>
      </header>

      <main className="lg:pl-60">
        <div className="mx-auto w-full max-w-5xl px-5 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-5 lg:px-10 lg:pb-16 lg:pt-10">
          {children}
        </div>
      </main>

      {/* Mobile / tablet bottom nav */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <TabLink item={HOME} active={isActive("/")} />
          <TabLink
            item={modules.reports ? REPORTS : TRANSACTIONS}
            active={isActive(modules.reports ? "/reports" : "/transactions")}
          />
          <div className="flex items-start justify-center">
            <Link
              to="/add"
              aria-label="Add transaction"
              className="-mt-5 grid size-12 place-items-center rounded-full bg-primary text-primary-foreground ring-4 ring-background transition-transform active:scale-95"
            >
              <Plus className="size-5" strokeWidth={2.25} />
            </Link>
          </div>
          <TabLink
            item={
              modules.friends
                ? FRIENDS
                : modules.accounts
                  ? { to: "/accounts", label: "Accounts", icon: Landmark }
                  : TRANSACTIONS
            }
            active={isActive(
              modules.friends ? "/friends" : modules.accounts ? "/accounts" : "/transactions",
            )}
          />
          <TabLink item={PROFILE} active={isActive("/profile")} />
        </div>
      </nav>
    </div>
  );
}

function TopNavMenu({
  isActive,
  isGuest,
  hasSession,
  modules,
  onSignIn,
  onUpgrade,
}: {
  isActive: boolean;
  isGuest: boolean;
  hasSession: boolean;
  modules: Record<ModuleKey, boolean>;
  onSignIn: () => void;
  onUpgrade: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "grid size-9 place-items-center rounded-lg border border-border/70 bg-surface/80 text-foreground transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95",
            isActive && "border-primary/50 text-primary",
          )}
          aria-label="More navigation options"
        >
          <Menu className="size-5" strokeWidth={2} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end" className="w-52 mt-1 shadow-card">
        {modules.accounts ? (
          <DropdownMenuItem asChild>
            <Link to="/accounts" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <Landmark className="size-4 text-muted-foreground" />
              <span>Accounts</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.cards ? (
          <DropdownMenuItem asChild>
            <Link to="/cards" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <CreditCard className="size-4 text-muted-foreground" />
              <span>Credit cards</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.loans ? (
          <DropdownMenuItem asChild>
            <Link to="/loans" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <HandCoins className="size-4 text-muted-foreground" />
              <span>Loans &amp; debts</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.recurring ? (
          <DropdownMenuItem asChild>
            <Link to="/recurring" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <CalendarClock className="size-4 text-muted-foreground" />
              <span>Bills &amp; calendar</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.investments ? (
          <DropdownMenuItem asChild>
            <Link
              to="/investments"
              className="flex w-full items-center gap-2.5 cursor-pointer py-2"
            >
              <TrendingUp className="size-4 text-muted-foreground" />
              <span>Investments</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link to="/import" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <FileSpreadsheet className="size-4 text-muted-foreground" />
            <span>Import CSV</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/simulator" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <Calculator className="size-4 text-muted-foreground" />
            <span>Simulator</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/transactions" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <ArrowLeftRight className="size-4 text-muted-foreground" />
            <span>Transactions</span>
          </Link>
        </DropdownMenuItem>
        {modules.budgets ? (
          <DropdownMenuItem asChild>
            <Link to="/budgets" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <Target className="size-4 text-muted-foreground" />
              <span>Budgets</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.wishlist ? (
          <DropdownMenuItem asChild>
            <Link to="/wishlist" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <Sparkles className="size-4 text-muted-foreground" />
              <span>Plan to buy</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        {modules.insights ? (
          <DropdownMenuItem asChild>
            <Link to="/insights" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
              <Lightbulb className="size-4 text-muted-foreground" />
              <span>Insights</span>
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link to="/profile" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <UserRound className="size-4 text-muted-foreground" />
            <span>Profile</span>
          </Link>
        </DropdownMenuItem>
        <InstallAppButton variant="menu-item" />
        {!hasSession ? (
          <DropdownMenuItem
            onClick={onSignIn}
            className="flex w-full items-center gap-2.5 cursor-pointer py-2 font-medium text-primary focus:text-primary"
          >
            <span>Sign in</span>
          </DropdownMenuItem>
        ) : null}
        {isGuest ? (
          <DropdownMenuItem
            onClick={onUpgrade}
            className="flex w-full items-center gap-2.5 cursor-pointer py-2 font-medium text-primary focus:text-primary"
          >
            <Sparkles className="size-4" />
            <span>Save with Google</span>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      to={item.to}
      className={cn(
        "flex flex-col items-center gap-1 py-1",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <item.icon className="size-[19px]" strokeWidth={active ? 2 : 1.75} />
      <span className="font-mono text-[11px] tracking-wide">{item.label}</span>
    </Link>
  );
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string | undefined }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-[26px] font-semibold leading-tight lg:text-[32px]">
        {title}
      </h1>
      {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
    </div>
  );
}
