import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const REDIRECT_STORAGE_KEY = "spendwise_auth_redirect";

export type SessionContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  isGuest: boolean;
  error: string | null;
  isAuthModalOpen: boolean;
  authModalReason: string | null;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signInAsGuest: () => Promise<{ session: Session | null; error: Error | null }>;
  signInWithGoogle: () => Promise<void>;
  upgradeWithGoogle: () => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  retryGuest: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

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
      const isTest = import.meta.env["VITE_E2E"] === "true";

      const { data, error } = await supabase.auth.signInAnonymously(
        isTest ? { options: { data: { is_test_user: true } } } : undefined,
      );
      return { session: data?.session ?? null, error: error ? new Error(error.message) : null };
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

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Popup state: on each fresh page load, if no session exists after checking getSession(),
  // the popup shows unless dismissed by the user in this page load.
  const [hasDismissedModal, setHasDismissedModal] = useState<boolean>(false);
  const [explicitModalOpen, setExplicitModalOpen] = useState<boolean>(false);
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);

  // Initialize session on client mount
  useEffect(() => {
    let active = true;

    // Clean up any stale legacy flag
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("spendwise_signed_out");
      } catch {
        // ignore storage errors
      }
    }

    const init = async () => {
      try {
        const { data, error: sessionErr } = await supabase.auth.getSession();
        if (!active) return;

        if (sessionErr) {
          setError(sessionErr.message);
          setSession(null);
        } else {
          setSession(data?.session ?? null);
          setError(null);

          // Handle post-Google OAuth redirect return if stored
          if (data?.session && typeof window !== "undefined") {
            try {
              const redirectPath = sessionStorage.getItem(REDIRECT_STORAGE_KEY);
              if (redirectPath) {
                sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
                const currentFull = window.location.pathname + window.location.search;
                if (redirectPath !== currentFull && !redirectPath.startsWith("/auth")) {
                  window.history.replaceState(null, "", redirectPath);
                }
              }
            } catch {
              // ignore storage errors
            }
          }
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to initialize session");
        setSession(null);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;

      if (next) {
        setSession(next);
        setError(null);
        setLoading(false);
        setExplicitModalOpen(false);
        setHasDismissedModal(false);
        setAuthModalReason(null);
      } else if (event === "SIGNED_OUT") {
        setSession(null);
        setLoading(false);
        setExplicitModalOpen(true);
        setHasDismissedModal(false);
      }
    });

    void init();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const openAuthModal = useCallback((reason?: string) => {
    setAuthModalReason(reason || null);
    setExplicitModalOpen(true);
    setHasDismissedModal(false);
  }, []);

  const closeAuthModal = useCallback(() => {
    setExplicitModalOpen(false);
    setHasDismissedModal(true);
    setAuthModalReason(null);
  }, []);

  const signInAsGuest = useCallback(async () => {
    setError(null);
    const res = await performAnonymousSignIn();
    if (res.error) {
      setError(res.error.message);
      return res;
    }
    if (res.session) {
      setSession(res.session);
      setError(null);
      setExplicitModalOpen(false);
      setHasDismissedModal(false);
      setAuthModalReason(null);
    }
    return res;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    if (typeof window !== "undefined") {
      try {
        const currentPath = window.location.pathname + window.location.search;
        sessionStorage.setItem(REDIRECT_STORAGE_KEY, currentPath);
      } catch {
        // ignore storage errors
      }
    }

    const redirectTo =
      import.meta.env["VITE_AUTH_REDIRECT_URL"] ||
      (typeof window !== "undefined" ? window.location.origin : "");

    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (oauthError) {
      setError(oauthError.message);
      throw oauthError;
    }
  }, []);

  const upgradeWithGoogle = useCallback(async (): Promise<{ error: Error | null }> => {
    setError(null);
    if (typeof window !== "undefined") {
      try {
        const currentPath = window.location.pathname + window.location.search;
        sessionStorage.setItem(REDIRECT_STORAGE_KEY, currentPath);
      } catch {
        // ignore storage errors
      }
    }

    const redirectTo =
      import.meta.env["VITE_AUTH_REDIRECT_URL"] ||
      (typeof window !== "undefined" ? window.location.origin : "");

    const { error: linkErr } = await supabase.auth.linkIdentity({
      provider: "google",
      options: { redirectTo },
    });

    if (linkErr) {
      setError(linkErr.message);
      return { error: linkErr ? new Error(linkErr.message) : null };
    }
    return { error: null };
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    } finally {
      setSession(null);
      setLoading(false);
      setExplicitModalOpen(true);
      setHasDismissedModal(false);
      setAuthModalReason("You have signed out. Continue with Google or as a guest anytime.");
    }
  }, []);

  const retryGuest = useCallback(async () => {
    await signInAsGuest();
  }, [signInAsGuest]);

  // Derive popup visibility cleanly:
  // 1. While loading is true, popup is never open (anti-flash for returning signed-in users)
  // 2. Once loading is false:
  //    - If session is present -> false
  //    - If explicitly opened via openAuthModal -> true
  //    - If session is null AND not dismissed -> true
  //    - Otherwise -> false
  const isAuthModalOpen = useMemo(() => {
    if (loading) return false;
    if (session) return false;
    if (explicitModalOpen) return true;
    if (!hasDismissedModal) return true;
    return false;
  }, [loading, session, explicitModalOpen, hasDismissedModal]);

  const isGuest = Boolean(session?.user?.is_anonymous);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      isGuest,
      error,
      isAuthModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signInAsGuest,
      signInWithGoogle,
      upgradeWithGoogle,
      signOut,
      retryGuest,
    }),
    [
      session,
      loading,
      isGuest,
      error,
      isAuthModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signInAsGuest,
      signInWithGoogle,
      upgradeWithGoogle,
      signOut,
      retryGuest,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return ctx;
}
