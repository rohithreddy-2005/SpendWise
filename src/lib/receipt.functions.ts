import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callAI } from "@/lib/ai.server";

export type ReceiptScan = {
  merchant: string | null;
  amount: number | null;
  spent_on: string | null;
  category_id: string | null;
  category: string | null;
  note: string | null;
  confidence: "high" | "medium" | "low";
};

function extractJson<T = Record<string, unknown>>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text) ?? text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("The scanner could not read that photo.");
  return JSON.parse(raw.slice(start, end + 1)) as T;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export const scanReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { image: string }) => {
    const image = typeof input?.image === "string" ? input.image : "";
    if (!image.startsWith("data:image/")) throw new Error("Please pick a photo of a receipt.");
    if (image.length > 8_000_000) throw new Error("That photo is too large — try again.");
    return { image };
  })
  .handler(async ({ data, context }): Promise<ReceiptScan> => {
    const { data: categories } = await context.supabase
      .from("categories")
      .select("id,name,kind")
      .or(`user_id.is.null,user_id.eq.${context.userId}`);
    const list = (categories ?? []) as Array<{ id: string; name: string; kind: string }>;

    const aiRes = await callAI({
      messages: [
        {
          role: "system",
          content:
            "You read photos of receipts and return strict JSON only. Keys: merchant (store name, string or null), amount (the final grand total actually paid, number or null), spent_on (YYYY-MM-DD from the receipt, or null if unreadable), category_id (must be one id from the provided list, or null), note (short line like '3 items, card' or null), confidence ('high' | 'medium' | 'low'). Never invent a total: if the total is unreadable, use null. Amount must be a plain number without currency symbols or thousands separators.",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Today is ${today()}. Available categories: ${JSON.stringify(
                list.map((c) => ({ id: c.id, name: c.name, type: c.kind })),
              )}. Extract the receipt details as JSON.`,
            },
            { type: "image_url", image_url: { url: data.image } },
          ],
        },
      ],
      json: true,
    });

    if (!aiRes.configured) {
      return {
        merchant: null,
        amount: null,
        spent_on: today(),
        category_id: null,
        category: null,
        note: "AI receipt scanning is coming soon! Please enter the details manually.",
        confidence: "low",
      };
    }

    const parsed = extractJson<{
      merchant?: string | null;
      amount?: number | string | null;
      spent_on?: string | null;
      category_id?: string | null;
      note?: string | null;
      confidence?: "high" | "medium" | "low";
    }>(aiRes.text);

    const amountRaw = Number(String(parsed.amount ?? "").replace(/[^0-9.]/g, ""));
    const amount =
      Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw * 100) / 100 : null;
    const catId =
      typeof parsed.category_id === "string" && list.some((c) => c.id === parsed.category_id)
        ? parsed.category_id
        : null;
    const dateOk =
      typeof parsed.spent_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.spent_on)
        ? parsed.spent_on
        : null;

    return {
      merchant: typeof parsed.merchant === "string" ? parsed.merchant.slice(0, 60) : null,
      amount,
      spent_on: dateOk,
      category_id: catId,
      category: catId ? (list.find((c) => c.id === catId)?.name ?? null) : null,
      note: typeof parsed.note === "string" ? parsed.note.slice(0, 120) : null,
      confidence:
        parsed.confidence === "high" || parsed.confidence === "low" ? parsed.confidence : "medium",
    };
  });
