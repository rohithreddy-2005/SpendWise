import { CircleDashed } from "lucide-react";
import { ICONS } from "@/components/categoryIcons";

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? CircleDashed;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}
