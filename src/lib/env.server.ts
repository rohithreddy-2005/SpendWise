import { z } from "zod";

const serverEnvSchema = z.object({
  SUPABASE_URL: z
    .string()
    .trim()
    .min(1, "Missing")
    .pipe(z.url("Must be a valid URL"))
    .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://"),
  SUPABASE_PUBLISHABLE_KEY: z.string().trim().min(1, "Missing"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1).optional(),
  AI_API_KEY: z.string().trim().min(1).optional(),
  AI_MODEL: z.string().trim().min(1).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type ServerEnvValidation =
  | { ok: true; env: ServerEnv }
  | { ok: false; missingOrInvalid: string[]; exposedSecretKeys: string[] };

const FORBIDDEN_VITE_SECRET_PATTERN = /^VITE_.*(?:SERVICE_ROLE|SECRET|AI_API_KEY|PRIVATE_KEY)/i;

function normalizeOptional(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function checkServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnvValidation {
  const exposedSecretKeys = Object.keys(source).filter(
    (key) => FORBIDDEN_VITE_SECRET_PATTERN.test(key) && Boolean(normalizeOptional(source[key])),
  );

  const candidate = {
    SUPABASE_URL: normalizeOptional(source["SUPABASE_URL"]) ?? "",
    SUPABASE_PUBLISHABLE_KEY: normalizeOptional(source["SUPABASE_PUBLISHABLE_KEY"]) ?? "",
    SUPABASE_SERVICE_ROLE_KEY: normalizeOptional(source["SUPABASE_SERVICE_ROLE_KEY"]),
    AI_API_KEY: normalizeOptional(source["AI_API_KEY"]),
    AI_MODEL: normalizeOptional(source["AI_MODEL"]),
  };

  const parsed = serverEnvSchema.safeParse(candidate);
  if (parsed.success && exposedSecretKeys.length === 0) {
    return { ok: true, env: parsed.data };
  }

  const missingOrInvalid = parsed.success
    ? []
    : Array.from(new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "UNKNOWN"))));

  return { ok: false, missingOrInvalid, exposedSecretKeys };
}

let cachedValidation: ServerEnvValidation | null = null;
let hasLoggedStartupFailure = false;

/**
 * Validates required server environment variables once per server lifecycle.
 * Logs only missing/invalid variable NAMES (never values) and never throws
 * at module import or build time.
 */
export function validateServerEnv(): ServerEnvValidation {
  if (cachedValidation) {
    return cachedValidation;
  }

  const result = checkServerEnv(process.env);
  cachedValidation = result;

  if (!result.ok && !hasLoggedStartupFailure) {
    hasLoggedStartupFailure = true;
    const details: string[] = [];
    if (result.missingOrInvalid.length > 0) {
      details.push(`missing/invalid: ${result.missingOrInvalid.join(", ")}`);
    }
    if (result.exposedSecretKeys.length > 0) {
      details.push(`secret must not use VITE_ prefix: ${result.exposedSecretKeys.join(", ")}`);
    }
    console.error(
      `[server-config] Server environment configuration error (${details.join("; ")}).`,
    );
  }

  return result;
}

/**
 * Returns validated server configuration or throws a safe Error naming only
 * invalid keys (never secret values).
 */
export function getServerEnv(): ServerEnv {
  const result = validateServerEnv();
  if (!result.ok) {
    const names = [...result.missingOrInvalid, ...result.exposedSecretKeys];
    throw new Error(
      `Server configuration error: check environment variable(s) [${names.join(", ")}].`,
    );
  }
  return result.env;
}

/** Clears cached validation state (intended for unit tests only). */
export function _resetServerEnvForTesting(): void {
  cachedValidation = null;
  hasLoggedStartupFailure = false;
}
