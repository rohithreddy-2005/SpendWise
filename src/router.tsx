import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

// A stale page left over from a previous build can ask for a page chunk that
// no longer exists. Recover by reloading once instead of showing a blank page.
if (typeof window !== "undefined") {
  const KEY = "sw-chunk-reload";
  const isStaleChunk = (msg: string) =>
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      msg,
    );
  const recover = (msg: string) => {
    if (!isStaleChunk(msg)) return;
    if (sessionStorage.getItem(KEY)) return;
    sessionStorage.setItem(KEY, "1");
    window.location.reload();
  };
  window.addEventListener("error", (e) => recover(String(e.message ?? "")));
  window.addEventListener("unhandledrejection", (e) =>
    recover(String((e.reason as { message?: string })?.message ?? e.reason ?? "")),
  );
  window.addEventListener("load", () => sessionStorage.removeItem(KEY));
}

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
