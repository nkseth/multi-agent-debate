"use client";

import { createAuthClient } from "better-auth/react";

// No explicit baseURL: the client runs same-origin with the API routes
// (both served by this one Next.js app), so it defaults to the current
// origin — no NEXT_PUBLIC_* env var needed for local dev or later hosting.
export const authClient = createAuthClient();
