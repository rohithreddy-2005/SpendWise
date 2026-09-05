import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, MessageCircle, RotateCcw, X } from "lucide-react";
import { useCoachChat, type ChatTurn } from "@/lib/ai-coach";
import { haptic } from "@/lib/motion";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "sw-coach-chat";

const STARTERS = [
  "Where did my money go?",
  "How can I save more?",
  "What should I cut first?",
  "Am I on track this month?",
];

function load(): ChatTurn[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as ChatTurn[]) : [];
    return Array.isArray(parsed) ? parsed.slice(-40) : [];
  } catch {
    return [];
  }
}

export function AiChatPanel() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const chat = useCoachChat();
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setTurns(load());
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-40)));
  }, [turns]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [open, turns, chat.isPending]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || chat.isPending) return;
    haptic(10);
    setInput("");
    const next: ChatTurn[] = [...turns, { role: "user", content: question }];
    setTurns(next);
    try {
      const res = await chat.mutateAsync(next);
      setTurns((prev) => [...prev, { role: "assistant", content: res.reply }]);
    } catch {
      /* error surfaced from chat.error */
    }
    inputRef.current?.focus();
  };

  return (
    <>
      <section className="panel rise-in mb-6 p-4">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-xl bg-primary/12 text-primary">
            <MessageCircle className="size-[17px]" strokeWidth={1.9} />
          </span>
          <div>
            <h2 className="font-display text-[15px] font-semibold leading-tight">
              Ask about your money
            </h2>
            <p className="label-meta text-faint">Answers built from what you actually spent</p>
          </div>
        </div>

        <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {STARTERS.map((s) => (
            <button
              key={s}
              onClick={() => {
                setOpen(true);
                void send(s);
              }}
              className="press shrink-0 rounded-full border border-border px-3.5 py-2 text-xs text-muted-foreground"
            >
              {s}
            </button>
          ))}
        </div>

        <button
          onClick={() => setOpen(true)}
          className="press mt-3 min-h-11 w-full rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground"
        >
          {turns.length ? "Continue the conversation" : "Start a conversation"}
        </button>
      </section>

      {open ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50">
          <button
            aria-label="Close chat"
            className="flex-1"
            onClick={() => setOpen(false)}
            tabIndex={-1}
          />
          <div className="sheet-in flex max-h-[86vh] flex-col rounded-t-3xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h3 className="font-display text-[15px] font-semibold">Your money coach</h3>
              <div className="flex items-center gap-1">
                {turns.length ? (
                  <button
                    aria-label="Clear conversation"
                    onClick={() => {
                      setTurns([]);
                      chat.reset();
                    }}
                    className="press grid size-11 place-items-center rounded-xl text-muted-foreground"
                  >
                    <RotateCcw className="size-4" />
                  </button>
                ) : null}
                <button
                  aria-label="Close chat"
                  onClick={() => setOpen(false)}
                  className="press grid size-11 place-items-center rounded-xl text-muted-foreground"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {turns.length === 0 && !chat.isPending ? (
                <div className="space-y-2 py-6 text-center">
                  <p className="font-display text-lg">What would you like to know?</p>
                  <p className="text-sm text-muted-foreground">
                    Ask anything about your spending this month.
                  </p>
                </div>
              ) : null}

              {turns.map((t, i) => (
                <div
                  key={i}
                  className={cn("flex", t.role === "user" ? "justify-end" : "justify-start")}
                >
                  <div
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap text-sm leading-relaxed",
                      t.role === "user"
                        ? "rounded-2xl bg-primary px-3.5 py-2.5 text-primary-foreground"
                        : "text-foreground",
                    )}
                  >
                    {t.content}
                  </div>
                </div>
              ))}

              {chat.isPending ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Reading your spending…
                </p>
              ) : null}

              {chat.isError ? (
                <p className="rounded-xl border border-bad/30 bg-bad/8 px-3 py-2 text-sm text-bad">
                  {(chat.error as Error).message}
                </p>
              ) : null}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-2 border-t border-border px-4 py-3"
            >
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder="Ask about your spending…"
                className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-input bg-elevated px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={chat.isPending || !input.trim()}
                className="press grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-40"
              >
                <ArrowUp className="size-5" />
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
