import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Calculator,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  HandCoins,
  Home,
  Landmark,
  LayoutGrid,
  Lightbulb,
  Loader2,
  LogIn,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { BrandMark } from "@/components/BrandMark";
import { InstallAppButton } from "@/components/InstallAppButton";
import { useSession } from "@/hooks/useSession";
import { useProfile } from "@/lib/data";
import { DEFAULT_ENABLED_MODULES, useUserPreferences, type ModuleKey } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type NavItem = {
  to: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  moduleKey?: ModuleKey;
  description?: string;
  badgeCls?: string;
};

const PRIMARY_ROUTES = new Set(["/", "/transactions", "/add", "/accounts", "/profile"]);

const RAIL_ITEMS: NavItem[] = [
  { to: "/", label: "Overview", icon: LayoutGrid },
  { to: "/accounts", label: "Accounts", icon: Wallet, moduleKey: "accounts" },
  { to: "/reports", label: "Reports", icon: BarChart3, moduleKey: "reports" },
  { to: "/transactions", label: "Activity", icon: ArrowLeftRight },
  { to: "/cards", label: "Credit cards", icon: CreditCard, moduleKey: "cards" },
  { to: "/add", label: "Add transaction", icon: Plus },
  { to: "/profile", label: "Settings", icon: UserRound },
];

const MORE_ITEMS: NavItem[] = [
  {
    to: "/cards",
    label: "Credit cards",
    icon: CreditCard,
    moduleKey: "cards",
    description: "Limits, statements, repayments & cashback",
    badgeCls: "pastel-cream",
  },
  {
    to: "/loans",
    label: "Loans & EMIs",
    icon: HandCoins,
    moduleKey: "loans",
    description: "Borrowed loans, schedules & receivables",
    badgeCls: "pastel-peach",
  },
  {
    to: "/recurring",
    label: "Bills & calendar",
    icon: CalendarClock,
    moduleKey: "recurring",
    description: "Recurring bills, reminders & due dates",
    badgeCls: "pastel-cream",
  },
  {
    to: "/investments",
    label: "Investments",
    icon: TrendingUp,
    moduleKey: "investments",
    description: "Manual holdings & complete net worth",
    badgeCls: "pastel-lavender",
  },
  {
    to: "/budgets",
    label: "Budgets",
    icon: Target,
    moduleKey: "budgets",
    description: "Monthly category spending limits",
    badgeCls: "pastel-mint",
  },
  {
    to: "/wishlist",
    label: "Plan to buy",
    icon: Sparkles,
    moduleKey: "wishlist",
    description: "Savings goals & planned purchases",
    badgeCls: "pastel-lavender",
  },
  {
    to: "/reports",
    label: "Reports",
    icon: BarChart3,
    moduleKey: "reports",
    description: "Income, expense & trend breakdowns",
    badgeCls: "pastel-blue",
  },
  {
    to: "/import",
    label: "Import CSV",
    icon: FileSpreadsheet,
    description: "Bank statement CSV upload",
    badgeCls: "pastel-blue",
  },
  {
    to: "/simulator",
    label: "Simulator",
    icon: Calculator,
    description: "Loan prepayment & SIP calculators",
    badgeCls: "pastel-mint",
  },
  {
    to: "/friends",
    label: "Friends",
    icon: Users,
    moduleKey: "friends",
    description: "Leaderboard, cheers & per-friend sharing",
    badgeCls: "pastel-peach",
  },
  {
    to: "/insights",
    label: "Insights",
    icon: Lightbulb,
    moduleKey: "insights",
    description: "Spending analysis & advisor",
    badgeCls: "pastel-cream",
  },
];

export function AppShell({ children, title }: { children: ReactNode; title?: string }) {
  const { session, user, loading, isGuest, openAuthModal, upgradeWithGoogle } = useSession();
  const { data: prefs } = useUserPreferences(user?.id);
  const { data: profile } = useProfile(user?.id);
  const modules = prefs?.enabled_modules ?? DEFAULT_ENABLED_MODULES;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();

  const [railExpanded, setRailExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
        <Loader2 className="size-6 animate-spin text-foreground" />
        <p className="text-sm text-muted-foreground">Loading SpendItWise…</p>
      </div>
    );
  }

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));
  const isSecondary = !PRIMARY_ROUTES.has(pathname);
  const isMoreRoute = MORE_ITEMS.some((m) => isActive(m.to));

  const visibleRail = RAIL_ITEMS.filter((item) => !item.moduleKey || modules[item.moduleKey]);
  const visibleMore = MORE_ITEMS.filter((item) => !item.moduleKey || modules[item.moduleKey]);

  const displayName =
    profile?.display_name?.trim() || (isGuest ? "Guest" : user ? "Account" : "Sign in");
  const avatarInitial = displayName.charAt(0).toUpperCase() || "S";
  const shortName =
    displayName.split(" ").length > 1
      ? `${displayName.split(" ")[0]} ${displayName.split(" ")[1]!.charAt(0)}.`
      : displayName;

  const headingTitle =
    title === "Home" || (!title && pathname === "/")
      ? "Overview"
      : title || (pathname === "/" ? "Overview" : "");

  // Real target for the top bar bell icon (upcoming bills / reminders — never a dead icon)
  const bellTarget = modules.recurring ? "/recurring" : modules.cards ? "/cards" : "/transactions";

  return (
    <div className="min-h-screen bg-background lg:flex lg:bg-sidebar lg:p-3 lg:pl-0">
      {/* Slim dark vertical desktop icon rail (expandable with tooltips) */}
      <aside
        aria-label="Primary desktop navigation"
        className={cn(
          "no-print sticky top-3 hidden h-[calc(100vh-24px)] shrink-0 flex-col py-4 text-sidebar-foreground transition-[width] duration-150 lg:flex",
          railExpanded ? "w-[216px] px-3" : "w-[78px] items-center px-0",
        )}
      >
        <div
          className={cn(
            "mb-6 flex items-center",
            railExpanded ? "justify-between px-1" : "flex-col gap-3",
          )}
        >
          <Link
            to="/"
            title="SpendItWise Overview"
            aria-label="SpendItWise Overview"
            className="flex items-center gap-2.5"
          >
            <BrandMark size={42} />
            {railExpanded ? (
              <span className="truncate text-[16px] font-semibold tracking-tight text-sidebar-foreground">
                SpendItWise
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setRailExpanded((v) => !v)}
            title={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
            aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
            className="grid size-7 place-items-center rounded-lg text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <ChevronRight
              className={cn(
                "size-4 transition-transform duration-150",
                railExpanded && "rotate-180",
              )}
            />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-hidden">
          {visibleRail.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                title={item.label}
                aria-label={item.label}
                className={cn(
                  "relative flex h-11 shrink-0 items-center rounded-[13px] text-[14px] font-medium transition-colors",
                  railExpanded ? "w-full gap-3 px-3" : "w-11 justify-center",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
                )}
              >
                {active && !railExpanded ? (
                  <span
                    aria-hidden="true"
                    className="absolute -left-[17px] bottom-2.5 top-2.5 w-[3px] rounded-r bg-sidebar-primary"
                  />
                ) : null}
                <item.icon className="size-5 shrink-0" strokeWidth={1.85} />
                {railExpanded ? <span className="truncate">{item.label}</span> : null}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            title="More modules"
            aria-label="More modules"
            className={cn(
              "flex h-11 shrink-0 items-center rounded-[13px] text-[14px] font-medium transition-colors",
              railExpanded ? "w-full gap-3 px-3" : "w-11 justify-center",
              isMoreRoute && !visibleRail.some((r) => isActive(r.to))
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
            )}
          >
            <MoreHorizontal className="size-5 shrink-0" strokeWidth={1.85} />
            {railExpanded ? <span className="truncate">More</span> : null}
          </button>
        </nav>

        <div className={cn("mt-4 flex flex-col gap-1.5", railExpanded ? "w-full" : "items-center")}>
          {!session ? (
            <button
              type="button"
              onClick={() => openAuthModal()}
              title="Sign in"
              aria-label="Sign in"
              className={cn(
                "flex h-11 items-center rounded-[13px] bg-sidebar-primary text-[14px] font-semibold text-sidebar-primary-foreground transition-opacity hover:opacity-90",
                railExpanded ? "w-full justify-center gap-2 px-3" : "w-11 justify-center",
              )}
            >
              <LogIn className="size-4 shrink-0" />
              {railExpanded ? <span>Sign in</span> : null}
            </button>
          ) : isGuest ? (
            <button
              type="button"
              onClick={() => upgradeWithGoogle()}
              title="Save with Google"
              aria-label="Save with Google"
              className={cn(
                "flex h-11 items-center rounded-[13px] bg-sidebar-accent text-[13px] font-medium text-sidebar-primary transition-opacity hover:opacity-90",
                railExpanded ? "w-full justify-center gap-2 px-3" : "w-11 justify-center",
              )}
            >
              <Sparkles className="size-4 shrink-0" />
              {railExpanded ? <span>Save with Google</span> : null}
            </button>
          ) : (
            <Link
              to="/profile"
              title="Profile & sign out"
              aria-label="Profile & sign out"
              className={cn(
                "flex h-11 items-center rounded-[13px] text-[14px] font-medium text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
                railExpanded ? "w-full gap-3 px-3" : "w-11 justify-center",
              )}
            >
              <LogOut className="size-5 shrink-0" strokeWidth={1.85} />
              {railExpanded ? <span className="truncate">Account</span> : null}
            </Link>
          )}
        </div>
      </aside>

      {/* Rounded floating workspace container on desktop; edge-to-edge native canvas on mobile */}
      <div className="flex min-h-screen flex-1 flex-col bg-background lg:min-h-[calc(100vh-24px)] lg:overflow-x-clip lg:rounded-[28px]">
        {/* Clean minimal top application bar (no border clutter, no hamburger menu) */}
        <header className="no-print sticky top-0 z-20 bg-background pt-[env(safe-area-inset-top)] lg:static lg:rounded-t-[28px] lg:pt-2">
          <div className="mx-auto flex h-16 max-w-[1460px] items-center justify-between gap-3 px-4 lg:h-[72px] lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              {isSecondary ? (
                <button
                  type="button"
                  onClick={() => {
                    const hasInternalReferrer =
                      typeof window !== "undefined" &&
                      window.history.length > 1 &&
                      typeof document !== "undefined" &&
                      document.referrer.startsWith(window.location.origin);
                    if (hasInternalReferrer) {
                      window.history.back();
                    } else {
                      void navigate({ to: "/" });
                    }
                  }}
                  aria-label="Go back"
                  className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-muted lg:hidden"
                >
                  <ArrowLeft className="size-5" strokeWidth={2} />
                </button>
              ) : null}
              <h1 className="truncate text-[22px] font-bold leading-tight text-foreground lg:text-[26px]">
                {headingTitle}
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
              {!session ? (
                <button
                  type="button"
                  onClick={() => openAuthModal()}
                  className="press min-h-10 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground hover:opacity-90"
                >
                  Sign in
                </button>
              ) : null}
              <Link
                to="/transactions"
                title="Search activity"
                aria-label="Search activity"
                className="grid size-10 place-items-center rounded-full text-foreground transition-colors hover:bg-muted"
              >
                <Search className="size-5" strokeWidth={1.85} />
              </Link>
              <Link
                to={bellTarget}
                title="Upcoming bills & alerts"
                aria-label="Upcoming bills & alerts"
                className="grid size-10 place-items-center rounded-full text-foreground transition-colors hover:bg-muted"
              >
                <Bell className="size-5" strokeWidth={1.85} />
              </Link>
              {session ? (
                <Link
                  to="/profile"
                  aria-label="Profile and settings"
                  className="inline-flex min-h-10 items-center gap-2 rounded-full p-0.5 transition-colors hover:bg-muted lg:border lg:border-border lg:py-0.5 lg:pl-1 lg:pr-3"
                >
                  <span className="pastel-lavender grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold">
                    {avatarInitial}
                  </span>
                  <span className="hidden max-w-[110px] truncate text-[13px] font-medium text-foreground lg:inline">
                    {shortName}
                  </span>
                  <ChevronDown className="hidden size-3.5 text-muted-foreground lg:inline" />
                </Link>
              ) : null}
            </div>
          </div>
        </header>

        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1460px] px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-2 lg:px-8 lg:pb-12 lg:pt-2">
            {children}
          </div>
        </main>
      </div>

      {/* Native Android-style 5-tab bottom navigation: Home | Activity | Add | Accounts | More */}
      <nav
        aria-label="Primary navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5">
          <BottomTab to="/" label="Home" icon={Home} active={isActive("/")} />
          <BottomTab
            to="/transactions"
            label="Activity"
            icon={ArrowLeftRight}
            active={isActive("/transactions")}
          />
          <Link
            to="/add"
            aria-label="Add transaction"
            className="flex min-h-[52px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground"
          >
            <span className="grid h-8 w-11 place-items-center rounded-[11px] bg-primary text-primary-foreground transition-transform active:scale-95">
              <Plus className="size-5" strokeWidth={2.2} />
            </span>
            <span className={cn(isActive("/add") && "font-semibold text-foreground")}>Add</span>
          </Link>
          <BottomTab
            to="/accounts"
            label="Accounts"
            icon={Landmark}
            active={isActive("/accounts")}
          />
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="More modules and settings"
            className={cn(
              "flex min-h-[52px] flex-col items-center justify-center gap-1 text-[11px] font-medium",
              isMoreRoute || isActive("/profile")
                ? "font-semibold text-foreground"
                : "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "grid h-[30px] w-[50px] place-items-center rounded-full transition-colors",
                isMoreRoute || isActive("/profile") ? "pastel-blue" : "bg-transparent",
              )}
            >
              <MoreHorizontal className="size-5" strokeWidth={2} />
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Clean More Modules & Quick Navigation Sheet (replaces legacy hamburger menu) */}
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md gap-3 rounded-2xl p-5">
          <DialogHeader className="space-y-0">
            <DialogTitle className="text-[18px] font-bold tracking-tight">All modules</DialogTitle>
          </DialogHeader>

          <div className="max-h-[60vh] divide-y divide-border overflow-y-auto -mx-2 px-2">
            {visibleMore.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className="flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted"
              >
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-xl",
                    item.badgeCls ?? "bg-muted text-foreground",
                  )}
                >
                  <item.icon className="size-[18px]" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-foreground">
                    {item.label}
                  </span>
                  {item.description ? (
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {item.description}
                    </span>
                  ) : null}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))}

            <Link
              to="/profile"
              onClick={() => setMoreOpen(false)}
              className="flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted"
            >
              <span className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
                <UserRound className="size-[18px]" strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-foreground">
                  Profile &amp; settings
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  Appearance, modules, achievements &amp; account
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <InstallAppButton variant="sidebar" />
            {isGuest ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void upgradeWithGoogle();
                }}
                className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-[14px] font-medium text-primary-foreground"
              >
                <Sparkles className="size-4" />
                Save with Google
              </button>
            ) : !session ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  openAuthModal();
                }}
                className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-[14px] font-medium text-primary-foreground"
              >
                Sign in
              </button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BottomTab({
  to,
  label,
  icon: Icon,
  active,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "flex min-h-[52px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
        active ? "font-semibold text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "grid h-[30px] w-[50px] place-items-center rounded-full transition-colors",
          active ? "pastel-blue" : "bg-transparent",
        )}
      >
        <Icon className="size-5" strokeWidth={active ? 2.1 : 1.8} />
      </span>
      <span>{label}</span>
    </Link>
  );
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string | undefined }) {
  return (
    <div className="mb-1">
      <h2 className="sr-only">{title}</h2>
      {subtitle ? <p className="text-[14px] text-muted-foreground">{subtitle}</p> : null}
    </div>
  );
}
