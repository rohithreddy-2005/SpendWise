import { cn } from "@/lib/utils";

/**
 * Minimal stacked-chevron SpendItWise brand mark matching the approved
 * cream (#F4EED4) + obsidian (#141517) identity.
 */
export function BrandMark({ className, size = 40 }: { className?: string; size?: number }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[13px] bg-[#F4EED4] text-[#141517]",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 2L5 6.2v4l7-4.2 7 4.2v-4L12 2zm0 7L5 13.2v4L12 13l7 4.2v-4L12 9zm0 7l-5 3v3l5-3 5 3v-3l-5-3z" />
      </svg>
    </span>
  );
}
