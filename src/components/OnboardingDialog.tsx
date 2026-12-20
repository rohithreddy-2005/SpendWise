import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ALL_MODULE_KEYS,
  GOAL_OPTIONS,
  LIFESTYLE_OPTIONS,
  MODULE_META,
  recommendModules,
  useSaveUserPreferences,
  type EnabledModules,
  type GoalKey,
  type LifestyleKey,
  type UserPreferences,
} from "@/lib/preferences";
import { cn } from "@/lib/utils";

export function OnboardingDialog({
  open,
  onOpenChange,
  userId,
  initialPreferences,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
  initialPreferences: UserPreferences;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto p-6 sm:rounded-2xl">
        {open ? (
          <OnboardingForm
            userId={userId}
            initialPreferences={initialPreferences}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function OnboardingForm({
  userId,
  initialPreferences,
  onClose,
}: {
  userId: string | undefined;
  initialPreferences: UserPreferences;
  onClose: () => void;
}) {
  const savePrefs = useSaveUserPreferences(userId);
  const [step, setStep] = useState<1 | 2>(1);
  const [goals, setGoals] = useState<GoalKey[]>(() => [...initialPreferences.primary_goals]);
  const [lifestyle, setLifestyle] = useState<LifestyleKey | null>(initialPreferences.lifestyle);
  const [modules, setModules] = useState<EnabledModules>(() => ({
    ...initialPreferences.enabled_modules,
  }));

  function toggleGoal(key: GoalKey) {
    setGoals((prev) => (prev.includes(key) ? prev.filter((g) => g !== key) : [...prev, key]));
  }

  function goToModules() {
    setModules(recommendModules(goals, lifestyle));
    setStep(2);
  }

  async function handleFinish() {
    try {
      await savePrefs.mutateAsync({
        onboarding_completed: true,
        onboarding_dismissed: true,
        primary_goals: goals,
        lifestyle,
        enabled_modules: modules,
      });
      toast.success("Workspace personalized — change any module anytime in Profile.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your preferences");
    }
  }

  async function handleSkip() {
    try {
      await savePrefs.mutateAsync({ onboarding_dismissed: true });
      onClose();
    } catch {
      onClose();
    }
  }

  return (
    <>
      <DialogHeader>
        <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-accent-foreground">
          <Sparkles className="size-3" />
          Step {step} of 2
        </div>
        <DialogTitle className="font-display text-2xl font-semibold">
          {step === 1 ? "Personalize SpendItWise" : "Choose your visible modules"}
        </DialogTitle>
        <DialogDescription>
          {step === 1
            ? "Pick your goals and optional profile to keep the interface simple. Nothing is ever locked or paid."
            : "Toggle any feature on or off now — every page stays free and accessible anytime in Profile."}
        </DialogDescription>
      </DialogHeader>

      {step === 1 ? (
        <div className="mt-2 space-y-5">
          <div>
            <p className="label-meta mb-2 text-muted-foreground">What matters most to you?</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {GOAL_OPTIONS.map((g) => {
                const selected = goals.includes(g.key);
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => toggleGoal(g.key)}
                    className={cn(
                      "press flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors",
                      selected
                        ? "border-primary bg-accent/70 text-foreground"
                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>
                      <span className="block text-xs font-semibold text-foreground">{g.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                        {g.hint}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 grid size-4 shrink-0 place-items-center rounded border",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input",
                      )}
                    >
                      {selected ? <Check className="size-3" strokeWidth={2.5} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="label-meta mb-2 text-muted-foreground">Lifestyle (optional)</p>
            <div className="grid grid-cols-2 gap-2">
              {LIFESTYLE_OPTIONS.map((opt) => {
                const active = lifestyle === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setLifestyle(active ? null : opt.key)}
                    className={cn(
                      "press rounded-xl border px-3 py-2.5 text-left transition-colors",
                      active
                        ? "border-primary bg-accent/70"
                        : "border-border bg-surface hover:bg-muted/60",
                    )}
                  >
                    <span className="block text-xs font-semibold text-foreground">{opt.label}</span>
                    <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={handleSkip}
              disabled={savePrefs.isPending}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Skip for now
            </button>
            <button
              type="button"
              onClick={goToModules}
              className="press rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
            >
              Next: Modules
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-4">
          <ul className="divide-y divide-border/70 rounded-2xl border border-border bg-surface">
            {ALL_MODULE_KEYS.map((key) => (
              <li key={key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-foreground">{MODULE_META[key].label}</p>
                  <p className="text-xs text-muted-foreground">{MODULE_META[key].description}</p>
                </div>
                <input
                  type="checkbox"
                  aria-label={`Show ${MODULE_META[key].label}`}
                  checked={modules[key]}
                  onChange={(e) => setModules((m) => ({ ...m, [key]: e.target.checked }))}
                  className="size-5 shrink-0 accent-[var(--color-primary)]"
                />
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-xl border border-border px-4 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleFinish}
              disabled={savePrefs.isPending}
              className="press rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {savePrefs.isPending ? "Saving..." : "Save workspace"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
