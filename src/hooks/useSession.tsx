import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const SIGNED_OUT_KEY = "spendwise_signed_out";

// Guard against duplicate anonymous sign-ins under React StrictMode or concurrent mounts
let anonSignInPromise: Promise<{
  session: Session | null;
  error: Error | null;
}> | null = null;

async function performAnonymousSignIn(): Promise<{
  session: Session | null;
  error: Error | null;
}> {
  if (anonSignInPromise) {
    return anonSignInPromise;
  }

  anonSignInPromise = (async () => {
    try {
      const isTest =
        typeof window !== "undefined" &&
        (Boolean((window as any).__SPENDWISE_TEST__) ||
          window.localStorage.getItem("spendwise_is_test") === "true");

      const { data, error } = await supabase.auth.signInAnonymously(
        isTest ? { options: { data: { is_test_user: true } } } : undefined,
      );
      return { session: data.session ?? null, error: error ?? null };
    } catch (err) {
      return {
        session: null,
        error: err instanceof Error ? err : new Error(String(err)),
      };
    } finally {
      anonSignInPromise = null;
    }
  })();

  return anonSignInPromise;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initSession = async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        if (typeof window !== "undefined") {
          localStorage.removeItem(SIGNED_OUT_KEY);
        }
        setSession(data.session);
        setError(null);
        setLoading(false);
        return;
      }

      // Check if user explicitly signed out previously
      const explicitlySignedOut =
        typeof window !== "undefined" && localStorage.getItem(SIGNED_OUT_KEY) === "true";

      if (explicitlySignedOut) {
        setSession(null);
        setError(null);
        setLoading(false);
        return;
      }

      // Truly first visit with no session: automatically create anonymous guest session
      const res = await performAnonymousSignIn();
      if (res.error) {
        setError(res.error.message);
        setSession(null);
      } else {
        setSession(res.session);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initialize session");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;

      if (next) {
        if (typeof window !== "undefined") {
          localStorage.removeItem(SIGNED_OUT_KEY);
        }
        setSession(next);
        setError(null);
        setLoading(false);
      } else if (event === "SIGNED_OUT") {
        setSession(null);
        setLoading(false);
      }
    });

    void initSession();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const retryGuest = async () => {
    setLoading(true);
    setError(null);
    if (typeof window !== "undefined") {
      localStorage.removeItem(SIGNED_OUT_KEY);
    }
    const res = await performAnonymousSignIn();
    if (res.error) {
      setError(res.error.message);
      setSession(null);
    } else {
      setSession(res.session);
      setError(null);
    }
    setLoading(false);
  };

  const isGuest = Boolean(session?.user?.is_anonymous);

  return {
    session,
    user: session?.user ?? null,
    loading,
    error,
    isGuest,
    retryGuest,
  };
}
