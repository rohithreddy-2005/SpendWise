import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { normalizeUsername, USERNAME_RE } from "@/lib/social";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — SpendWise" },
      {
        name: "description",
        content:
          "Sign in or create a SpendWise account to log expenses, track budgets and compete with friends.",
      },
      { property: "og:title", content: "Sign in — SpendWise" },
      {
        property: "og:description",
        content: "Log expenses in two taps and keep your budgets honest.",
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
  const { session, loading } = useSession();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && session && !session.user.is_anonymous) {
      navigate({ to: "/", replace: true });
    }
  }, [loading, session, navigate]);

  async function continueAsGuest() {
    if (typeof window !== "undefined") {
      localStorage.removeItem("spendwise_signed_out");
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      navigate({ to: "/", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start guest session");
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

    setBusy(true);
    try {
      if (mode === "signup") {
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
        toast.success("Account created — welcome to SpendWise");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (error) throw error;
      }
      navigate({ to: "/", replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    try {
      const redirectTo =
        import.meta.env['VITE_AUTH_REDIRECT_URL'] ||
        (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
        },
      });

      if (error) throw error;
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "Google sign-in didn't complete";
      toast.error(message);
    }
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-12 lg:flex">
        <span className="font-display text-2xl font-semibold">SpendWise</span>
        <div className="max-w-sm">
          <h1 className="font-display text-[42px] font-semibold leading-[1.05]">
            Two taps to log.
            <br />
            One glance to know.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Category budgets that fill like jars, weekly reports that actually change behaviour, and
            a friends leaderboard that resets often enough to stay winnable.
          </p>
        </div>
        <p className="label-meta text-faint">Essential · Discretionary · Health-risk</p>
      </div>

      <div className="flex items-center justify-center px-6 py-14">
        <div className="w-full max-w-sm">
          <div className="lg:hidden">
            <span className="font-display text-2xl font-semibold">SpendWise</span>
          </div>

          {session?.user.is_anonymous ? (
            <div className="mt-4 rounded-2xl border border-primary/20 bg-primary/10 p-3.5 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Guest session active:</span> Create an account or sign in to save your expenses permanently.
            </div>
          ) : null}

          <h2 className="mt-6 font-display text-[28px] font-semibold lg:mt-0">
            {mode === "signin" ? "Welcome back" : "Create your account"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "signin"
              ? "Pick up where your budgets left off."
              : "Start with the ten default categories — customise later."}
          </p>

          <button
            onClick={google}
            disabled={busy}
            className="mt-7 flex w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-elevated px-4 py-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-60"
          >
            <GoogleMark />
            Continue with Google
          </button>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="label-meta text-faint">or</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={submit} className="space-y-3">
            {mode === "signup" ? (
              <Field
                label="Display name"
                value={displayName}
                onChange={setDisplayName}
                placeholder="Maya"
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
              className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition-[background-color,transform] hover:bg-primary/90 active:translate-y-px disabled:opacity-60"
            >
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "New here?" : "Already have an account?"}{" "}
            <button
              className="font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
            >
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>

          {!session ? (
            <div className="mt-6 border-t border-border pt-4">
              <button
                type="button"
                onClick={continueAsGuest}
                disabled={busy}
                className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-60"
              >
                Continue as guest
              </button>
            </div>
          ) : null}
        </div>
      </div>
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
      <span className="label-meta text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="mt-1.5 w-full rounded-xl border border-input bg-elevated px-3.5 py-3 text-sm outline-none transition-shadow placeholder:text-faint focus:ring-2 focus:ring-ring/40"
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
