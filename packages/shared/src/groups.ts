// Group chats of agents. Plug-in module: a group is a normal chat (same id) plus its members.
import {
	index,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";

export { AS_MEMBER, MAX_MEMBERS } from "./groups-input";
export const MAX_GROUPS = 20;
// Per user message: helper calls the Admin may make in all, and to any one member.
export const CAP_ADMIN = 15;
export const CAP_AGENT = 10;

export const agentGroup = pgTable(
	"user_group",
	{
		// The group's own chat id: the group opens as that chat.
		id: text("id").primaryKey(),
		userId: text("user_id").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(t) => [index("user_group_user_idx").on(t.userId)],
);

export const groupMember = pgTable(
	"user_group_member",
	{
		groupId: text("group_id").notNull(),
		chatId: text("chat_id").notNull(),
		userId: text("user_id").notNull(),
	},
	(t) => [
		primaryKey({ columns: [t.groupId, t.chatId] }),
		index("user_group_member_chat_idx").on(t.chatId),
	],
);
