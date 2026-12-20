import { useRef, useState } from "react";
import { Camera, Check, Loader2, ScanLine, X } from "lucide-react";
import { toast } from "sonner";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useSession } from "@/hooks/useSession";
import { useAddExpense, useCategories, useProfile } from "@/lib/data";
import {
  getPreferredAccountId,
  isSpendAccount,
  setPreferredAccountId,
  useAccounts,
} from "@/lib/ledger";
import { newClientRequestId } from "@/lib/money";
import { haptic } from "@/lib/motion";
import { compressImage, useReceiptScan } from "@/lib/receipt";
import { formatMoney, toISODate } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export function ReceiptScanner() {
  const { user, openAuthModal } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: accounts = [] } = useAccounts(user?.id);
  const activeAccounts = accounts.filter((a) => a.status === "active" && a.id && isSpendAccount(a));
  const addExpense = useAddExpense(user?.id);
  const scan = useReceiptScan();
  const fileRef = useRef<HTMLInputElement>(null);

  const currency = profile?.currency ?? "INR";
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [spentOn, setSpentOn] = useState(toISODate(new Date()));
  const [saved, setSaved] = useState(false);

  function reset() {
    setPreview(null);
    setMerchant("");
    setAmount("");
    setCategoryId(null);
    setSpentOn(toISODate(new Date()));
    setSaved(false);
    scan.reset();
  }

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    haptic(10);
    reset();
    setOpen(true);
    try {
      const image = await compressImage(file);
      setPreview(image);
      const result = await scan.mutateAsync(image);
      setMerchant(result.merchant ?? "");
      setAmount(result.amount ? String(result.amount) : "");
      setCategoryId(result.category_id);
      setSpentOn(result.spent_on ?? toISODate(new Date()));
      haptic([8, 24, 10]);
      if (result.note && result.confidence === "low" && !result.amount) {
        toast.info("AI receipt scanning is coming soon", {
          description: "Please enter your receipt details manually.",
        });
      } else if (!result.amount) {
        toast("Couldn't read the total", { description: "Type the amount and save." });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read that receipt");
    }
  }

  async function save() {
    if (!user) {
      openAuthModal("Sign in to save scanned receipt expenses.");
      return;
    }
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter the amount on the receipt");
      return;
    }
    if (!categoryId) {
      toast.error("Pick a category");
      return;
    }
    const pref = getPreferredAccountId(user.id);
    const chosenAccount =
      activeAccounts.find((a) => a.id === pref)?.id ?? activeAccounts[0]?.id ?? null;
    if (!chosenAccount) {
      toast.error("Create an account on Accounts first before saving a receipt.");
      return;
    }
    try {
      setPreferredAccountId(user.id, chosenAccount);
      await addExpense.mutateAsync({
        amount: value,
        category_id: categoryId,
        account_id: chosenAccount,
        note: merchant.trim() || null,
        spent_on: spentOn,
        client_request_id: newClientRequestId(),
      });
      haptic([10, 30, 14]);
      setSaved(true);
      toast.success(`${formatMoney(value, currency)} · ${merchant.trim() || "Receipt"}`, {
        description: "Saved from your receipt photo.",
      });
      window.setTimeout(() => {
        setOpen(false);
        reset();
      }, 700);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that expense");
    }
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={onPick}
      />
      <button
        onClick={() => fileRef.current?.click()}
        className="press flex w-full min-h-14 items-center gap-3 rounded-3xl border border-border bg-surface px-4 py-4 text-left shadow-jar"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary">
          <ScanLine className="size-5" />
        </span>
        <span className="min-w-0">
          <span className="block font-display text-[15px] font-semibold">Scan a receipt</span>
          <span className="block truncate text-sm text-muted-foreground">
            Snap a photo — store, amount, date and category fill themselves in
          </span>
        </span>
        <Camera className="ml-auto size-5 shrink-0 text-muted-foreground" />
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
          <button
            aria-label="Close"
            className="absolute inset-0"
            onClick={() => {
              setOpen(false);
              reset();
            }}
          />
          <div className="sheet-in relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-border bg-surface px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4 shadow-lift sm:max-w-md sm:rounded-3xl sm:pb-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">Receipt</h2>
              <button
                onClick={() => {
                  setOpen(false);
                  reset();
                }}
                aria-label="Close receipt"
                className="press grid size-11 place-items-center rounded-full text-muted-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            {preview ? (
              <img
                src={preview}
                alt="Receipt you photographed"
                className="mb-4 max-h-44 w-full rounded-2xl object-cover"
              />
            ) : null}

            {scan.isPending ? (
              <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Reading your receipt…
              </p>
            ) : saved ? (
              <div className="grid place-items-center py-8">
                <span className="check-pop grid size-16 place-items-center rounded-full bg-good/15 text-good">
                  <Check className="size-8" strokeWidth={2} />
                </span>
              </div>
            ) : (
              <div className="space-y-4">
                {scan.data?.note && scan.data?.confidence === "low" ? (
                  <div className="rounded-2xl border border-primary/20 bg-primary/8 p-3 text-xs text-muted-foreground">
                    {scan.data.note}
                  </div>
                ) : null}
                <Field label="Store">
                  <input
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    placeholder="Where you paid"
                    className="input-line"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={`Amount (${currency})`}>
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                      inputMode="decimal"
                      placeholder="0.00"
                      className="input-line tabular"
                    />
                  </Field>
                  <Field label="Date">
                    <input
                      type="date"
                      value={spentOn}
                      onChange={(e) => setSpentOn(e.target.value)}
                      className="input-line tabular"
                    />
                  </Field>
                </div>

                <div>
                  <p className="label-meta mb-2 text-muted-foreground">Category</p>
                  <div className="flex flex-wrap gap-2">
                    {categories.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setCategoryId(c.id)}
                        className={cn(
                          "press inline-flex min-h-11 items-center gap-2 rounded-2xl border px-3 text-sm",
                          categoryId === c.id
                            ? "border-primary bg-primary/12 text-foreground"
                            : "border-border bg-background text-muted-foreground",
                        )}
                      >
                        <CategoryIcon name={c.icon} className="size-4" />
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={save}
                  disabled={addExpense.isPending}
                  className="press min-h-14 w-full rounded-2xl bg-primary text-sm font-medium text-primary-foreground shadow-gold disabled:opacity-60"
                >
                  {addExpense.isPending ? "Saving…" : "Save expense"}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label-meta mb-1.5 block text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
