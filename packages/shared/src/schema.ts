// userId is the Neon Auth user id; no FK, Neon owns that schema.
import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import type { AvatarDefinition } from "open-bot-avatar";

export const chat = pgTable(
	"chat",
	{
		id: text("id").primaryKey(),
		userId: text("user_id").notNull(),
		title: text("title").notNull(),
		instructions: text("instructions"),
		// This chat's agent's own memory; only its sessions read or write it.
		memory: text("memory").notNull().default(""),
		eveSessionId: text("eve_session_id").unique(),
		admin: boolean("admin").default(false).notNull(),
		// Short ref like "g:ghost.ff7a1a.fluffy" (see avatar.ts); null = picked from the id.
		avatar: text("avatar"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(t) => [
		index("chat_userId_idx").on(t.userId),
		uniqueIndex("chat_one_admin_idx").on(t.userId).where(sql`${t.admin}`),
	],
);

export const agentEvent = pgTable(
	"agent_event",
	{
		sessionId: text("session_id").notNull(),
		line: integer("line").notNull(),
		index: integer("index").notNull(),
		userId: text("user_id"),
		type: text("type").notNull(),
		scope: jsonb("scope"),
		data: jsonb("data"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.sessionId, t.line, t.index] }),
		// Small: only approval/question rows, for the sidebar's "needs you" count.
		index("agent_event_interaction_idx")
			.on(t.sessionId, sql`(${t.data}->>'interactionId')`)
			.where(sql`${t.type} in ('interaction.opened', 'interaction.settled')`),
	],
);

export const agentMemory = pgTable("agent_memory", {
	userId: text("user_id").primaryKey(),
	content: text("content").notNull().default(""),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

export const userComputer = pgTable("user_computer", {
	userId: text("user_id").primaryKey(),
	sandboxId: text("sandbox_id").notNull(),
	// Only GET /api/me/computer hands this out, to the owner.
	streamPassword: text("stream_password").notNull(),
	// Never leaves the backend.
	streamKey: text("stream_key"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const appCache = pgTable("app_cache", {
	key: text("key").primaryKey(),
	data: jsonb("data").notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const rateLimit = pgTable("rate_limit", {
	key: text("key").primaryKey(),
	count: integer("count").notNull(),
	lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const userSkill = pgTable(
	"user_skill",
	{
		userId: text("user_id").notNull(),
		name: text("name").notNull(),
		description: text("description").notNull(),
		prefix: text("prefix").notNull(),
		files: jsonb("files")
			.$type<{ path: string; size: number; type: string }[]>()
			.notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.name] })],
);

export const userMcp = pgTable(
	"user_mcp",
	{
		userId: text("user_id").notNull(),
		name: text("name").notNull(),
		url: text("url").notNull(),
		// Free plan: one toolkit per URL is shared, so slugs can repeat.
		slug: text("slug").notNull(),
		auth: text("auth").$type<"none" | "key" | "oauth">().notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.name] }),
		index("user_mcp_slug_idx").on(t.slug),
	],
);

export const userProviderKey = pgTable(
	"user_provider_key",
	{
		userId: text("user_id").notNull(),
		provider: text("provider").notNull(),
		sealed: text("sealed").notNull(),
		hint: text("hint").notNull(),
		config: jsonb("config")
			.$type<Record<string, string | number | string[]>>()
			.notNull()
			.default({}),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

// Custom avatar shapes (generated or imported), stored once per user by content id.
export const userAvatar = pgTable(
	"user_avatar",
	{
		userId: text("user_id").notNull(),
		id: text("id").notNull(),
		definition: jsonb("definition").$type<AvatarDefinition>().notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [primaryKey({ columns: [t.userId, t.id] })],
);
