import { pgTable, uuid, text, integer, jsonb, timestamp, unique, boolean } from "drizzle-orm/pg-core";

// Better Auth's own tables — deliberately prefixed "auth*" and named
// differently from this project's own `sessions` table. A debate session
// and an auth session are unrelated concepts; sharing the word "session"
// across two different tables is exactly the kind of thing that causes a
// costly mix-up later, so the naming collision is avoided outright rather
// than just documented.
export const authUser = pgTable("authUser", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const authSession = pgTable("authSession", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id),
});

export const authAccount = pgTable("authAccount", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const authVerification = pgTable("authVerification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id),
  pitch: text("pitch").notNull(),
  personaIds: jsonb("persona_ids").$type<string[]>().notNull(),
  maxTurns: integer("max_turns").notNull(),
  status: text("status", { enum: ["running", "paused_for_user", "complete"] })
    .notNull()
    .default("running"),
  pendingQuestion: text("pending_question"),
  // Set by a user "calling on" a panelist mid-debate (unlike pendingQuestion,
  // this doesn't pause the session — the running turn loop picks it up
  // between turns, see consumeDirective).
  directiveText: text("directive_text"),
  directivePersonaId: text("directive_persona_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const events = pgTable(
  "events",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id),
    seqNo: integer("seq_no").notNull(),
    personaId: text("persona_id"),
    type: text("type", { enum: ["agent_turn", "user_answer", "user_message"] }).notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [unique("events_session_seq_unique").on(table.sessionId, table.seqNo)],
);

export const episodes = pgTable(
  "episodes",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id),
    startSeqNo: integer("start_seq_no").notNull(),
    endSeqNo: integer("end_seq_no").notNull(),
    summary: jsonb("summary").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [unique("episodes_session_end_unique").on(table.sessionId, table.endSeqNo)],
);

export const reports = pgTable("reports", {
  id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
  sessionId: uuid("session_id")
    .notNull()
    .unique()
    .references(() => sessions.id),
  perRoleVerdicts: jsonb("per_role_verdicts").notNull(),
  scorecard: jsonb("scorecard").notNull(),
  nextSteps: jsonb("next_steps").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
