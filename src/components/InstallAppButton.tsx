import { CheckCircle2, Download, MoreVertical, Share, Smartphone } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { usePwaInstall } from "@/lib/pwa-install";

/**
 * Clean, non-intrusive Install SpendItWise control for Profile, desktop sidebar,
 * and mobile menu. Never shows unsolicited popups on first visit.
 */
export function InstallAppButton({ variant }: { variant: "card" | "sidebar" | "menu-item" }) {
  const { canPromptInstall, isStandalone, isIOS, promptInstall } = usePwaInstall();

  async function handleClick() {
    if (canPromptInstall) {
      const outcome = await promptInstall();
      if (outcome === "accepted") {
        toast.success("SpendItWise installed on your device!");
      } else if (outcome === "dismissed") {
        toast("Install canceled — you can install anytime from Profile.");
      }
      return;
    }
    await promptInstall();
  }

  if (variant === "card") {
    return (
      <section className="panel flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Smartphone className="size-4 text-primary" />
            <h2 className="label-meta text-muted-foreground">Mobile app (PWA)</h2>
          </div>
          <p className="mt-1.5 text-sm font-medium">
            {isStandalone ? "SpendItWise is installed" : "Install SpendItWise"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {isStandalone
              ? "Running in full-screen standalone mode on this device."
              : isIOS
                ? "Add SpendItWise to your iPhone or iPad Home Screen for full-screen access."
                : canPromptInstall
                  ? "Install for instant full-screen launch and offline draft support."
                  : "Install via your browser menu for full-screen launch and offline drafts."}
          </p>
        </div>
        {isStandalone ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-good/12 px-3 py-1.5 text-xs font-medium text-good">
            <CheckCircle2 className="size-3.5" />
            Installed
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void handleClick()}
            className="press inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Download className="size-3.5" />
            {canPromptInstall ? "Install app" : "How to install"}
          </button>
        )}
      </section>
    );
  }

  if (isStandalone) return null;

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        className="press mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-xs font-medium text-foreground hover:bg-accent"
      >
        <Download className="size-3.5 text-primary" />
        Install SpendItWise
      </button>
    );
  }

  return (
    <DropdownMenuItem
      onSelect={() => {
        void handleClick();
      }}
      className="flex w-full cursor-pointer items-center gap-2.5 py-2 font-medium text-primary focus:text-primary"
    >
      <Download className="size-4" />
      <span>Install SpendItWise</span>
    </DropdownMenuItem>
  );
}

/**
 * Mounted once at root so dropdown triggers can open instructions cleanly without unmounting.
 */
export function InstallGuideDialog() {
  const { guideOpen, closeInstallGuide, isIOS, isAndroid, canPromptInstall, promptInstall } =
    usePwaInstall();

  const preferIOS = isIOS && !isAndroid;

  return (
    <Dialog open={guideOpen} onOpenChange={(open) => !open && closeInstallGuide()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="size-5 text-primary" />
            Install SpendItWise
          </DialogTitle>
          <DialogDescription>
            Launch SpendItWise full-screen from your Home Screen with offline draft support. No app
            store required.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div
            className={`rounded-xl border p-3.5 ${
              !preferIOS ? "border-primary/40 bg-primary/5" : "border-border bg-muted/30"
            }`}
          >
            <p className="font-semibold text-foreground">Android (Google Chrome)</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              <li>
                Open SpendItWise over HTTPS (or{" "}
                <code className="rounded bg-muted px-1">http://localhost:4173</code> via USB port
                forwarding).
              </li>
              <li>
                Tap the browser menu <MoreVertical className="inline size-3.5 align-text-bottom" />{" "}
                at the top right.
              </li>
              <li>
                Tap <strong className="text-foreground">Install app</strong> or{" "}
                <strong className="text-foreground">Add to Home screen</strong>, then confirm.
              </li>
            </ol>
          </div>

          <div
            className={`rounded-xl border p-3.5 ${
              preferIOS ? "border-primary/40 bg-primary/5" : "border-border bg-muted/30"
            }`}
          >
            <p className="font-semibold text-foreground">iPhone &amp; iPad (Safari)</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
              <li>Open SpendItWise in Safari (iOS requires Safari for Home Screen installs).</li>
              <li>
                Tap <strong className="text-foreground">Share</strong>{" "}
                <Share className="inline size-3.5 align-text-bottom" /> in the toolbar.
              </li>
              <li>
                Scroll down and tap <strong className="text-foreground">Add to Home Screen</strong>,
                then tap <strong className="text-foreground">Add</strong>.
              </li>
            </ol>
          </div>
        </div>

        <DialogFooter className="flex-row justify-end gap-2">
          {canPromptInstall ? (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="press rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Install now
            </button>
          ) : null}
          <button
            type="button"
            onClick={closeInstallGuide}
            className="press rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
