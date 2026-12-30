import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { SessionProvider } from "@/components/SessionProvider";
import { AuthPopup } from "@/components/AuthPopup";
import { InstallGuideDialog } from "@/components/InstallAppButton";
import { OfflineSyncBanner } from "@/components/OfflineSyncBanner";
import { initPwaInstallCapture } from "@/lib/pwa-install";

import appCss from "../styles.css?url";
import { THEME_BOOTSTRAP } from "../lib/theme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-semibold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const isOffline =
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    (error instanceof Error &&
      /failed to fetch dynamically imported module|loading chunk|error loading dynamically imported module|networkerror/i.test(
        error.message,
      ));

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="panel max-w-md p-7 text-center">
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          {isOffline ? "You're offline" : "This page didn't load"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {isOffline
            ? "This screen hasn't been cached on this device yet. Reconnect to view live data, or go to Overview or Add to queue an offline transaction draft."
            : "Something went wrong on our end. You can try refreshing or head back home."}
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="press inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <a
            href="/"
            className="press inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-surface px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            Go to Overview
          </a>
          {isOffline ? (
            <a
              href="/add"
              className="press inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-surface px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Log offline draft
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "SpendItWise — Your financial life, simplified." },
      {
        name: "description",
        content:
          "Track accounts, income, expenses, transfers, budgets, and goals in one simple, privacy-first workspace.",
      },
      { name: "author", content: "SpendItWise" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        name: "theme-color",
        content: "#FFFFFF",
        media: "(prefers-color-scheme: light)",
      },
      {
        name: "theme-color",
        content: "#16181C",
        media: "(prefers-color-scheme: dark)",
      },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "SpendItWise" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      {
        rel: "preload",
        href: "/fonts/inter-latin-wght.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/spenditwise-icon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    initPwaInstallCapture();
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (!import.meta.env.PROD) return;

    let refreshing = false;
    let userRequestedReload = false;
    const onControllerChange = () => {
      // Never auto-reload on first-visit clients.claim() or background claims;
      // only reload after the user accepts the "Update available" prompt.
      if (!userRequestedReload || refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const promptUpdate = (reg: ServiceWorkerRegistration) => {
      if (!reg.waiting || !navigator.serviceWorker.controller) return;
      toast("Update available", {
        description: "A newer version of SpendItWise is ready.",
        duration: Infinity,
        action: {
          label: "Reload",
          onClick: () => {
            userRequestedReload = true;
            reg.waiting?.postMessage({ type: "SKIP_WAITING" });
          },
        },
      });
    };

    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        if (reg.waiting) promptUpdate(reg);
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed") {
              promptUpdate(reg);
            }
          });
        });
      })
      .catch(() => {
        // ignore SW registration failures on unsupported browsers
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        <OfflineSyncBanner />
        <InstallGuideDialog />
        <AuthPopup />
        <Toaster position="bottom-center" offset={92} mobileOffset={84} richColors closeButton />
      </SessionProvider>
    </QueryClientProvider>
  );
}
