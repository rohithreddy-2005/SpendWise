import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ACCOUNT_TYPE_LABEL,
  useCreateAccount,
  useUpdateAccount,
  type AccountBalanceRow,
  type AccountType,
} from "@/lib/ledger";
import { paiseToInputString, parseRupeesToPaise, todayIST } from "@/lib/money";

interface QuickAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
  account?: AccountBalanceRow | null;
  presetName?: string;
  presetType?: AccountType;
  onSaved?: (accountId: string) => void;
}

const ACCOUNT_TYPES: AccountType[] = [
  "savings_bank",
  "cash",
  "digital_wallet",
  "current_bank",
  "custom",
];

export function QuickAccountDialog({
  open,
  onOpenChange,
  userId,
  account,
  presetName = "",
  presetType = "savings_bank",
  onSaved,
}: QuickAccountDialogProps) {
  const create = useCreateAccount(userId);
  const update = useUpdateAccount();
  const isEditing = Boolean(account);
  const hasPostings = Boolean(account && (account.posting_count ?? 0) > 0);

  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("savings_bank");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [openingDate, setOpeningDate] = useState(() => todayIST());
  const [institution, setInstitution] = useState("");
  const [description, setDescription] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (account) {
      setName(account.name ?? "");
      setAccountType((account.account_type as AccountType) ?? "savings_bank");
      setOpeningBalance(paiseToInputString(Number(account.opening_balance_paise ?? 0)));
      setOpeningDate(account.opening_balance_date ?? todayIST());
      setInstitution(account.institution_name ?? "");
      setDescription(account.description ?? "");
      setShowMore(Boolean(account.institution_name || account.description));
    } else {
      setName(presetName);
      setAccountType(presetType);
      setOpeningBalance("0");
      setOpeningDate(todayIST());
      setInstitution("");
      setDescription("");
      setShowMore(false);
    }
  }, [open, account, presetName, presetType]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 60) {
      setErrorMsg("Enter an account name (1–60 characters).");
      return;
    }

    let openingPaise = 0;
    try {
      openingPaise = parseRupeesToPaise(openingBalance || "0", {
        allowZero: true,
        allowNegative: true,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Enter a valid opening balance.");
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && account?.id) {
        const saved = await update.mutateAsync({
          id: account.id,
          name: trimmedName,
          account_type: accountType,
          institution_name: institution || null,
          description: description || null,
          ...(!hasPostings
            ? {
                opening_balance_paise: openingPaise,
                opening_balance_date: openingDate || todayIST(),
              }
            : {}),
        });
        toast.success("Account updated");
        onSaved?.(saved.id);
      } else {
        const saved = await create.mutateAsync({
          name: trimmedName,
          account_type: accountType,
          opening_balance_paise: openingPaise,
          opening_balance_date: openingDate || todayIST(),
          institution_name: institution || null,
          description: description || null,
        });
        toast.success(`${trimmedName} added`);
        onSaved?.(saved.id);
      }
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save account";
      setErrorMsg(
        msg.toLowerCase().includes("unique") || msg.toLowerCase().includes("duplicate")
          ? "You already have an active account with that name."
          : msg,
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit account" : "Add an account"}</DialogTitle>
          <DialogDescription>
            Opening balances set your starting point and never count as income. Never enter bank
            passwords, card numbers, or UPI PINs.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
            >
              {errorMsg}
            </div>
          ) : null}

          <div>
            <label htmlFor="acct-name" className="label-meta mb-1 block text-muted-foreground">
              Account name
            </label>
            <input
              id="acct-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HDFC Savings, Wallet Cash, Paytm"
              maxLength={60}
              required
              className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div>
            <label htmlFor="acct-type" className="label-meta mb-1 block text-muted-foreground">
              Type
            </label>
            <select
              id="acct-type"
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as AccountType)}
              className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="acct-opening" className="label-meta mb-1 block text-muted-foreground">
                Opening balance (₹)
              </label>
              <input
                id="acct-opening"
                type="text"
                inputMode="decimal"
                value={openingBalance}
                disabled={hasPostings}
                onChange={(e) => setOpeningBalance(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60"
              />
            </div>

            <div>
              <label htmlFor="acct-date" className="label-meta mb-1 block text-muted-foreground">
                As of date (IST)
              </label>
              <input
                id="acct-date"
                type="date"
                value={openingDate}
                disabled={hasPostings}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60"
              />
            </div>
          </div>

          {hasPostings ? (
            <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              This account already has transactions, so its opening balance is locked to preserve
              history. Use <strong>Reconcile</strong> on the Accounts page to adjust the balance.
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => setShowMore((s) => !s)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showMore ? "Hide optional details" : "Add optional details"}
          </button>

          {showMore ? (
            <div className="space-y-3 rounded-xl bg-muted/30 p-3">
              <div>
                <label htmlFor="acct-inst" className="label-meta mb-1 block text-muted-foreground">
                  Bank / app name (optional)
                </label>
                <input
                  id="acct-inst"
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. SBI, HDFC, GPay"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <div>
                <label htmlFor="acct-desc" className="label-meta mb-1 block text-muted-foreground">
                  Note (optional)
                </label>
                <input
                  id="acct-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={240}
                  placeholder="e.g. Salary & daily UPI"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>
          ) : null}

          <DialogFooter className="pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="press rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {submitting ? "Saving..." : isEditing ? "Save changes" : "Create account"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
