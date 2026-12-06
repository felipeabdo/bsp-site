import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    memberId: text("member_id").notNull().unique(),
    joinYear: integer("join_year").notNull(),
    seq: integer("seq").notNull(),
    email: text("email").unique(),
    passwordHash: text("password_hash"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    stageName: text("stage_name"),
    birthDate: text("birth_date"),
    birthPlace: text("birth_place"),
    address: text("address"),
    city: text("city"),
    state: text("state"),
    zip: text("zip"),
    phone: text("phone"),
    gender: text("gender"),
    silhouette: text("silhouette").notNull().default("m"),
    category: text("category").notNull().default("atual"), // fundador | atual | ex
    instrument: text("instrument"),
    leftYear: integer("left_year"),
    bio: text("bio"),
    bodyPhotoType: text("body_photo_type").notNull().default("full"), // full | half
    photoBody: text("photo_body"),
    photoPortrait: text("photo_portrait"),
    photoVersion: integer("photo_version").notNull().default(0),
    instagram: text("instagram"),
    whatsapp: text("whatsapp"),
    showContact: boolean("show_contact").notNull().default(true),
    bloodType: text("blood_type"),
    emergencyName: text("emergency_name"),
    emergencyPhone: text("emergency_phone"),
    shirtSize: text("shirt_size"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_year_seq_idx").on(t.joinYear, t.seq)],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // sha256 do token
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at").notNull(),
  timeLabel: text("time_label"),
  location: text("location"),
  description: text("description"),
  kind: text("kind").notNull().default("show"), // show | ensaio | cortejo | oficina
  free: boolean("free").notNull().default(true),
  confirmed: boolean("confirmed").notNull().default(true),
  isDemo: boolean("is_demo").notNull().default(false),
  concentrationAt: text("concentration_at"),
  dressCode: text("dress_code"),
});

export const contactMessages = pgTable("contact_messages", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const oficinaSignups = pgTable("oficina_signups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  whatsapp: text("whatsapp").notNull(),
  level: text("level").notNull(),
  instrument: text("instrument"),
  message: text("message"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


// Sequencer patterns and uploaded one-shot audio samples for the public music studio.
export const musicInstrumentSettings = pgTable("music_instrument_settings", {
  voice: text("voice").primaryKey(),
  pattern: jsonb("pattern").$type<number[]>().notNull(),
  sampleData: text("sample_data"), // base64-encoded short audio sample
  sampleMime: text("sample_mime"),
  sampleName: text("sample_name"),
  soundSlots: jsonb("sound_slots").$type<unknown[]>(),
  composition: jsonb("composition").$type<Record<string, unknown>>(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const musicSoundSamples = pgTable("music_sound_samples", {
  voice: text("voice").notNull(),
  slotId: text("slot_id").notNull(),
  sampleData: text("sample_data").notNull(),
  sampleMime: text("sample_mime").notNull(),
  sampleName: text("sample_name").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("music_sound_samples_voice_slot_idx").on(t.voice, t.slotId)]);

export const musicAssignments = pgTable("music_assignments", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  recipientMemberId: text("recipient_member_id").notNull(),
  instrument: text("instrument").notNull(),
  bpm: integer("bpm").notNull().default(92),
  pattern: jsonb("pattern").$type<number[]>().notNull(),
  soundSlots: jsonb("sound_slots").$type<unknown[]>(),
  composition: jsonb("composition").$type<Record<string, unknown>>(),
  description: text("description"),
  audience: text("audience").notNull().default("profissional"), // oficina | profissional
  assignedBy: text("assigned_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


export const musicCompositions = pgTable("music_compositions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  bpm: integer("bpm").notNull().default(92),
  arrangement: jsonb("arrangement").$type<unknown>().notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});


export const eventRsvps = pgTable(
  "event_rsvps",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    memberId: text("member_id").notNull().references(() => users.memberId, { onDelete: "cascade" }),
    status: text("status").notNull(), // going | unavailable
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("event_rsvps_event_member_idx").on(t.eventId, t.memberId)],
);

export const announcements = pgTable("announcements", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  author: text("author").notNull().default("Diretoria"),
  pinned: boolean("pinned").notNull().default(false),
  published: boolean("published").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


export const eventCheckIns = pgTable(
  "event_check_ins",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scannedBy: integer("scanned_by").notNull().references(() => users.id),
    scannedAt: timestamp("scanned_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("event_check_ins_event_user_idx").on(t.eventId, t.userId)],
);


// ---------------------------------------------------------------------------
// Chat entre integrantes logados e notificações da administração.
// Tabelas aditivas (migration 0004_chat_e_notificacoes.sql). Nada aqui altera
// as tabelas existentes.
// ---------------------------------------------------------------------------

/**
 * Conversa direta entre duas pessoas. O par é guardado ordenado
 * (userLowId < userHighId) para o índice único impedir duplicatas
 * independentemente de quem iniciou a conversa.
 */
export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: serial("id").primaryKey(),
    userLowId: integer("user_low_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userHighId: integer("user_high_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_conversations_pair_idx").on(t.userLowId, t.userHighId),
    check("chat_conversations_pair_order_check", sql`${t.userLowId} < ${t.userHighId}`),
    index("chat_conversations_low_updated_idx").on(t.userLowId, t.updatedAt),
    index("chat_conversations_high_updated_idx").on(t.userHighId, t.updatedAt),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    senderId: integer("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    readAt: timestamp("read_at"),
  },
  (t) => [
    check(
      "chat_messages_body_length_check",
      sql`char_length(btrim(${t.body})) BETWEEN 1 AND 2000`,
    ),
    index("chat_messages_conversation_created_idx").on(t.conversationId, t.createdAt, t.id),
    index("chat_messages_unread_idx")
      .on(t.conversationId, t.senderId)
      .where(sql`${t.readAt} is null`),
  ],
);

/**
 * Notificação enviada pela administração. `audienceLabel` descreve em texto
 * para quem foi (ex.: "Todas as pessoas cadastradas", "Naipe: Surdo"); os
 * destinatários concretos ficam em notification_recipients, um por pessoa,
 * para a leitura ser persistida individualmente.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    audienceType: text("audience_type").notNull(), // all | category | instrument | users
    audienceLabel: text("audience_label").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "notifications_title_length_check",
      sql`char_length(btrim(${t.title})) BETWEEN 1 AND 120`,
    ),
    check(
      "notifications_body_length_check",
      sql`char_length(btrim(${t.body})) BETWEEN 1 AND 2500`,
    ),
    check(
      "notifications_audience_type_check",
      sql`${t.audienceType} IN ('all', 'category', 'instrument', 'users')`,
    ),
    index("notifications_created_idx").on(t.createdAt),
  ],
);

export const notificationRecipients = pgTable(
  "notification_recipients",
  {
    notificationId: integer("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.notificationId, t.userId] }),
    index("notification_recipients_user_unread_idx")
      .on(t.userId)
      .where(sql`${t.readAt} is null`),
    index("notification_recipients_user_created_idx").on(t.userId, t.createdAt),
  ],
);
