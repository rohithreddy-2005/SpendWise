import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Mail } from "lucide-react";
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

type AuthMode = "signin" | "signup" | "forgot" | "reset";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reset?: string | undefined } => {
    const raw = search["reset"];
    return {
      reset: raw === "1" || raw === 1 || raw === true || raw === "true" ? "1" : undefined,
    };
  },
  head: () => ({
    meta: [
      { title: "Sign in — SpendItWise" },
      {
        name: "description",
        content:
          "Sign in, create a SpendItWise account, verify your email, or reset your password.",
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

const signInSchema = z.object({
  email: z.string().trim().max(255).pipe(z.email("Enter a valid email")),
  password: z.string().min(1, "Enter your password").max(72),
});

const signUpSchema = z.object({
  email: z.string().trim().max(255).pipe(z.email("Enter a valid email")),
  password: z
    .string()
    .min(10, "Use at least 10 characters for stronger security")
    .max(72, "Password must be 72 characters or less"),
  displayName: z.string().trim().min(2, "At least 2 characters").max(40).optional(),
  username: z
    .string()
    .regex(USERNAME_RE, "Username: 3–20 letters, numbers or underscore")
    .optional(),
});

const forgotSchema = z.object({
  email: z.string().trim().max(255).pipe(z.email("Enter a valid email")),
});

const resetSchema = z
  .object({
    password: z
      .string()
      .min(10, "Use at least 10 characters for stronger security")
      .max(72, "Password must be 72 characters or less"),
    confirm: z.string().min(1, "Confirm your new password"),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Passwords do not match",
    path: ["confirm"],
  });

function getAuthRedirectBase(): string {
  const configured = import.meta.env["VITE_AUTH_REDIRECT_URL"];
  if (typeof configured === "string" && configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const {
    session,
    loading,
    isGuest,
    isPasswordRecovery,
    clearPasswordRecovery,
    upgradeWithGoogle,
    signInWithGoogle,
    signInAsGuest,
  } = useSession();

  const wantsReset = isPasswordRecovery || search.reset === "1";

  const [mode, setMode] = useState<AuthMode>(() =>
    wantsReset ? "reset" : isGuest ? "signup" : "signin",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState<{ address: string; kind: "verify" | "reset" } | null>(
    null,
  );
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (wantsReset) {
      setMode("reset");
      return;
    }
    if (!loading && session && !isGuest) {
      navigate({ to: "/", replace: true });
    }
  }, [loading, session, isGuest, wantsReset, navigate]);

  useEffect(() => {
    if (isGuest && !wantsReset && mode !== "signup" && mode !== "signin" && !emailSent) {
      setMode("signup");
    }
  }, [isGuest, wantsReset, mode, emailSent]);

  async function continueAsGuest() {
    setBusy(true);
    try {
      const { error } = await signInAsGuest();
      if (error) throw error;
      navigate({ to: "/", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start guest session");
    } finally {
      setBusy(false);
    }
  }

  async function performGoogleSignIn() {
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setBusy(false);
      toast.error(err instanceof Error ? err.message : "Google sign-in didn't complete");
    }
  }

  async function performGoogleUpgrade() {
    setBusy(true);
    try {
      // SessionProvider handles identity_already_exists modal & network errors uniformly
      await upgradeWithGoogle();
    } finally {
      setBusy(false);
    }
  }

  function handleGoogleClick() {
    if (isGuest && mode === "signup") {
      void performGoogleUpgrade();
    } else if (isGuest && mode === "signin") {
      setPendingAction(() => () => performGoogleSignIn());
      setShowConfirmDialog(true);
    } else {
      void performGoogleSignIn();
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
      navigate({ to: "/", replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid email or password";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (mode === "forgot") {
      const parsed = forgotSchema.safeParse({ email });
      if (!parsed.success) {
        toast.error(parsed.error.issues[0]?.message ?? "Enter a valid email");
        return;
      }
      setBusy(true);
      try {
        const redirectTo = `${getAuthRedirectBase()}/auth?reset=1`;
        const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
          redirectTo,
        });
        if (error) throw error;
        setEmailSent({ address: parsed.data.email, kind: "reset" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not send reset email");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === "reset") {
      const parsed = resetSchema.safeParse({ password, confirm: confirmPassword });
      if (!parsed.success) {
        toast.error(parsed.error.issues[0]?.message ?? "Check your new password");
        return;
      }
      setBusy(true);
      try {
        const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
        if (error) throw error;
        clearPasswordRecovery();
        toast.success("Password updated successfully");
        navigate({ to: "/", replace: true });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update password");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === "signin") {
      const parsed = signInSchema.safeParse({ email, password });
      if (!parsed.success) {
        toast.error(parsed.error.issues[0]?.message ?? "Check your email and password");
        return;
      }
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

    // mode === "signup"
    const parsed = signUpSchema.safeParse({
      email,
      password,
      displayName: displayName.trim() ? displayName : undefined,
      username: username.trim() ? username : undefined,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your details");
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
              // Optional username claim can also be completed in Profile
            }
          }
          toast.success("Account saved — your guest records are preserved.");
          navigate({ to: "/", replace: true });
        } else {
          setEmailSent({ address: parsed.data.email, kind: "verify" });
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: getAuthRedirectBase(),
            data: {
              ...(parsed.data.displayName ? { display_name: parsed.data.displayName } : {}),
              ...(parsed.data.username ? { username: parsed.data.username } : {}),
            },
          },
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Account created — welcome to SpendItWise");
          navigate({ to: "/", replace: true });
        } else {
          setEmailSent({ address: parsed.data.email, kind: "verify" });
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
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

      <div className="flex items-center justify-center bg-background px-6 py-12 lg:rounded-l-[28px]">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-between">
            <Link
              to="/"
              className="inline-flex min-h-10 items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Back to Overview
            </Link>
            <div className="flex items-center gap-2 lg:hidden">
              <BrandMark size={28} />
              <span className="text-[15px] font-bold tracking-tight">SpendItWise</span>
            </div>
          </div>

          {isGuest && !emailSent && mode !== "reset" ? (
            <div className="pastel-blue mb-5 rounded-2xl p-4 text-[13px]">
              <p className="font-semibold">Guest session active</p>
              <p className="pastel-sub mt-0.5">
                Create an account to keep your logged records permanently across devices.
              </p>
            </div>
          ) : null}

          {emailSent ? (
            <div className="panel space-y-4 p-6 text-center">
              <div className="pastel-mint mx-auto flex size-12 items-center justify-center rounded-full">
                {emailSent.kind === "reset" ? (
                  <CheckCircle2 className="size-6" />
                ) : (
                  <Mail className="size-6" />
                )}
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">Check your email</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                  {emailSent.kind === "reset" ? (
                    <>
                      If an account exists for{" "}
                      <span className="font-medium text-foreground">{emailSent.address}</span>, we
                      sent a password reset link. Open it to choose a new password.
                    </>
                  ) : (
                    <>
                      We sent a confirmation link to{" "}
                      <span className="font-medium text-foreground">{emailSent.address}</span>. Open
                      it to verify your email and finish setting up your account.
                    </>
                  )}
                </p>
              </div>
              <div className="pt-2">
                <Link
                  to="/"
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
                >
                  Return to Overview
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setEmailSent(null);
                    setMode("signin");
                  }}
                  className="mt-3 min-h-9 text-[13px] text-muted-foreground hover:text-foreground hover:underline"
                >
                  Back to sign in
                </button>
              </div>
            </div>
          ) : mode === "reset" ? (
            <>
              <h2 className="text-[26px] font-bold">Set a new password</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Choose a strong password with at least 10 characters.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
                <Field
                  label="New password"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  placeholder="At least 10 characters"
                  autoComplete="new-password"
                />
                <Field
                  label="Confirm new password"
                  type="password"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="press min-h-12 w-full rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {busy ? "Updating…" : "Update password"}
                </button>
              </form>
            </>
          ) : mode === "forgot" ? (
            <>
              <h2 className="text-[26px] font-bold">Reset password</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter your email address and we will send you a recovery link.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
                <Field
                  label="Email"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="press min-h-12 w-full rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {busy ? "Sending link…" : "Send reset link"}
                </button>
              </form>

              <p className="mt-5 text-center text-sm text-muted-foreground">
                Remembered it?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Back to sign in
                </button>
              </p>
            </>
          ) : (
            <>
              <h2 className="text-[26px] font-bold">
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
                className="press mt-6 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-border bg-surface px-4 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60"
              >
                <GoogleMark />
                {isGuest && mode === "signup" ? "Save account with Google" : "Continue with Google"}
              </button>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-[12px] text-faint">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-3">
                {mode === "signup" ? (
                  <>
                    <Field
                      label="Display name"
                      value={displayName}
                      onChange={setDisplayName}
                      placeholder="Your name"
                      autoComplete="name"
                    />
                    <Field
                      label="Username (optional)"
                      value={username}
                      onChange={(v) => setUsername(normalizeUsername(v))}
                      placeholder="money_ninja"
                      autoComplete="username"
                    />
                  </>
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
                  placeholder={mode === "signin" ? "Enter your password" : "At least 10 characters"}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                />
                {mode === "signup" ? (
                  <p className="text-[12px] leading-snug text-muted-foreground">
                    Tip: use a unique passphrase of 10+ characters that you don&rsquo;t reuse on
                    other sites.
                  </p>
                ) : (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setMode("forgot")}
                      className="min-h-8 text-[12px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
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
                {mode === "signin" ? "New here?" : "Already have an account?"}{" "}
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
                <div className="mt-5 border-t border-border pt-4">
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
