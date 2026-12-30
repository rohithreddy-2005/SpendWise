import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, User, AlertCircle, Mail } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSession } from "@/hooks/useSession";

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        fill="#EA4335"
      />
    </svg>
  );
}

export function AuthPopup() {
  const { isAuthModalOpen, closeAuthModal, authModalReason, signInWithGoogle, signInAsGuest } =
    useSession();

  const [googlePending, setGooglePending] = useState(false);
  const [guestPending, setGuestPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isPending = googlePending || guestPending;

  function formatError(rawError: unknown): string {
    const msg =
      rawError instanceof Error ? rawError.message : typeof rawError === "string" ? rawError : "";

    const lower = msg.toLowerCase();
    if (
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("network error") ||
      lower.includes("connection reset")
    ) {
      return "Can't reach the server. Check your internet or enable Secure DNS in your browser (Settings > Security > Use secure DNS > Cloudflare or Google).";
    }
    if (lower.includes("provider is not enabled") || lower.includes("unsupported provider")) {
      return "Google sign-in isn't set up yet.";
    }
    return msg || "Something went wrong. Please try again.";
  }

  async function handleGoogleClick() {
    setErrorMessage(null);
    setGooglePending(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMessage(formatError(err));
      setGooglePending(false);
    }
  }

  async function handleGuestClick() {
    setErrorMessage(null);
    setGuestPending(true);
    try {
      const res = await signInAsGuest();
      if (res.error) {
        setErrorMessage(formatError(res.error));
      }
    } catch (err) {
      setErrorMessage(formatError(err));
    } finally {
      setGuestPending(false);
    }
  }

  return (
    <Dialog
      open={isAuthModalOpen}
      onOpenChange={(open) => {
        if (!open) {
          setErrorMessage(null);
          closeAuthModal();
        }
      }}
    >
      <DialogContent className="max-w-md p-6 sm:rounded-2xl">
        <DialogHeader className="space-y-2 text-center sm:text-center">
          <div className="mx-auto">
            <BrandMark size={48} />
          </div>
          <DialogTitle className="text-[22px] font-bold tracking-tight text-foreground">
            Welcome to SpendItWise
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {authModalReason ||
              "Track your expenses, set monthly budgets, and hit your financial goals without stress."}
          </DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-bad/30 bg-bad/10 p-3 text-xs leading-relaxed text-bad"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span className="flex-1">{errorMessage}</span>
          </div>
        ) : null}

        <div className="mt-2 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleGoogleClick}
            disabled={isPending}
            className="press flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-medium text-foreground shadow-sm transition hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
          >
            {googlePending ? (
              <Loader2 className="size-4.5 animate-spin text-muted-foreground" />
            ) : (
              <GoogleIcon className="size-5 shrink-0" />
            )}
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={handleGuestClick}
            disabled={isPending}
            className="press flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {guestPending ? (
              <Loader2 className="size-4.5 animate-spin" />
            ) : (
              <User className="size-4.5 shrink-0" />
            )}
            <span>Continue as guest</span>
          </button>
        </div>

        <p className="mt-1 text-center text-xs text-muted-foreground">
          Guest data is saved only on this device/browser. Sign in with Google to keep it safely.
        </p>

        <div className="mt-3 flex items-center justify-center gap-4 border-t border-border pt-3">
          <Link
            to="/auth"
            onClick={() => {
              setErrorMessage(null);
              closeAuthModal();
            }}
            className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-foreground underline-offset-4 hover:underline"
          >
            <Mail className="size-3.5" />
            Use email &amp; password
          </Link>
          <span className="text-border" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              closeAuthModal();
            }}
            disabled={isPending}
            className="min-h-9 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Browse first
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
