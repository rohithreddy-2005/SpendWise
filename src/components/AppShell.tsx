import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  House,
  Lightbulb,
  Loader2,
  Menu,
  Plus,
  Sparkles,
  Target,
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
import { useSession } from "@/hooks/useSession";
import { cn } from "@/lib/utils";

type NavItem = { to: string; label: string; icon: LucideIcon };

const HOME: NavItem = { to: "/", label: "Home", icon: House };
const REPORTS: NavItem = { to: "/reports", label: "Reports", icon: BarChart3 };
const FRIENDS: NavItem = { to: "/friends", label: "Friends", icon: Users };
const PROFILE: NavItem = { to: "/profile", label: "Profile", icon: UserRound };

const DESKTOP_EXTRA: NavItem[] = [
  { to: "/budgets", label: "Budgets", icon: Target },
  { to: "/wishlist", label: "Plan to buy", icon: Sparkles },
  { to: "/insights", label: "Insights", icon: Lightbulb },
];

function Wordmark() {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-display text-[22px] font-semibold tracking-tight leading-none">
        SpendWise
      </span>
    </div>
  );
}

export function AppShell({ children, title }: { children: ReactNode; title?: string }) {
  const { session, loading, error, retryGuest } = useSession();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!loading && !session && !error) {
      navigate({ to: "/auth", replace: true });
    }
  }, [loading, session, error, navigate]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
        <Loader2 className="size-6 animate-spin text-primary" />
        <div className="label-meta text-muted-foreground">Setting up SpendWise…</div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-card">
          <h2 className="font-display text-lg font-semibold text-foreground">Welcome to SpendWise</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {error.toLowerCase().includes("disabled") || error.toLowerCase().includes("provider")
              ? "Anonymous sign-ins are not enabled yet in your Supabase project. You can enable them in Supabase Auth > Providers, or sign in below."
              : `Could not start a guest session: ${error}`}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              onClick={() => retryGuest()}
              className="press min-h-11 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
            >
              Retry
            </button>
            <Link
              to="/auth"
              className="press flex min-h-11 w-full items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Sign in with account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));
  const isMoreActive =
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
          <p className="label-meta mt-1 text-muted-foreground">Spend with intent</p>
        </div>

        <nav className="mt-8 flex flex-1 flex-col gap-1">
          {[HOME, REPORTS, ...DESKTOP_EXTRA, FRIENDS, PROFILE].map((item) => (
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
          Add expense
        </Link>
      </aside>

      {/* Mobile header */}
      <header className="no-print sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between px-5">
          <Wordmark />
          <div className="flex items-center gap-2.5">
            {title ? <span className="label-meta text-muted-foreground mr-1">{title}</span> : null}
            <TopNavMenu isActive={isMoreActive} />
          </div>
        </div>
      </header>

      <main className="lg:pl-60">
        <div className="mx-auto w-full max-w-5xl px-5 pb-28 pt-5 lg:px-10 lg:pb-16 lg:pt-10">
          {children}
        </div>
      </main>

      {/* Mobile / tablet bottom nav */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <TabLink item={HOME} active={isActive("/")} />
          <TabLink item={REPORTS} active={isActive("/reports")} />
          <div className="flex items-start justify-center">
            <Link
              to="/add"
              aria-label="Add expense"
              className="-mt-5 grid size-12 place-items-center rounded-full bg-primary text-primary-foreground ring-4 ring-background transition-transform active:scale-95"
            >
              <Plus className="size-5" strokeWidth={2.25} />
            </Link>
          </div>
          <TabLink item={FRIENDS} active={isActive("/friends")} />
          <TabLink item={PROFILE} active={isActive("/profile")} />
        </div>
      </nav>
    </div>
  );
}

function TopNavMenu({ isActive }: { isActive: boolean }) {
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
        <DropdownMenuItem asChild>
          <Link to="/budgets" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <Target className="size-4 text-muted-foreground" />
            <span>Budgets</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/wishlist" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <Sparkles className="size-4 text-muted-foreground" />
            <span>Plan to buy</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/insights" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <Lightbulb className="size-4 text-muted-foreground" />
            <span>Insights</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/profile" className="flex w-full items-center gap-2.5 cursor-pointer py-2">
            <UserRound className="size-4 text-muted-foreground" />
            <span>Profile</span>
          </Link>
        </DropdownMenuItem>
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
