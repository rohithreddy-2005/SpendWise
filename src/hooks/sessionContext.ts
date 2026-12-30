import { createContext } from "react";
import type { Session, User } from "@supabase/supabase-js";

export const REDIRECT_STORAGE_KEY = "spendwise_auth_redirect";

export type AuthErrorWithCode = Error & { code?: string | undefined };

export type SessionContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  isGuest: boolean;
  isPasswordRecovery: boolean;
  error: string | null;
  isAuthModalOpen: boolean;
  authModalReason: string | null;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  clearPasswordRecovery: () => void;
  signInAsGuest: () => Promise<{ session: Session | null; error: AuthErrorWithCode | null }>;
  signInWithGoogle: () => Promise<void>;
  upgradeWithGoogle: () => Promise<{ error: AuthErrorWithCode | null }>;
  signOut: () => Promise<void>;
  retryGuest: () => Promise<void>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);
