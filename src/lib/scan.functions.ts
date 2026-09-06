import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ScannedItem = {
  description: string;
  amount: number;
  currency: string;
  date: string;
  category_id: string | null;
  category: string;
  reason: string | null;
};

export type ScanResult = {
  items: ScannedItem[];
  currency: string;
  message: string | null;
};

function extractJson(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text) ?? text;
  const objStart = raw.indexOf("{");
  const arrStart = raw.indexOf("[");
  const useArray = arrStart !== -1 && (objStart === -1 || arrStart < objStart);
  const start = useArray ? arrStart : objStart;
  const end = useArray ? raw.lastIndexOf("]") : raw.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Couldn't read this image, try again or enter manually.");
  return JSON.parse(raw.slice(start, end + 1));
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export const scanExpenses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { image: string }) => {
    const image = typeof input?.image === "string" ? input.image : "";
    if (!image.startsWith("data:image/")) throw new Error("Please pick a photo or screenshot.");
    if (image.length > 8_000_000) throw new Error("That image is too large — try again.");
    return { image };
  })
  .handler(async ({ data, context }): Promise<ScanResult> => {
    const key = process.env["LOVABLE_API_KEY"];
    if (!key) throw new Error("Scanning is not configured for this app yet.");

    const [{ data: categories }, { data: profile }] = await Promise.all([
      context.supabase.from("categories").select("id,name,kind"),
      context.supabase.from("profiles").select("currency").eq("id", context.userId).maybeSingle(),
    ]);
    const list = (categories ?? []) as Array<{ id: string; name: string; kind: string }>;
    const currency = (profile?.currency as string) ?? "USD";

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": key,
        "X-Lovable-AIG-SDK": "fetch",
      },
      body: JSON.stringify({
        model: "google/gemini-3.7-flash",
        messages: [
          {
            role: "system",
            content:
              'You extract expenses from images: printed receipts, payment-app or online-order screenshots, and handwritten expense lists. Respond with ONLY valid JSON, no preamble and no markdown fences. Shape: {"items":[{"description":string,"amount":number,"currency":string,"date":"YYYY-MM-DD","category_id":string|"unclear","reason":string|null}],"message":string|null}. Rules: every distinct expense line is its own item — never merge them; a handwritten list like "Coffee 150, Uber 340" is two items. For a single-purchase receipt with many products, return one item for the receipt total unless the note clearly lists separate expenses. amount is a plain number, no symbols or separators. Use category_id from the supplied list only; if the match is uncertain or nothing fits, use "unclear" and give a short reason such as "handwriting illegible" or "no matching category". Never invent expenses: if the image is blurry, cropped or unreadable set items to [] and message to "Couldn\'t read this image, try again or enter manually."; if it contains no expense content at all set items to [] and message to "No expenses found in this image."',
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Today is ${today()}. Default currency: ${currency}. Categories: ${JSON.stringify(
                  list.map((c) => ({ id: c.id, name: c.name, type: c.kind })),
                )}. Extract every expense.`,
              },
              { type: "image_url", image_url: { url: data.image } },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429) throw new Error("The scanner is busy right now — try again in a minute.");
      if (res.status === 402) throw new Error("AI credits are exhausted. Add credits to keep scanning.");
      throw new Error(`Scanner unavailable [${res.status}]: ${body.slice(0, 200)}`);
    }

    const json = (await res.json()) as any;
    const parsed = extractJson(json?.choices?.[0]?.message?.content ?? "");
    const rawItems: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];

    const items: ScannedItem[] = rawItems
      .map((it): ScannedItem | null => {
        const amountRaw = Number(String(it?.amount ?? "").replace(/[^0-9.]/g, ""));
        const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : 0;
        const catId =
          typeof it?.category_id === "string" && list.some((c) => c.id === it.category_id)
            ? (it.category_id as string)
            : null;
        const date =
          typeof it?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.date) ? it.date : today();
        const description =
          typeof it?.description === "string" && it.description.trim()
            ? it.description.trim().slice(0, 80)
            : "Expense";
        if (amount <= 0) return null;
        return {
          description,
          amount,
          currency: typeof it?.currency === "string" && it.currency.length <= 5 ? it.currency : currency,
          date,
          category_id: catId,
          category: catId ? (list.find((c) => c.id === catId)?.name ?? "") : "unclear",
          reason: catId ? null : typeof it?.reason === "string" ? it.reason.slice(0, 100) : "No matching category",
        };
      })
      .filter((x): x is ScannedItem => x !== null)
      .slice(0, 25);

    const message =
      items.length === 0
        ? typeof parsed?.message === "string" && parsed.message
          ? parsed.message.slice(0, 140)
          : "Couldn't read this image, try again or enter manually."
        : null;

    return { items, currency, message };
  });
