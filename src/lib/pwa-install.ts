import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type PwaState = {
  canPromptInstall: boolean;
  isStandalone: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  guideOpen: boolean;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;
let state: PwaState = {
  canPromptInstall: false,
  isStandalone: false,
  isIOS: false,
  isAndroid: false,
  guideOpen: false,
};
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true || nav.standalone === true
  );
}

function detectPlatforms(): { isIOS: boolean; isAndroid: boolean } {
  if (typeof navigator === "undefined") return { isIOS: false, isAndroid: false };
  const ua = navigator.userAgent || "";
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  return { isIOS, isAndroid };
}

function updateState(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  emit();
}

/**
 * Registers global PWA install listeners once per browser session so
 * `beforeinstallprompt` is never missed before the user opens Profile/menu.
 */
export function initPwaInstallCapture() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const { isIOS, isAndroid } = detectPlatforms();
  updateState({
    isStandalone: detectStandalone(),
    isIOS,
    isAndroid,
  });

  const media = window.matchMedia?.("(display-mode: standalone)");
  const onDisplayChange = () => updateState({ isStandalone: detectStandalone() });
  media?.addEventListener?.("change", onDisplayChange);

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    updateState({ canPromptInstall: true, isStandalone: detectStandalone() });
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    updateState({ canPromptInstall: false, isStandalone: true, guideOpen: false });
  });
}

export function openInstallGuide() {
  initPwaInstallCapture();
  updateState({ guideOpen: true });
}

export function closeInstallGuide() {
  updateState({ guideOpen: false });
}

export async function triggerNativeInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) {
    openInstallGuide();
    return "unavailable";
  }
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  updateState({ canPromptInstall: false });
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === "accepted") {
      updateState({ isStandalone: true, guideOpen: false });
    }
    return outcome;
  } catch {
    openInstallGuide();
    return "unavailable";
  }
}

export function usePwaInstall() {
  const [snap, setSnap] = useState<PwaState>(state);

  useEffect(() => {
    initPwaInstallCapture();
    const sub = () => setSnap(state);
    listeners.add(sub);
    sub();
    return () => {
      listeners.delete(sub);
    };
  }, []);

  return {
    ...snap,
    openInstallGuide,
    closeInstallGuide,
    promptInstall: triggerNativeInstall,
  };
}
