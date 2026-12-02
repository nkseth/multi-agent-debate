import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { authUser } from "../src/db/schema";
import { auth } from "../src/auth/config";

export const DEV_USER_EMAIL = "dev@local.test";

/**
 * Creates (or finds) a fixed local dev user via Better Auth's own signup
 * flow, so the CLIs can attribute sessions to a real, working account
 * without requiring a browser auth flow for every debug run.
 */
export async function getOrCreateDevUserId(): Promise<string> {
  const [existing] = await db.select().from(authUser).where(eq(authUser.email, DEV_USER_EMAIL));
  if (existing) return existing.id;

  const result = await auth.api.signUpEmail({
    body: { email: DEV_USER_EMAIL, password: "dev-local-password-123", name: "Dev User" },
  });
  return result.user.id;
}

async function main() {
  const id = await getOrCreateDevUserId();
  console.log(`Dev user ready: ${DEV_USER_EMAIL} (${id})`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}
