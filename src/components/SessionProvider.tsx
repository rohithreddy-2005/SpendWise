import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { toast } from "sonner";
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
import {
  REDIRECT_STORAGE_KEY,
  SessionContext,
  type AuthErrorWithCode,
  type SessionContextValue,
} from "@/hooks/sessionContext";
import { supabase } from "@/integrations/supabase/client";
import { clearOfflineDrafts } from "@/lib/offline-queue";

// Guard against duplicate anonymous sign-ins under React StrictMode or concurrent mounts
let anonSignInPromise: Promise<{
  session: Session | null;
  error: AuthErrorWithCode | null;
}> | null = null;

async function performAnonymousSignIn(): Promise<{
  session: Session | null;
  error: AuthErrorWithCode | null;
}> {
  if (anonSignInPromise) {
    return anonSignInPromise;
  }

  const pending = (async () => {
    try {
      const isTest = import.meta.env["VITE_E2E"] === "true";

      const { data, error } = await supabase.auth.signInAnonymously(
        isTest ? { options: { data: { is_test_user: true } } } : undefined,
      );
      return { session: data?.session ?? null, error: error ?? null };
    } catch (err) {
      return {
        session: null,
        error: err instanceof Error ? err : new Error(String(err)),
      };
    } finally {
      anonSignInPromise = null;
    }
  })();

  anonSignInPromise = pending;
  return pending;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [showAccountExistsModal, setShowAccountExistsModal] = useState<boolean>(false);
  const hadSessionRef = useRef<boolean>(false);
  const manualSignOutRef = useRef<boolean>(false);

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
          hadSessionRef.current = false;
        } else {
          const initialSession = data?.session ?? null;
          setSession(initialSession);
          hadSessionRef.current = Boolean(initialSession);
          setError(null);

          // Handle post-Google OAuth redirect return if stored
          if (initialSession && typeof window !== "undefined") {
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
        hadSessionRef.current = false;
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;

      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
        if (next) {
          setSession(next);
          hadSessionRef.current = true;
        }
        setLoading(false);
        setExplicitModalOpen(false);
        if (typeof window !== "undefined" && !window.location.pathname.startsWith("/auth")) {
          window.location.assign("/auth?reset=1");
        }
        return;
      }

      if (next) {
        setSession(next);
        hadSessionRef.current = true;
        setError(null);
        setLoading(false);
        setExplicitModalOpen(false);
        setHasDismissedModal(false);
        setAuthModalReason(null);
      } else if (event === "SIGNED_OUT") {
        const wasUnexpected = hadSessionRef.current && !manualSignOutRef.current;
        hadSessionRef.current = false;
        manualSignOutRef.current = false;
        setSession(null);
        setLoading(false);
        setIsPasswordRecovery(false);
        setExplicitModalOpen(true);
        setHasDismissedModal(false);
        if (wasUnexpected) {
          setAuthModalReason(
            "Your session expired. Sign in again to keep syncing — any offline drafts remain saved on this device.",
          );
        }
      }
    });

    void init();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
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

  const upgradeWithGoogle = useCallback(async (): Promise<{ error: AuthErrorWithCode | null }> => {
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
      const msg = linkErr.message.toLowerCase();
      const code =
        "code" in linkErr && typeof linkErr.code === "string" ? linkErr.code.toLowerCase() : "";
      if (
        code.includes("identity_already_exists") ||
        code.includes("user_already_exists") ||
        msg.includes("already linked") ||
        msg.includes("already exists")
      ) {
        setShowAccountExistsModal(true);
      } else if (msg.includes("provider is not enabled") || msg.includes("unsupported provider")) {
        toast.error("Google sign-in isn't set up yet.");
      } else if (msg.includes("failed to fetch") || msg.includes("network")) {
        toast.error("Can't reach the server. Check your internet or enable Secure DNS.");
      } else {
        toast.error(linkErr.message);
      }
      // Preserve AuthError.code (e.g. identity_already_exists) for callers
      return { error: linkErr };
    }
    return { error: null };
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    manualSignOutRef.current = true;
    const currentUser = session?.user;
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    } finally {
      // Clear anonymous guest drafts on sign-out because guest accounts cannot be re-entered.
      // Named users' drafts stay isolated under their own userId key (invisible to other accounts).
      if (currentUser?.is_anonymous) {
        clearOfflineDrafts(currentUser.id);
      }
      if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "CLEAR_SHELL_NAV" });
      }
      hadSessionRef.current = false;
      setSession(null);
      setIsPasswordRecovery(false);
      setLoading(false);
      setExplicitModalOpen(true);
      setHasDismissedModal(false);
      setAuthModalReason("You have signed out. Continue with Google or as a guest anytime.");
    }
  }, [session?.user]);

  const handleConfirmSwitchAccount = useCallback(async () => {
    setShowAccountExistsModal(false);
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    try {
      await signInWithGoogle();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start Google sign-in");
    }
  }, [qc, signOut, signInWithGoogle]);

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
    if (
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/auth") &&
      !explicitModalOpen
    ) {
      return false;
    }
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
      isPasswordRecovery,
      error,
      isAuthModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      clearPasswordRecovery,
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
      isPasswordRecovery,
      error,
      isAuthModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      clearPasswordRecovery,
      signInAsGuest,
      signInWithGoogle,
      upgradeWithGoogle,
      signOut,
      retryGuest,
    ],
  );

  return (
    <SessionContext.Provider value={value}>
      {children}
      <AlertDialog open={showAccountExistsModal} onOpenChange={setShowAccountExistsModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Account already exists</AlertDialogTitle>
            <AlertDialogDescription>
              This Google account already has a SpendItWise profile. Signing in will switch to that
              account, and your guest data on this device will NOT be merged. Do you want to switch
              accounts?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowAccountExistsModal(false)}>
              Keep guest data
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleConfirmSwitchAccount()}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Switch account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SessionContext.Provider>
  );
}
