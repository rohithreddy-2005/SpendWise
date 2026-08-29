import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  House,
  Lightbulb,
  Plus,
  Target,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { useSession } from "@/hooks/useSession";
import { cn } from "@/lib/utils";

type NavItem = { to: string; label: string; icon: LucideIcon };

const HOME: NavItem = { to: "/", label: "Home", icon: House };
const REPORTS: NavItem = { to: "/reports", label: "Reports", icon: BarChart3 };
const FRIENDS: NavItem = { to: "/friends", label: "Friends", icon: Users };
const PROFILE: NavItem = { to: "/profile", label: "Profile", icon: UserRound };

const DESKTOP_EXTRA: NavItem[] = [
  { to: "/budgets", label: "Budgets", icon: Target },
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
  const { session, loading } = useSession();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!loading && !session) navigate({ to: "/auth", replace: true });
  }, [loading, session, navigate]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="label-meta text-muted-foreground">Loading</div>
      </div>
    );
  }

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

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
          {title ? <span className="label-meta text-muted-foreground">{title}</span> : null}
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
      <span className="font-mono text-[9.5px] tracking-wide">{item.label}</span>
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
