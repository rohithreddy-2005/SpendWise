import {
  Bus,
  Car,
  Cigarette,
  CircleDashed,
  Clapperboard,
  Coffee,
  Dumbbell,
  GraduationCap,
  Gift,
  HeartPulse,
  Home,
  Landmark,
  PawPrint,
  Plane,
  Repeat,
  ShoppingBag,
  Smartphone,
  Sparkles,
  UtensilsCrossed,
  Wine,
  type LucideIcon,
} from "lucide-react";

export const ICONS: Record<string, LucideIcon> = {
  UtensilsCrossed,
  Bus,
  Home,
  ShoppingBag,
  Clapperboard,
  HeartPulse,
  Wine,
  Cigarette,
  Repeat,
  CircleDashed,
  Coffee,
  Car,
  Plane,
  Dumbbell,
  GraduationCap,
  Gift,
  Landmark,
  PawPrint,
  Smartphone,
  Sparkles,
};

export const ICON_NAMES = Object.keys(ICONS);

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? CircleDashed;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}
