export type BadgeDef = {
  code: string;
  name: string;
  icon: string;
  hint: string;
};

/** Achievements unlocked server-side; the client only renders them. */
export const BADGES: BadgeDef[] = [
  { code: "first_log", name: "First step", icon: "Footprints", hint: "Log your first expense" },
  { code: "quarter_century", name: "Regular", icon: "NotebookPen", hint: "Log 25 expenses" },
  { code: "century", name: "Centurion", icon: "Layers", hint: "Log 100 expenses" },
  { code: "streak_7", name: "Week strong", icon: "Flame", hint: "Log 7 days in a row" },
  { code: "streak_30", name: "Unbroken", icon: "Zap", hint: "Log 30 days in a row" },
  { code: "planner", name: "Planner", icon: "Target", hint: "Set a budget for this month" },
  {
    code: "budget_hero",
    name: "Under budget",
    icon: "ShieldCheck",
    hint: "Finish a month inside your limits",
  },
  { code: "social", name: "Better together", icon: "Users", hint: "Add your first friend" },
  { code: "silver", name: "Silver tier", icon: "Medal", hint: "Reach 750 points" },
  { code: "gold", name: "Gold tier", icon: "Trophy", hint: "Reach 2,000 points" },
  { code: "platinum", name: "Platinum tier", icon: "Gem", hint: "Reach 5,000 points" },
  { code: "diamond", name: "Diamond tier", icon: "Crown", hint: "Reach 10,000 points" },
];

export function badgeDef(code: string): BadgeDef {
  return BADGES.find((b) => b.code === code) ?? { code, name: code, icon: "Award", hint: "" };
}
