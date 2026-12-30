import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  MoreVertical,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { MarkBoughtDialog } from "@/components/MarkBoughtDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { SaveTowardDialog } from "@/components/SaveTowardDialog";
import { WishlistDialog } from "@/components/WishlistDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSession } from "@/hooks/useSession";
import {
  useAddWishlistItem,
  useDeleteWishlistItem,
  useProfile,
  useUpdateWishlistItem,
  useWishlistItems,
  type WishlistItemWithCategory,
} from "@/lib/data";
import {
  computeWishlistSavings,
  formatMoney,
  sortWishlistItems,
  type WishlistPriority,
  type WishlistStatus,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wishlist")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Plan to buy — SpendItWise" },
      {
        name: "description",
        content:
          "Save for future purchases with intent. Set targets, track monthly savings, and celebrate when you reach your goals.",
      },
      { property: "og:title", content: "Plan to buy — SpendItWise" },
      {
        property: "og:description",
        content: "Plan and track big purchases with visual savings progress.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Plan to buy">
      <WishlistPage />
    </AppShell>
  ),
});

const PRIORITY_BADGE: Record<WishlistPriority, { label: string; className: string }> = {
  high: { label: "High", className: "bg-warn/15 text-warn border-warn/30" },
  medium: { label: "Medium", className: "bg-primary/10 text-primary border-primary/25" },
  low: { label: "Low", className: "bg-muted text-muted-foreground border-border" },
};

function WishlistPage() {
  const { user, openAuthModal } = useSession();
  const { data: profile } = useProfile(user?.id);
  const currency = "INR";

  const { data: allItems = [], isLoading, isError, refetch } = useWishlistItems(user?.id);
  const addMutation = useAddWishlistItem(user?.id);
  const updateMutation = useUpdateWishlistItem();
  const deleteMutation = useDeleteWishlistItem();

  const [activeFilter, setActiveFilter] = useState<WishlistStatus>("planned");
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<WishlistItemWithCategory | null>(null);
  const [savingItem, setSavingItem] = useState<WishlistItemWithCategory | null>(null);
  const [buyingItem, setBuyingItem] = useState<WishlistItemWithCategory | null>(null);

  // Group and sort items
  const plannedItems = useMemo(
    () => sortWishlistItems(allItems.filter((i) => i.status === "planned")),
    [allItems],
  );
  const boughtItems = useMemo(
    () => sortWishlistItems(allItems.filter((i) => i.status === "bought")),
    [allItems],
  );
  const droppedItems = useMemo(
    () => sortWishlistItems(allItems.filter((i) => i.status === "dropped")),
    [allItems],
  );

  const displayedItems = useMemo(() => {
    if (activeFilter === "planned") return plannedItems;
    if (activeFilter === "bought") return boughtItems;
    return droppedItems;
  }, [activeFilter, plannedItems, boughtItems, droppedItems]);

  // Totals for planned items
  const totals = useMemo(() => {
    const totalValue = plannedItems.reduce((acc, i) => acc + Number(i.price), 0);
    const totalSaved = plannedItems.reduce(
      (acc, i) => acc + Math.min(Number(i.price), Number(i.saved_amount)),
      0,
    );
    const totalNeeded = Math.max(0, totalValue - totalSaved);
    const overallPct = totalValue > 0 ? Math.min(100, (totalSaved / totalValue) * 100) : 0;
    return { totalValue, totalSaved, totalNeeded, overallPct };
  }, [plannedItems]);

  function handleOpenCreate() {
    if (!user) {
      openAuthModal("Sign in to plan and save for your wishlist purchases.");
      return;
    }
    setCreateDialogOpen(true);
  }

  function handleSaveToward(item: WishlistItemWithCategory) {
    if (!user) {
      openAuthModal("Sign in to track your savings progress.");
      return;
    }
    setSavingItem(item);
  }

  function handleMarkBought(item: WishlistItemWithCategory) {
    if (!user) {
      openAuthModal("Sign in to mark purchases as bought.");
      return;
    }
    setBuyingItem(item);
  }

  function handleDelete(item: WishlistItemWithCategory) {
    deleteMutation.mutate(item.id, {
      onSuccess: () => {
        toast("Item deleted", {
          action: {
            label: "Undo",
            onClick: () => {
              addMutation.mutate({
                name: item.name,
                price: Number(item.price),
                saved_amount: Number(item.saved_amount),
                priority: item.priority as WishlistPriority,
                target_date: item.target_date,
                category_id: item.category_id,
                url: item.url,
                note: item.note,
              });
            },
          },
        });
      },
      onError: (err: unknown) => {
        toast.error(err instanceof Error ? err.message : "Failed to delete item");
      },
    });
  }

  function handleStatusChange(item: WishlistItemWithCategory, newStatus: WishlistStatus) {
    updateMutation.mutate(
      { id: item.id, status: newStatus },
      {
        onSuccess: () => {
          if (newStatus === "dropped") toast.info("Item moved to dropped");
          if (newStatus === "planned") toast.success("Item restored to planned");
        },
        onError: (err: unknown) => {
          toast.error(err instanceof Error ? err.message : "Failed to update item");
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageTitle
          title="Plan to buy"
          subtitle="Dream, save, and purchase without guilt. Give every big purchase a timeline and a goal."
        />
        <button
          onClick={handleOpenCreate}
          className="press flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Plus className="size-4" strokeWidth={2.25} />
          <span>Plan purchase</span>
        </button>
      </div>

      {/* Totals Header Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="pastel-lavender rise-in flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Total wishlist value</p>
          <div>
            <p className="figure-xl text-[clamp(22px,4vw,28px)] leading-tight">
              {formatMoney(totals.totalValue, currency)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">
              {plannedItems.length} planned {plannedItems.length === 1 ? "item" : "items"}
            </p>
          </div>
        </div>
        <div
          className="pastel-mint rise-in flex min-h-[118px] flex-col justify-between rounded-[20px] p-4"
          style={{ animationDelay: "40ms" }}
        >
          <p className="pastel-sub text-[13px] font-medium">Total saved</p>
          <div>
            <p className="figure-xl text-[clamp(22px,4vw,28px)] leading-tight">
              {formatMoney(totals.totalSaved, currency)}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface/75">
              <div
                className="liquid-fill h-full rounded-full bg-good"
                style={{ width: `${totals.overallPct}%` }}
              />
            </div>
          </div>
        </div>
        <div
          className="pastel-blue rise-in flex min-h-[118px] flex-col justify-between rounded-[20px] p-4"
          style={{ animationDelay: "80ms" }}
        >
          <p className="pastel-sub text-[13px] font-medium">Still needed</p>
          <div>
            <p className="figure-xl text-[clamp(22px,4vw,28px)] leading-tight">
              {formatMoney(totals.totalNeeded, currency)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">
              {Math.round(totals.overallPct)}% funded overall
            </p>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveFilter("planned")}
            className={cn(
              "press min-h-12 shrink-0 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors sm:min-h-10",
              activeFilter === "planned"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            Planned ({plannedItems.length})
          </button>
          <button
            onClick={() => setActiveFilter("bought")}
            className={cn(
              "press min-h-12 shrink-0 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors sm:min-h-10",
              activeFilter === "bought"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            Bought ({boughtItems.length})
          </button>
          <button
            onClick={() => setActiveFilter("dropped")}
            className={cn(
              "press min-h-12 shrink-0 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors sm:min-h-10",
              activeFilter === "dropped"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            Dropped ({droppedItems.length})
          </button>
        </div>
      </div>

      {/* Cards List, Loading, Error, or Empty State */}
      {isError ? (
        <QueryErrorBanner
          message="Couldn't load your planned purchases. Check your connection and retry."
          onRetry={() => void refetch()}
        />
      ) : isLoading ? (
        <PanelSkeleton rows={3} />
      ) : displayedItems.length === 0 ? (
        <div className="panel rise-in flex flex-col items-center justify-center p-8 text-center sm:p-12">
          <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
            {activeFilter === "planned" ? (
              <Sparkles className="size-6 text-primary" />
            ) : activeFilter === "bought" ? (
              <CheckCircle2 className="size-6 text-good" />
            ) : (
              <PiggyBank className="size-6 text-muted-foreground" />
            )}
          </div>
          <h3 className="mt-4 text-base font-semibold text-foreground">
            {activeFilter === "planned"
              ? "No planned purchases yet"
              : activeFilter === "bought"
                ? "No completed purchases yet"
                : "No dropped items"}
          </h3>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {activeFilter === "planned"
              ? "Add something you've been eyeing, set a target date, and stash savings towards it without touching your living expenses."
              : activeFilter === "bought"
                ? "When you purchase an item on your wishlist, mark it as bought to record your accomplishment!"
                : "Items you decide not to purchase can be dropped here to keep your active list clean."}
          </p>
          {activeFilter === "planned" ? (
            <button
              onClick={handleOpenCreate}
              className="press mt-5 flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-[13px] font-semibold text-primary-foreground"
            >
              <Plus className="size-3.5" />
              <span>Plan your first purchase</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {displayedItems.map((item, idx) => {
            const savings = computeWishlistSavings(
              Number(item.price),
              Number(item.saved_amount),
              item.target_date,
            );
            const priorityConfig =
              PRIORITY_BADGE[item.priority as WishlistPriority] ?? PRIORITY_BADGE.medium;

            return (
              <div
                key={item.id}
                className="panel rise-in flex flex-col justify-between p-4 transition-shadow hover:"
                style={{ animationDelay: `${idx * 40}ms` }}
              >
                <div>
                  {/* Top row: Priority, category, menu */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 tabular text-[11px] font-medium",
                          priorityConfig.className,
                        )}
                      >
                        {priorityConfig.label}
                      </span>
                      {item.categories ? (
                        <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 tabular text-[11px] text-muted-foreground">
                          <CategoryIcon name={item.categories.icon} className="size-3" />
                          <span>{item.categories.name}</span>
                        </span>
                      ) : null}
                      {item.status === "bought" ? (
                        <span className="rounded-md bg-good/15 px-2 py-0.5 tabular text-[11px] font-medium text-good">
                          Bought
                        </span>
                      ) : null}
                      {item.status === "dropped" ? (
                        <span className="rounded-md bg-muted px-2 py-0.5 tabular text-[11px] text-muted-foreground">
                          Dropped
                        </span>
                      ) : null}
                    </div>

                    {/* Actions Menu */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          className="press grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Item options"
                        >
                          <MoreVertical className="size-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem
                          onClick={() => setEditingItem(item)}
                          className="flex items-center gap-2 cursor-pointer"
                        >
                          <Pencil className="size-3.5 text-muted-foreground" />
                          <span>Edit details</span>
                        </DropdownMenuItem>

                        {item.status === "planned" ? (
                          <DropdownMenuItem
                            onClick={() => handleStatusChange(item, "dropped")}
                            className="flex items-center gap-2 cursor-pointer text-muted-foreground"
                          >
                            <XCircle className="size-3.5 text-muted-foreground" />
                            <span>Drop goal</span>
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onClick={() => handleStatusChange(item, "planned")}
                            className="flex items-center gap-2 cursor-pointer text-primary"
                          >
                            <RotateCcw className="size-3.5" />
                            <span>Restore to planned</span>
                          </DropdownMenuItem>
                        )}

                        <DropdownMenuItem
                          onClick={() => handleDelete(item)}
                          className="flex items-center gap-2 cursor-pointer text-bad focus:text-bad"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Name & Link */}
                  <div className="mt-2.5">
                    <div className="flex items-baseline gap-2">
                      <h4 className="text-base font-semibold text-foreground">{item.name}</h4>
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-muted-foreground hover:text-primary transition-colors"
                          title="Open product link"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      ) : null}
                    </div>

                    {item.note ? (
                      <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{item.note}</p>
                    ) : null}
                  </div>

                  {/* Progress Bar & Amounts */}
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="tabular font-medium text-foreground">
                        {formatMoney(Number(item.saved_amount), currency)}
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          of {formatMoney(Number(item.price), currency)}
                        </span>
                      </span>
                      <span className="tabular text-[11px] text-muted-foreground">
                        {Math.round(savings.progressPct)}%
                      </span>
                    </div>

                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "liquid-fill h-full rounded-full transition-all",
                          savings.progressPct >= 100 ? "bg-good" : "bg-primary",
                        )}
                        style={{ width: `${savings.progressPct}%` }}
                      />
                    </div>

                    {/* Still needed & monthly saving math */}
                    <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[11px]">
                      {savings.stillNeeded > 0 ? (
                        <span className="tabular text-muted-foreground">
                          {formatMoney(savings.stillNeeded, currency)} still needed
                        </span>
                      ) : (
                        <span className="tabular text-good font-medium">Ready to buy!</span>
                      )}

                      {/* Target date calculation */}
                      {item.target_date ? (
                        savings.isPast ? (
                          <span className="tabular text-warn">Target date passed</span>
                        ) : savings.isLessThanOneMonth ? (
                          <span className="tabular text-primary font-medium">
                            Save {formatMoney(savings.monthlySaving ?? 0, currency)} this month
                          </span>
                        ) : savings.monthlySaving ? (
                          <span className="tabular text-primary font-medium">
                            Save {formatMoney(savings.monthlySaving, currency)} / mo (
                            {savings.monthsLeft} mo left)
                          </span>
                        ) : null
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Bottom Action Buttons */}
                {item.status === "planned" ? (
                  <div className="mt-5 flex items-center gap-2 border-t border-border/60 pt-3">
                    <button
                      onClick={() => handleSaveToward(item)}
                      className="press flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-center text-xs font-medium text-foreground hover:bg-muted transition-colors"
                    >
                      + I saved towards this
                    </button>
                    <button
                      onClick={() => handleMarkBought(item)}
                      className="press flex items-center gap-1.5 rounded-xl bg-good/15 px-3 py-1.5 text-xs font-medium text-good hover:bg-good/25 transition-colors"
                    >
                      <Check className="size-3.5" />
                      <span>Mark bought</span>
                    </button>
                  </div>
                ) : item.status === "dropped" ? (
                  <div className="mt-4 border-t border-border/60 pt-2.5">
                    <button
                      onClick={() => handleStatusChange(item, "planned")}
                      className="press flex items-center gap-1.5 text-xs text-primary hover:underline"
                    >
                      <RotateCcw className="size-3" />
                      <span>Restore to planned purchases</span>
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Dialog */}
      <WishlistDialog
        open={createDialogOpen || Boolean(editingItem)}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setCreateDialogOpen(false);
            setEditingItem(null);
          }
        }}
        item={editingItem}
        userId={user?.id}
        currency={currency}
      />

      {/* Save Toward Dialog */}
      <SaveTowardDialog
        open={Boolean(savingItem)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSavingItem(null);
        }}
        item={savingItem}
        currency={currency}
      />

      {/* Mark as Bought Dialog */}
      <MarkBoughtDialog
        open={Boolean(buyingItem)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setBuyingItem(null);
        }}
        item={buyingItem}
        userId={user?.id}
        currency={currency}
      />
    </div>
  );
}
