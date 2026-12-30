import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { BrandMark } from "@/components/BrandMark";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { normalizeUsername, USERNAME_RE } from "@/lib/social";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — SpendItWise" },
      {
        name: "description",
        content:
          "Sign in or create a SpendItWise account to track accounts, budgets, cards, and goals.",
      },
      { property: "og:title", content: "Sign in — SpendItWise" },
      {
        property: "og:description",
        content: "Your financial life, simplified.",
      },
    ],
  }),
  component: AuthPage,
});

const schema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
  password: z.string().min(8, "At least 8 characters").max(72),
  displayName: z.string().trim().min(2, "At least 2 characters").max(40).optional(),
  username: z
    .string()
    .regex(USERNAME_RE, "Username: 3–20 letters, numbers or underscore")
    .optional(),
});

function AuthPage() {
  const navigate = useNavigate();
  const { session, loading, openAuthModal } = useSession();
  const isGuest = Boolean(session?.user?.is_anonymous);

  useEffect(() => {
    if (!loading) {
      if (!session) {
        openAuthModal();
      }
      navigate({ to: "/", replace: true });
    }
  }, [loading, session, openAuthModal, navigate]);

  const [mode, setMode] = useState<"signin" | "signup">(isGuest ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState<string | null>(null);

  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (isGuest && mode !== "signup" && !emailSent) {
      setMode("signup");
    }
  }, [isGuest, mode, emailSent]);

  async function continueAsGuest() {
    if (typeof window !== "undefined") {
      localStorage.removeItem("spendwise_signed_out");
    }
    setBusy(true);
    try {
      const isTest = import.meta.env["VITE_E2E"] === "true";

      const { error } = await supabase.auth.signInAnonymously(
        isTest ? { options: { data: { is_test_user: true } } } : undefined,
      );
      if (error) throw error;
      navigate({ to: "/", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start guest session");
    } finally {
      setBusy(false);
    }
  }

  function handleGoogleClick() {
    if (isGuest && mode === "signup") {
      void upgradeWithGoogle();
    } else if (isGuest && mode === "signin") {
      setPendingAction(() => () => performGoogleSignIn());
      setShowConfirmDialog(true);
    } else {
      void performGoogleSignIn();
    }
  }

  async function upgradeWithGoogle() {
    setBusy(true);
    try {
      const redirectTo =
        import.meta.env["VITE_AUTH_REDIRECT_URL"] ||
        (typeof window !== "undefined" ? window.location.origin : "");

      const { error } = await supabase.auth.linkIdentity({
        provider: "google",
        options: { redirectTo },
      });

      if (error) throw error;
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "Could not connect Google account";
      toast.error(message);
    }
  }

  async function performGoogleSignIn() {
    setBusy(true);
    try {
      const redirectTo =
        import.meta.env["VITE_AUTH_REDIRECT_URL"] ||
        (typeof window !== "undefined" ? window.location.origin : "");

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });

      if (error) throw error;
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "Google sign-in didn't complete";
      toast.error(message);
    }
  }

  async function performPasswordSignIn(emailInput: string, passwordInput: string) {
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: emailInput,
        password: passwordInput,
      });
      if (error) throw error;
      if (typeof window !== "undefined") {
        localStorage.removeItem("spendwise_signed_out");
      }
      navigate({ to: "/", replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid email or password";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse({
      email,
      password,
      displayName: mode === "signup" ? displayName : undefined,
      username: mode === "signup" && username ? username : undefined,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your details");
      return;
    }

    if (mode === "signin") {
      if (isGuest) {
        setPendingAction(
          () => () => performPasswordSignIn(parsed.data.email, parsed.data.password),
        );
        setShowConfirmDialog(true);
        return;
      }
      await performPasswordSignIn(parsed.data.email, parsed.data.password);
      return;
    }

    setBusy(true);
    try {
      if (isGuest) {
        const { data, error } = await supabase.auth.updateUser({
          email: parsed.data.email,
          password: parsed.data.password,
          data: {
            ...(parsed.data.displayName ? { display_name: parsed.data.displayName } : {}),
            ...(parsed.data.username ? { username: parsed.data.username } : {}),
          },
        });
        if (error) throw error;

        if (data.user?.is_anonymous === false) {
          if (parsed.data.username) {
            try {
              await supabase.rpc("set_username", { u: parsed.data.username });
            } catch {
              // Non-critical if username claiming fails or is deferred
            }
          }
          toast.success("Account created — all your guest expenses have been saved!");
          navigate({ to: "/", replace: true });
        } else {
          setEmailSent(parsed.data.email);
          toast.info("Check your email to confirm and complete your account setup!");
        }
      } else {
        const { error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              display_name: parsed.data.displayName,
              ...(parsed.data.username ? { username: parsed.data.username } : {}),
            },
          },
        });
        if (error) throw error;
        toast.success("Account created — welcome to SpendItWise");
        navigate({ to: "/", replace: true });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-sidebar lg:grid-cols-2">
      <div className="hidden flex-col justify-between p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <BrandMark size={40} />
          <span className="text-xl font-bold tracking-tight">SpendItWise</span>
        </div>
        <div className="max-w-sm">
          <h1 className="text-[40px] font-bold leading-[1.08] tracking-tight">
            Your financial life, simplified.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-sidebar-muted">
            Exact balances across cash, bank accounts, credit cards, loans, and investments — with
            private individual workspaces and zero ads.
          </p>
        </div>
        <p className="text-[13px] text-sidebar-muted">Private · Free · Built for clarity</p>
      </div>

      <div className="flex items-center justify-center bg-background px-6 py-14 lg:rounded-l-[28px]">
        <div className="w-full max-w-sm">
          <div className="flex items-center justify-between lg:hidden">
            <div className="flex items-center gap-2.5">
              <BrandMark size={34} />
              <span className="text-lg font-bold tracking-tight">SpendItWise</span>
            </div>
            {isGuest ? (
              <button
                type="button"
                onClick={() => navigate({ to: "/" })}
                className="text-[13px] font-medium text-foreground hover:underline"
              >
                Dashboard →
              </button>
            ) : null}
          </div>

          {isGuest && !emailSent ? (
            <div className="pastel-blue mt-4 rounded-2xl p-4 text-[13px]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">Guest session active</p>
                  <p className="pastel-sub mt-0.5">
                    Create an account to keep your logged records permanently across devices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: "/" })}
                  className="hidden shrink-0 text-[13px] font-medium underline lg:block"
                >
                  Dashboard →
                </button>
              </div>
            </div>
          ) : null}

          {emailSent ? (
            <div className="panel mt-6 space-y-4 p-6 text-center">
              <div className="pastel-mint mx-auto flex size-12 items-center justify-center rounded-full">
                <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-bold text-foreground">Check your email</h3>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  We sent a confirmation link to{" "}
                  <span className="font-medium text-foreground">{emailSent}</span>. Click the link
                  to finalize your account and save all your data.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => navigate({ to: "/" })}
                  className="min-h-11 w-full rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
                >
                  Return to Dashboard as Guest
                </button>
                <button
                  type="button"
                  onClick={() => setEmailSent(null)}
                  className="mt-3 text-[13px] text-muted-foreground hover:text-foreground hover:underline"
                >
                  Use a different email
                </button>
              </div>
            </div>
          ) : (
            <>
              <h2 className="mt-6 text-[26px] font-bold lg:mt-0">
                {isGuest && mode === "signup"
                  ? "Save your account"
                  : mode === "signin"
                    ? "Welcome back"
                    : "Create your account"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {isGuest && mode === "signup"
                  ? "Keep all your logged data and unlock sync across devices."
                  : mode === "signin"
                    ? "Pick up right where you left off."
                    : "Start simple and enable advanced modules anytime."}
              </p>

              <button
                type="button"
                onClick={handleGoogleClick}
                disabled={busy}
                className="press mt-7 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-border bg-surface px-4 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60"
              >
                <GoogleMark />
                {isGuest && mode === "signup" ? "Save account with Google" : "Continue with Google"}
              </button>

              <div className="my-6 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-[12px] text-faint">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={submit} className="space-y-3">
                {mode === "signup" ? (
                  <Field
                    label="Display name"
                    value={displayName}
                    onChange={setDisplayName}
                    placeholder="Your name"
                    autoComplete="name"
                  />
                ) : null}
                {mode === "signup" ? (
                  <Field
                    label="Username"
                    value={username}
                    onChange={(v) => setUsername(normalizeUsername(v))}
                    placeholder="money_ninja"
                    autoComplete="username"
                  />
                ) : null}
                <Field
                  label="Email"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
                <Field
                  label="Password"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  placeholder="At least 8 characters"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="press min-h-12 w-full rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {isGuest && mode === "signup"
                    ? "Create account & save data"
                    : mode === "signin"
                      ? "Sign in"
                      : "Create account"}
                </button>
              </form>

              <p className="mt-5 text-center text-sm text-muted-foreground">
                {mode === "signin"
                  ? "New here or have a guest session?"
                  : "Already have an account?"}{" "}
                <button
                  type="button"
                  className="font-medium text-foreground underline underline-offset-4"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                >
                  {mode === "signin"
                    ? isGuest
                      ? "Save guest account"
                      : "Create an account"
                    : "Sign in"}
                </button>
              </p>

              {!session ? (
                <div className="mt-6 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={continueAsGuest}
                    disabled={busy}
                    className="press flex min-h-12 w-full items-center justify-center rounded-full border border-dashed border-border bg-surface px-4 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
                  >
                    Continue as guest
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      <AlertDialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace guest data?</AlertDialogTitle>
            <AlertDialogDescription>
              Signing in to an existing account will end your guest session. Any expenses and
              budgets logged as a guest in this browser will not be transferred to that account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingAction(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const action = pendingAction;
                setPendingAction(null);
                setShowConfirmDialog(false);
                if (action) {
                  await action();
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Yes, sign in
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="mt-1.5 min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
      />
    </label>
  );
}

function GoogleMark() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.9-.1-1.5-.2-2.2H12v4.1h6.6c-.1 1.1-.9 2.8-2.5 3.9l3.8 2.9c2.3-2.1 3.6-5.2 3.6-8.7z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 6-1.1 8-2.9l-3.8-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.9-5l-3.9 3C3.2 21.3 7.3 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.1 14.4c-.3-.7-.4-1.5-.4-2.4s.2-1.6.4-2.4L1.2 6.6C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l3.9-3z"
      />
      <path
        fill="#EA4335"
        d="M12 4.7c2.3 0 3.8 1 4.7 1.8l3.4-3.3C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l3.9 3c1-2.9 3.7-4.9 6.9-4.9z"
      />
    </svg>
  );
}
