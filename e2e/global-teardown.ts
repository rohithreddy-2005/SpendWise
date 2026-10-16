import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

export default async function globalTeardown() {
  try {
    if (!fs.existsSync(".env")) return;
    const envContent = fs.readFileSync(".env", "utf-8");
    const env: Record<string, string> = {};
    for (const line of envContent.split("\n")) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)/);
      if (match) {
        env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
      }
    }

    const url = env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"];
    const serviceKey = env["SUPABASE_SERVICE_ROLE_KEY"];

    if (!url || !serviceKey) return;

    const supabaseAdmin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 100 });
    if (error || !data?.users) return;

    const testUsers = data.users.filter(
      (u) => u.is_anonymous && (u.user_metadata as any)?.is_test_user === true,
    );

    for (const u of testUsers) {
      await supabaseAdmin.auth.admin.deleteUser(u.id);
    }
    if (testUsers.length > 0) {
      console.log(`[teardown] Cleaned up ${testUsers.length} tagged test user(s).`);
    }
  } catch {
    // Fail silently in teardown without interrupting test suite
  }
}
