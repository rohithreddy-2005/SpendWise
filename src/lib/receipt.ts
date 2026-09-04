import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { scanReceipt } from "./receipt.functions";
import type { ReceiptScan } from "./receipt.functions";

export type { ReceiptScan };

/** Downscale + compress a picked photo so it uploads fast and stays under limits. */
export async function compressImage(file: File, max = 1400, quality = 0.72): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not read that photo.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", quality);
}

export function useReceiptScan() {
  const fn = useServerFn(scanReceipt);
  return useMutation({
    mutationFn: (image: string) => fn({ data: { image } }),
  });
}
