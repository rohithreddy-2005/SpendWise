import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Check, Crown, HandHeart, Search, Trophy, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { searchPeople, useFriendActions, useFriends, useLeaderboard } from "@/lib/data";
import type { ShareLevel } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/friends")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Friends & leaderboard — SpendWise" },
      {
        name: "description",
        content:
          "Compare savings points with friends, send cheers, accept requests and control exactly how much of your spending each friend can see.",
      },
      { property: "og:title", content: "Friends & leaderboard — SpendWise" },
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

type Person = { id: string; display_name: string; avatar_url: string | null };

function Friends() {
  const { user } = useSession();
  const { data: friends = [] } = useFriends(user?.id);
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const { data: board = [] } = useLeaderboard(period);
  const actions = useFriendActions(user?.id);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        setResults((await searchPeople(q)) as Person[]);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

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

        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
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
                        { onSuccess: () => toast.success("Cheer sent") },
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
            placeholder="Search by display name"
            className="w-full rounded-xl border border-input bg-surface py-2.5 pl-10 pr-3.5 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
          />
        </div>
        {query.trim().length >= 2 ? (
          <ul className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
            {searching && results.length === 0 ? (
              <li className="px-4 py-4 text-center text-sm text-muted-foreground">Searching…</li>
            ) : results.length === 0 ? (
              <li className="px-4 py-4 text-center text-sm text-muted-foreground">
                Nobody matches that name.
              </li>
            ) : (
              results.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={p.display_name} url={p.avatar_url} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {p.display_name}
                  </span>
                  {knownIds.has(p.id) ? (
                    <span className="font-mono text-[11px] text-faint">connected</span>
                  ) : (
                    <button
                      onClick={() =>
                        actions.send.mutate(p.id, {
                          onSuccess: () => toast.success(`Request sent to ${p.display_name}`),
                          onError: () => toast.error("Could not send that request"),
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                    >
                      <UserPlus className="size-3.5" />
                      Add
                    </button>
                  )}
                </li>
              ))
            )}
          </ul>
        ) : null}
      </section>

      {/* Requests */}
      {pending.length > 0 ? (
        <section>
          <h2 className="mb-3 font-display text-[17px] font-semibold">Requests for you</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
            {pending.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={f.profile?.display_name ?? "Saver"} url={f.profile?.avatar_url} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {f.profile?.display_name ?? "Saver"}
                </span>
                <button
                  aria-label="Accept"
                  onClick={() => actions.respond.mutate({ id: f.id, accept: true })}
                  className="grid size-9 place-items-center rounded-xl bg-good/14 text-good"
                >
                  <Check className="size-4" />
                </button>
                <button
                  aria-label="Decline"
                  onClick={() => actions.respond.mutate({ id: f.id, accept: false })}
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
              <li key={f.id} className="rounded-2xl border border-border bg-surface p-4">
                <div className="flex items-center gap-3">
                  <Avatar name={f.profile?.display_name ?? "Saver"} url={f.profile?.avatar_url} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {f.profile?.display_name ?? "Saver"}
                  </span>
                  <button
                    onClick={() =>
                      actions.remove.mutate(f.id, { onSuccess: () => toast("Friend removed") })
                    }
                    className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint hover:text-bad"
                  >
                    Remove
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="label-meta text-faint">They see</span>
                  {(["summary", "full"] as ShareLevel[]).map((level) => (
                    <button
                      key={level}
                      onClick={() =>
                        actions.setPrivacy.mutate({ id: f.id, incoming: f.incoming, level })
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
