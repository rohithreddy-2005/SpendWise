export type ParsableCategory = { id: string; name: string; icon: string };

/** Keyword hints mapped onto default category names. */
const HINTS: Record<string, string[]> = {
  Food: [
    "food",
    "lunch",
    "dinner",
    "breakfast",
    "restaurant",
    "swiggy",
    "zomato",
    "pizza",
    "cafe",
    "groceries",
    "grocery",
    "chai",
    "coffee",
    "tea",
  ],
  Transport: [
    "uber",
    "ola",
    "cab",
    "taxi",
    "bus",
    "train",
    "metro",
    "auto",
    "rickshaw",
    "fuel",
    "petrol",
    "gas",
  ],
  Rent: ["rent", "landlord", "lease"],
  Shopping: ["amazon", "shopping", "clothes", "shoes", "store", "mall"],
  Entertainment: ["movie", "cinema", "netflix", "spotify", "game", "concert"],
  Health: ["pharmacy", "medicine", "doctor", "clinic", "gym", "hospital"],
  Alcohol: ["beer", "wine", "bar", "pub", "whisky", "alcohol"],
  Tobacco: ["cigarette", "smoke", "tobacco", "vape"],
  Subscriptions: ["subscription", "plan", "renewal", "icloud", "prime"],
};

export type ParsedQuickAdd = {
  amount: number | null;
  categoryId: string | null;
  note: string | null;
};

/** Parses free text like "uber 340" or "12.50 coffee" into amount + category. */
export function parseQuickAdd(input: string, categories: ParsableCategory[]): ParsedQuickAdd {
  const text = input.trim();
  if (!text) return { amount: null, categoryId: null, note: null };

  const amountMatch = text.match(/(\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? Number(amountMatch[1]!.replace(",", ".")) : null;

  const words = text
    .toLowerCase()
    .replace(/[\d.,]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let categoryId: string | null = null;

  // Direct category-name match first.
  for (const c of categories) {
    const n = c.name.toLowerCase();
    if (words.some((w) => w === n || (w.length > 3 && n.includes(w)))) {
      categoryId = c.id;
      break;
    }
  }

  // Keyword hints second.
  if (!categoryId) {
    outer: for (const [catName, keys] of Object.entries(HINTS)) {
      if (!words.some((w) => keys.includes(w))) continue;
      const match = categories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
      if (match) {
        categoryId = match.id;
        break outer;
      }
    }
  }

  const note = words.length ? words.join(" ").slice(0, 140) : null;
  return { amount: amount && amount > 0 ? amount : null, categoryId, note };
}

/** Rounded suggestions derived from recent amounts in the same category, or sensible defaults. */
export function suggestAmounts(
  amounts: number[],
  fallback: number[] = [50, 100, 200, 500],
): number[] {
  const counts = new Map<number, number>();
  for (const a of amounts) {
    const r = Math.round(a * 100) / 100;
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .slice(0, 4)
    .map(([v]) => v);
  return top.length > 0 ? top : fallback;
}
