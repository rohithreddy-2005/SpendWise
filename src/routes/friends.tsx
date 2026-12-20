import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Ban, Check, Crown, HandHeart, Loader2, Search, Trophy, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { QueryErrorBanner } from "@/components/QueryState";
import { useSession } from "@/hooks/useSession";
import { useFriendActions, useFriends, useLeaderboard } from "@/lib/data";
import { useBlockActions, useBlocks, usePeopleSearch } from "@/lib/social";
import type { ShareLevel } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/friends")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Friends & leaderboard — SpendItWise" },
      {
        name: "description",
        content:
          "Compare savings points with friends, send cheers, accept requests and control exactly how much of your spending each friend can see.",
      },
      { property: "og:title", content: "Friends & leaderboard — SpendItWise" },
      {
        property: "og:description",
        content: "A friendly savings leaderboard with per-friend privacy controls.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Friends">
      <Friends />
    </AppShell>
  ),
});

function Friends() {
  const { session, isGuest, openAuthModal, upgradeWithGoogle } = useSession();

  if (!session) {
    return (
      <div className="space-y-6">
        <PageTitle
          title="Friends"
          subtitle="Compare savings, send cheers, and climb the leaderboard."
        />
        <div className="rise-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center shadow-sm">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Trophy className="size-7" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-foreground">
            Friends & Leaderboard require an account
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Sign in with Google to add friends, send cheers, share budgets, and join the savings
            leaderboard.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Create an account to unlock friends & leaderboards.")}
            className="press mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            Sign in to unlock
          </button>
        </div>
      </div>
    );
  }

  if (isGuest) {
    return (
      <div className="space-y-6">
        <PageTitle
          title="Friends"
          subtitle="Compare savings, send cheers, and climb the leaderboard."
        />
        <div className="rise-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center shadow-sm">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Trophy className="size-7" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-foreground">
            Friends & Leaderboard are locked for guests
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Save your account with Google to add friends, send cheers, share budgets, and join the
            savings leaderboard.
          </p>
          <button
            type="button"
            onClick={() => upgradeWithGoogle()}
            className="press mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            Save account with Google
          </button>
        </div>
      </div>
    );
  }

  return <FriendsContent />;
}

function FriendsContent() {
  const { user } = useSession();
  const {
    data: friends = [],
    isError: friendsError,
    refetch: refetchFriends,
  } = useFriends(user?.id);
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const { data: board = [], isError: boardError, refetch: refetchBoard } = useLeaderboard(period);
  const actions = useFriendActions(user?.id);
  const {
    data: blocked = [],
    isError: blockedError,
    refetch: refetchBlocked,
  } = useBlocks(user?.id);
  const blockActions = useBlockActions(user?.id);

  const [query, setQuery] = useState("");
  const { data: results = [], isFetching: searching } = usePeopleSearch(query);

  const pending = useMemo(
    () => friends.filter((f) => f.status === "pending" && f.incoming),
    [friends],
  );
  const sent = useMemo(
    () => friends.filter((f) => f.status === "pending" && !f.incoming),
    [friends],
  );
  const accepted = useMemo(() => friends.filter((f) => f.status === "accepted"), [friends]);
  const knownIds = new Set(friends.map((f) => f.otherId));

  return (
    <div className="space-y-8">
      <PageTitle
        title="Friends"
        subtitle="Savings points, side by side. You choose whether each friend sees full detail or just a summary."
      />

      {friendsError || boardError || blockedError ? (
        <QueryErrorBanner
          message="Couldn't load all social data. Check your connection and retry."
          onRetry={() => {
            if (friendsError) void refetchFriends();
            if (boardError) void refetchBoard();
            if (blockedError) void refetchBlocked();
          }}
        />
      ) : null}

      {/* Leaderboard */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-[17px] font-semibold">Leaderboard</h2>
          <div className="flex rounded-full border border-border bg-surface p-1">
            {(["weekly", "monthly"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={cn(
                  "rounded-full px-3.5 py-1 text-[11px] font-medium capitalize transition-colors",
                  period === p ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <ul className="divide-y divide-border/60 overflow-hidden panel">
          {board.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              Add a friend to start comparing points.
            </li>
          ) : (
            board.map((row, i) => (
              <li
                key={row.user_id}
                className={cn("flex items-center gap-3 px-4 py-3", row.is_self && "bg-primary/6")}
              >
                <span className="w-6 font-mono text-xs text-faint">{i + 1}</span>
                <Avatar name={row.display_name ?? "Saver"} url={row.avatar_url} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {row.display_name ?? "Saver"}
                  {row.is_self ? <span className="ml-1.5 text-faint">(you)</span> : null}
                </span>
                {i === 0 ? <Crown className="size-4 text-warn" /> : null}
                <span className="font-mono text-sm tabular-nums">{row.points ?? 0}</span>
                {!row.is_self ? (
                  <button
                    aria-label="Send a cheer"
                    onClick={() => {
                      actions.cheer.mutate(
                        { to: row.user_id, kind: "cheer" },
                        {
                          onSuccess: () => toast.success("Cheer sent"),
                          onError: (err) =>
                            toast.error(
                              err instanceof Error ? err.message : "Could not send cheer",
                            ),
                        },
                      );
                    }}
                    className="rounded-lg p-1.5 text-faint transition-colors hover:text-primary"
                  >
                    <HandHeart className="size-4" />
                  </button>
                ) : (
                  <Trophy className="size-4 text-faint" />
                )}
              </li>
            ))
          )}
        </ul>
      </section>

      {/* Find people */}
      <section>
        <h2 className="mb-3 font-display text-[17px] font-semibold">Find people</h2>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search @username or name"
            autoCapitalize="none"
            autoCorrect="off"
            className="w-full rounded-xl border border-input bg-surface py-3 pl-10 pr-3.5 text-base outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40 sm:text-sm"
          />
        </div>
        {query.trim().length >= 2 ? (
          <ul className="mt-2 divide-y divide-border/60 overflow-hidden panel">
            {searching && results.length === 0 ? (
              <li className="flex items-center justify-center gap-2 px-4 py-4 text-center text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" />
                <span>Searching…</span>
              </li>
            ) : results.length === 0 ? (
              <li className="px-4 py-4 text-center text-sm text-muted-foreground">
                Nobody matches that.
              </li>
            ) : (
              results.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={p.display_name} url={p.avatar_url} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.display_name}</span>
                    <span className="block truncate font-mono text-[11px] text-faint">
                      @{p.username}
                      {p.privacy !== "public" ? " · private" : ""}
                    </span>
                  </span>
                  {knownIds.has(p.id) || p.friend_status !== "none" ? (
                    <span className="font-mono text-[11px] text-faint">
                      {p.friend_status === "friends" ? "friends" : "pending"}
                    </span>
                  ) : (
                    <button
                      onClick={() =>
                        actions.send.mutate(p.id, {
                          onSuccess: () => toast.success(`Request sent to @${p.username}`),
                          onError: () => toast.error("Could not send that request"),
                        })
                      }
                      className="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground"
                    >
                      <UserPlus className="size-3.5" />
                      Add
                    </button>
                  )}
                  <button
                    aria-label={`Block ${p.display_name}`}
                    onClick={() =>
                      blockActions.block.mutate(p.id, {
                        onSuccess: () => toast(`@${p.username} blocked`),
                        onError: (err) =>
                          toast.error(err instanceof Error ? err.message : "Could not block user"),
                      })
                    }
                    className="grid size-11 shrink-0 place-items-center rounded-xl text-faint hover:text-bad"
                  >
                    <Ban className="size-4" />
                  </button>
                </li>
              ))
            )}
          </ul>
        ) : null}
      </section>

      {/* Blocked */}
      {blocked.length > 0 ? (
        <section>
          <h2 className="mb-3 font-display text-[17px] font-semibold">Blocked</h2>
          <ul className="divide-y divide-border/60 overflow-hidden panel">
            {blocked.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                  Blocked account
                </span>
                <button
                  onClick={() =>
                    blockActions.unblock.mutate(b.blocked_id, {
                      onSuccess: () => toast("Unblocked"),
                      onError: (err) =>
                        toast.error(err instanceof Error ? err.message : "Could not unblock user"),
                    })
                  }
                  className="min-h-11 font-mono text-[10px] uppercase tracking-[0.14em] text-faint hover:text-primary"
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Requests */}
      {pending.length > 0 ? (
        <section>
          <h2 className="mb-3 font-display text-[17px] font-semibold">Requests for you</h2>
          <ul className="divide-y divide-border/60 overflow-hidden panel">
            {pending.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={f.profile?.display_name ?? "Saver"} url={f.profile?.avatar_url} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {f.profile?.display_name ?? "Saver"}
                </span>
                <button
                  aria-label="Accept"
                  onClick={() =>
                    actions.respond.mutate(
                      { id: f.id, accept: true },
                      {
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "Could not accept request",
                          ),
                      },
                    )
                  }
                  className="grid size-9 place-items-center rounded-xl bg-good/14 text-good"
                >
                  <Check className="size-4" />
                </button>
                <button
                  aria-label="Decline"
                  onClick={() =>
                    actions.respond.mutate(
                      { id: f.id, accept: false },
                      {
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "Could not decline request",
                          ),
                      },
                    )
                  }
                  className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground"
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Your circle */}
      <section>
        <h2 className="mb-3 font-display text-[17px] font-semibold">Your circle</h2>
        {accepted.length === 0 && sent.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface px-5 py-8 text-center">
            <p className="font-display text-base font-semibold">No friends yet</p>
            <p className="mx-auto mt-1.5 max-w-xs text-sm text-muted-foreground">
              Search above to send your first request. Friends only ever see what you allow.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {accepted.map((f) => (
              <li key={f.id} className="panel p-4">
                <div className="flex items-center gap-3">
                  <Avatar name={f.profile?.display_name ?? "Saver"} url={f.profile?.avatar_url} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {f.profile?.display_name ?? "Saver"}
                  </span>
                  <button
                    onClick={() =>
                      actions.remove.mutate(f.id, {
                        onSuccess: () => toast("Friend removed"),
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "Could not remove friend",
                          ),
                      })
                    }
                    className="min-h-11 px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-faint hover:text-bad"
                  >
                    Remove
                  </button>
                  <button
                    aria-label="Block"
                    onClick={() =>
                      blockActions.block.mutate(f.otherId, {
                        onSuccess: () => toast("Blocked"),
                        onError: (err) =>
                          toast.error(err instanceof Error ? err.message : "Could not block user"),
                      })
                    }
                    className="grid size-11 shrink-0 place-items-center rounded-xl text-faint hover:text-bad"
                  >
                    <Ban className="size-4" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="label-meta text-faint">They see</span>
                  {(["summary", "full"] as ShareLevel[]).map((level) => (
                    <button
                      key={level}
                      onClick={() =>
                        actions.setPrivacy.mutate(
                          { id: f.id, incoming: f.incoming, level },
                          {
                            onError: (err) =>
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Could not update sharing setting",
                              ),
                          },
                        )
                      }
                      className={cn(
                        "rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                        f.myShare === level
                          ? "border-primary bg-primary/12 text-primary"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      {level === "summary" ? "Points only" : "Full detail"}
                    </button>
                  ))}
                </div>
              </li>
            ))}
            {sent.map((f) => (
              <li
                key={f.id}
                className="flex items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-4 py-3"
              >
                <Avatar name={f.profile?.display_name ?? "Saver"} url={f.profile?.avatar_url} />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {f.profile?.display_name ?? "Saver"}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                  Pending
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Avatar({ name, url }: { name: string; url?: string | null | undefined }) {
  if (url) {
    return <img src={url} alt="" className="size-9 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted font-display text-sm font-semibold text-muted-foreground">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
