import {
  Award,
  Crown,
  Flame,
  Footprints,
  Gem,
  Layers,
  Lock,
  Medal,
  NotebookPen,
  ShieldCheck,
  Target,
  Trophy,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { BADGES } from "@/lib/badges";
import { cn } from "@/lib/utils";

const BADGE_ICONS: Record<string, LucideIcon> = {
  Footprints,
  NotebookPen,
  Layers,
  Flame,
  Zap,
  Target,
  ShieldCheck,
  Users,
  Medal,
  Trophy,
  Gem,
  Crown,
  Award,
};

export function BadgeShelf({ earned }: { earned: { code: string; earned_on: string }[] }) {
  const map = new Map(earned.map((b) => [b.code, b.earned_on]));
  const unlocked = BADGES.filter((b) => map.has(b.code));
  const locked = BADGES.filter((b) => !map.has(b.code));
  const ordered = [...unlocked, ...locked];

  return (
    <div className="panel rise-in p-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] font-semibold">Achievements</span>
        <span className="text-[13px] font-medium text-muted-foreground tabular">
          {unlocked.length}/{BADGES.length}
        </span>
      </div>

      <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {ordered.map((b, i) => {
          const on = map.get(b.code);
          const Icon = BADGE_ICONS[b.icon] ?? Award;
          return (
            <li key={b.code} className="flex flex-col items-center gap-1.5 text-center">
              <span
                title={on ? `${b.name} · earned ${on}` : `Locked — ${b.hint}`}
                className={cn(
                  "grid size-12 place-items-center rounded-2xl transition-colors",
                  on ? "pastel-cream check-pop" : "bg-muted text-faint",
                )}
                style={on ? { animationDelay: `${i * 35}ms` } : undefined}
              >
                {on ? (
                  <Icon className="size-5" strokeWidth={1.9} aria-hidden />
                ) : (
                  <Lock className="size-4" strokeWidth={1.9} aria-hidden />
                )}
              </span>
              <span
                className={cn(
                  "text-[12px] leading-tight",
                  on ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {on ? b.name : b.hint}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
