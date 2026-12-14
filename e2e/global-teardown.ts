import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

export default async function globalTeardown() {
  try {
    const trackingFile = "scratch/.playwright_created_users.json";
    if (!fs.existsSync(trackingFile)) return;

    let userIds: string[] = [];
    try {
      userIds = JSON.parse(fs.readFileSync(trackingFile, "utf-8"));
    } catch {
      return;
    }

    if (!Array.isArray(userIds) || userIds.length === 0) {
      if (fs.existsSync(trackingFile)) fs.unlinkSync(trackingFile);
      return;
    }

    if (userIds.length > 20) {
      console.warn(
        `[teardown] Refusing to delete batch larger than 20 ids (${userIds.length} requested).`,
      );
      return;
    }

    if (!fs.existsSync(".env")) {
      console.warn(
        `[teardown] .env not found; ${userIds.length} Playwright guest user(s) remain listed in ${trackingFile}.`,
      );
      return;
    }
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

    if (!url || !serviceKey) {
      console.warn(
        `[teardown] SUPABASE_SERVICE_ROLE_KEY not set in .env; ${userIds.length} Playwright synthetic guest user(s) remain tracked in ${trackingFile} for cleanup.`,
      );
      return;
    }

    const supabaseAdmin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    let deletedCount = 0;
    for (const id of userIds) {
      try {
        const { data: userData, error: getErr } = await supabaseAdmin.auth.admin.getUserById(id);
        if (getErr || !userData?.user) continue;

        // Refuse to delete any user that is not anonymous
        if (!userData.user.is_anonymous) {
          console.warn(`[teardown] Refusing to delete non-anonymous user: ${id}`);
          continue;
        }

        const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
        if (!error) deletedCount++;
      } catch {
        // ignore
      }
    }

    // Clean up tracking file
    if (fs.existsSync(trackingFile)) {
      fs.unlinkSync(trackingFile);
    }

    if (deletedCount > 0) {
      console.log(`[teardown] Cleaned up ${deletedCount} Playwright-created test user(s).`);
    }
  } catch {
    // Fail silently in teardown without interrupting test suite
  }
}
