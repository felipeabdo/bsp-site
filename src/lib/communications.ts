import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
  chatConversations,
  chatMessages,
  notificationRecipients,
  notifications,
  users,
} from "@/db/schema";
import type { CurrentUser } from "@/lib/auth";
import { displayName } from "@/lib/member-utils";
import { isMusicAdmin } from "@/lib/music-admin";

/**
 * Chat entre logados + notificações da administração.
 *
 * Somente servidor: este módulo acessa o banco e nunca deve ser importado
 * (fora `import type`) por componentes client.
 *
 * Regras de privacidade: as pessoas são expostas apenas com nome de exibição,
 * foto/avatar já público, naipe e categoria. E-mail, telefone e demais dados
 * privados nunca saem daqui.
 */

/** Admin é quem está nas allowlists BSP_ADMIN_MEMBER_IDS / BSP_ADMIN_EMAILS. */
export function isAdmin(user: CurrentUser | null | undefined): boolean {
  return isMusicAdmin(user);
}

export const CHAT_BODY_MAX = 2000;
export const NOTIFICATION_TITLE_MAX = 120;
export const NOTIFICATION_BODY_MAX = 2500;
export const NOTIFICATION_RECIPIENTS_MAX = 500;

export const CATEGORIES = ["fundador", "atual", "ex"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  fundador: "Fundadores",
  atual: "Integrantes atuais",
  ex: "Ex-integrantes",
};

/** Texto obrigatório já aparado, ou null se vazio / longo demais / não-texto. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) return null;
  return trimmed;
}

export function parsePositiveInt(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1 ? n : null;
}

// ---------------------------------------------------------------------------
// Pessoas (somente dados públicos)
// ---------------------------------------------------------------------------

export type PublicPerson = {
  id: number;
  memberId: string;
  displayName: string;
  category: string;
  instrument: string | null;
  silhouette: string;
  bodyPhotoType: string;
  hasBody: boolean;
  hasPortrait: boolean;
  photoVersion: number;
};

const personColumns = {
  id: users.id,
  memberId: users.memberId,
  firstName: users.firstName,
  lastName: users.lastName,
  stageName: users.stageName,
  category: users.category,
  instrument: users.instrument,
  silhouette: users.silhouette,
  bodyPhotoType: users.bodyPhotoType,
  hasBody: sql<boolean>`(${users.photoBody} is not null)`.as("has_body"),
  hasPortrait: sql<boolean>`(${users.photoPortrait} is not null)`.as("has_portrait"),
  photoVersion: users.photoVersion,
};

type PersonRow = {
  id: number;
  memberId: string;
  firstName: string;
  lastName: string;
  stageName: string | null;
  category: string;
  instrument: string | null;
  silhouette: string;
  bodyPhotoType: string;
  hasBody: boolean;
  hasPortrait: boolean;
  photoVersion: number;
};

function toPublicPerson(row: PersonRow): PublicPerson {
  return {
    id: row.id,
    memberId: row.memberId,
    displayName: displayName(row),
    category: row.category,
    instrument: row.instrument,
    silhouette: row.silhouette,
    bodyPhotoType: row.bodyPhotoType,
    hasBody: row.hasBody,
    hasPortrait: row.hasPortrait,
    photoVersion: row.photoVersion,
  };
}

/** Todas as pessoas cadastradas (sem demos e sem a própria pessoa). */
export async function listPeople(excludeUserId: number): Promise<PublicPerson[]> {
  const rows = await db
    .select(personColumns)
    .from(users)
    .where(and(eq(users.isDemo, false), ne(users.id, excludeUserId)))
    .orderBy(asc(users.firstName), asc(users.lastName), asc(users.id));
  return rows.map(toPublicPerson);
}

/** Pessoa cadastrada e não-demo, ou null. */
export async function getPerson(userId: number): Promise<PublicPerson | null> {
  const [row] = await db
    .select(personColumns)
    .from(users)
    .where(and(eq(users.id, userId), eq(users.isDemo, false)))
    .limit(1);
  return row ? toPublicPerson(row) : null;
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

/**
 * Garante as tabelas de chat e notificações (migration 0004, aditiva e
 * idempotente). A migration era manual via psql e só tinha sido aplicada no
 * banco local: no publicado, a lista de conversas falhava e derrubava junto
 * a busca de pessoas. Criar se não existir torna o deploy autossuficiente,
 * sem alterar nem apagar nenhuma tabela ou cadastro existente.
 */
let communicationsSchemaReady: Promise<void> | null = null;

export function ensureCommunicationsSchema(): Promise<void> {
  if (!communicationsSchemaReady) {
    communicationsSchemaReady = (async () => {
      const statements = [
        `CREATE TABLE IF NOT EXISTS chat_conversations (
          id SERIAL PRIMARY KEY,
          user_low_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_high_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
          CONSTRAINT chat_conversations_pair_order_check CHECK (user_low_id < user_high_id)
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_pair_idx
          ON chat_conversations (user_low_id, user_high_id)`,
        `CREATE INDEX IF NOT EXISTS chat_conversations_low_updated_idx
          ON chat_conversations (user_low_id, updated_at)`,
        `CREATE INDEX IF NOT EXISTS chat_conversations_high_updated_idx
          ON chat_conversations (user_high_id, updated_at)`,
        `CREATE TABLE IF NOT EXISTS chat_messages (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          body TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          read_at TIMESTAMP,
          CONSTRAINT chat_messages_body_length_check
            CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
          ON chat_messages (conversation_id, created_at, id)`,
        `CREATE INDEX IF NOT EXISTS chat_messages_unread_idx
          ON chat_messages (conversation_id, sender_id) WHERE read_at IS NULL`,
        `CREATE TABLE IF NOT EXISTS notifications (
          id SERIAL PRIMARY KEY,
          author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          audience_type TEXT NOT NULL,
          audience_label TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          CONSTRAINT notifications_title_length_check
            CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
          CONSTRAINT notifications_body_length_check
            CHECK (char_length(btrim(body)) BETWEEN 1 AND 2500),
          CONSTRAINT notifications_audience_type_check
            CHECK (audience_type IN ('all', 'category', 'instrument', 'users'))
        )`,
        `CREATE INDEX IF NOT EXISTS notifications_created_idx
          ON notifications (created_at)`,
        `CREATE TABLE IF NOT EXISTS notification_recipients (
          notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          read_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (notification_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS notification_recipients_user_unread_idx
          ON notification_recipients (user_id) WHERE read_at IS NULL`,
        `CREATE INDEX IF NOT EXISTS notification_recipients_user_created_idx
          ON notification_recipients (user_id, created_at)`,
      ];
      for (const statement of statements) {
        await db.execute(sql.raw(statement));
      }
    })().catch((error) => {
      communicationsSchemaReady = null;
      throw error;
    });
  }
  return communicationsSchemaReady;
}

export type ChatMessageView = {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  createdAt: string;
  readAt: string | null;
};

function toMessageView(row: typeof chatMessages.$inferSelect): ChatMessageView {
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}

/** Busca a conversa do par (ordenado) ou cria uma nova. */
export async function getOrCreateConversation(userId: number, otherId: number) {
  await ensureCommunicationsSchema();
  const userLowId = Math.min(userId, otherId);
  const userHighId = Math.max(userId, otherId);
  const [created] = await db
    .insert(chatConversations)
    .values({ userLowId, userHighId })
    .onConflictDoNothing({
      target: [chatConversations.userLowId, chatConversations.userHighId],
    })
    .returning();
  if (created) return created;
  const [existing] = await db
    .select()
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.userLowId, userLowId),
        eq(chatConversations.userHighId, userHighId),
      ),
    )
    .limit(1);
  return existing;
}

export type ConversationAccess =
  | { ok: true; conversation: typeof chatConversations.$inferSelect; otherId: number }
  | { ok: false; status: 403 | 404; error: string };

/** Somente os dois participantes acessam a conversa. */
export async function getConversationForParticipant(
  conversationId: number,
  userId: number,
): Promise<ConversationAccess> {
  await ensureCommunicationsSchema();
  const [conversation] = await db
    .select()
    .from(chatConversations)
    .where(eq(chatConversations.id, conversationId))
    .limit(1);
  if (!conversation) {
    return { ok: false, status: 404, error: "Conversa não encontrada." };
  }
  if (conversation.userLowId !== userId && conversation.userHighId !== userId) {
    return { ok: false, status: 403, error: "Você não participa desta conversa." };
  }
  const otherId =
    conversation.userLowId === userId ? conversation.userHighId : conversation.userLowId;
  return { ok: true, conversation, otherId };
}

export type ConversationSummary = {
  id: number;
  other: PublicPerson | null;
  lastMessage: ChatMessageView | null;
  unreadCount: number;
  updatedAt: string;
};

export async function listConversations(userId: number): Promise<ConversationSummary[]> {
  await ensureCommunicationsSchema();
  const rows = await db
    .select()
    .from(chatConversations)
    .where(
      or(eq(chatConversations.userLowId, userId), eq(chatConversations.userHighId, userId)),
    )
    .orderBy(desc(chatConversations.updatedAt), desc(chatConversations.id));
  if (rows.length === 0) return [];

  const conversationIds = rows.map((row) => row.id);
  const otherIds = rows.map((row) =>
    row.userLowId === userId ? row.userHighId : row.userLowId,
  );

  const [peopleRows, messageRows, unreadRows] = await Promise.all([
    db.select(personColumns).from(users).where(inArray(users.id, otherIds)),
    db
      .select()
      .from(chatMessages)
      .where(inArray(chatMessages.conversationId, conversationIds))
      .orderBy(desc(chatMessages.id)),
    db
      .select({ conversationId: chatMessages.conversationId, total: count() })
      .from(chatMessages)
      .where(
        and(
          inArray(chatMessages.conversationId, conversationIds),
          ne(chatMessages.senderId, userId),
          isNull(chatMessages.readAt),
        ),
      )
      .groupBy(chatMessages.conversationId),
  ]);

  const peopleById = new Map(peopleRows.map((row) => [row.id, toPublicPerson(row)]));
  const lastByConversation = new Map<number, ChatMessageView>();
  for (const message of messageRows) {
    if (!lastByConversation.has(message.conversationId)) {
      lastByConversation.set(message.conversationId, toMessageView(message));
    }
  }
  const unreadByConversation = new Map(
    unreadRows.map((row) => [row.conversationId, Number(row.total)]),
  );

  return rows.map((row) => {
    const otherId = row.userLowId === userId ? row.userHighId : row.userLowId;
    return {
      id: row.id,
      other: peopleById.get(otherId) ?? null,
      lastMessage: lastByConversation.get(row.id) ?? null,
      unreadCount: unreadByConversation.get(row.id) ?? 0,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function countUnreadChatMessages(userId: number): Promise<number> {
  await ensureCommunicationsSchema();
  const [row] = await db
    .select({ total: count() })
    .from(chatMessages)
    .innerJoin(
      chatConversations,
      eq(chatConversations.id, chatMessages.conversationId),
    )
    .where(
      and(
        ne(chatMessages.senderId, userId),
        isNull(chatMessages.readAt),
        or(
          eq(chatConversations.userLowId, userId),
          eq(chatConversations.userHighId, userId),
        ),
      ),
    );
  return Number(row?.total ?? 0);
}

export async function markConversationRead(
  conversationId: number,
  userId: number,
): Promise<void> {
  await ensureCommunicationsSchema();
  await db
    .update(chatMessages)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        ne(chatMessages.senderId, userId),
        isNull(chatMessages.readAt),
      ),
    );
}

/**
 * Mensagens em ordem cronológica. Sem cursor, devolve as mais recentes
 * (até `limit`); com `afterId` ou `since`, só as mais novas que o cursor
 * (polling leve).
 */
export async function listMessages(
  conversationId: number,
  options: { afterId?: number | null; since?: Date | null; limit?: number } = {},
): Promise<ChatMessageView[]> {
  await ensureCommunicationsSchema();
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  if (options.afterId || options.since) {
    const cursor = options.afterId
      ? gt(chatMessages.id, options.afterId)
      : gt(chatMessages.createdAt, options.since as Date);
    const rows = await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.conversationId, conversationId), cursor))
      .orderBy(asc(chatMessages.id))
      .limit(limit);
    return rows.map(toMessageView);
  }
  const rows = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(desc(chatMessages.id))
    .limit(limit);
  return rows.reverse().map(toMessageView);
}

export async function sendChatMessage(
  conversationId: number,
  senderId: number,
  body: string,
): Promise<ChatMessageView> {
  await ensureCommunicationsSchema();
  return db.transaction(async (tx) => {
    const [message] = await tx
      .insert(chatMessages)
      .values({ conversationId, senderId, body })
      .returning();
    await tx
      .update(chatConversations)
      .set({ updatedAt: message.createdAt })
      .where(eq(chatConversations.id, conversationId));
    return toMessageView(message);
  });
}

// ---------------------------------------------------------------------------
// Notificações da administração
// ---------------------------------------------------------------------------

export type AudienceInput =
  | { type: "all" }
  | { type: "category"; category: Category }
  | { type: "instrument"; instrument: string }
  | { type: "users"; userIds: number[] };

/** Valida o formato da audiência enviada pelo cliente (sem ir ao banco). */
export function parseAudience(raw: unknown): AudienceInput | null {
  if (!raw || typeof raw !== "object") return null;
  const audience = raw as Record<string, unknown>;
  switch (audience.type) {
    case "all":
      return { type: "all" };
    case "category": {
      const category = audience.category;
      return typeof category === "string" &&
        (CATEGORIES as readonly string[]).includes(category)
        ? { type: "category", category: category as Category }
        : null;
    }
    case "instrument": {
      const instrument = cleanText(audience.instrument, 60);
      return instrument ? { type: "instrument", instrument } : null;
    }
    case "users": {
      if (!Array.isArray(audience.userIds)) return null;
      const ids = audience.userIds.map(parsePositiveInt);
      if (ids.some((id) => id === null)) return null;
      const unique = [...new Set(ids as number[])];
      if (unique.length < 1 || unique.length > NOTIFICATION_RECIPIENTS_MAX) return null;
      return { type: "users", userIds: unique };
    }
    default:
      return null;
  }
}

export type ResolvedAudience =
  | { ok: true; recipientIds: number[]; label: string }
  | { ok: false; error: string };

/**
 * Resolve a audiência no servidor: somente pessoas cadastradas e não-demo,
 * nunca o próprio autor. Seleção manual com id inexistente/demo é recusada.
 */
export async function resolveAudience(
  authorId: number,
  audience: AudienceInput,
): Promise<ResolvedAudience> {
  const base = and(eq(users.isDemo, false), ne(users.id, authorId));

  if (audience.type === "users") {
    const wanted = audience.userIds.filter((id) => id !== authorId);
    if (wanted.length === 0) {
      return { ok: false, error: "Selecione ao menos uma pessoa além de você." };
    }
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.isDemo, false), inArray(users.id, wanted)));
    if (rows.length !== wanted.length) {
      return {
        ok: false,
        error: "Alguma pessoa selecionada não foi encontrada. Atualize a lista e tente de novo.",
      };
    }
    const recipientIds = rows.map((row) => row.id);
    return {
      ok: true,
      recipientIds,
      label:
        recipientIds.length === 1
          ? "Uma pessoa selecionada"
          : `Seleção manual (${recipientIds.length} pessoas)`,
    };
  }

  const filter =
    audience.type === "category"
      ? and(base, eq(users.category, audience.category))
      : audience.type === "instrument"
        ? and(base, eq(users.instrument, audience.instrument))
        : base;
  const rows = await db.select({ id: users.id }).from(users).where(filter);
  const label =
    audience.type === "all"
      ? "Todas as pessoas cadastradas"
      : audience.type === "category"
        ? `Categoria: ${CATEGORY_LABELS[audience.category]}`
        : `Naipe: ${audience.instrument}`;
  return { ok: true, recipientIds: rows.map((row) => row.id), label };
}

export type CreateNotificationResult =
  | { ok: true; id: number; recipientCount: number; audienceLabel: string }
  | { ok: false; error: string };

export async function createNotification(
  author: CurrentUser,
  title: string,
  body: string,
  audience: AudienceInput,
): Promise<CreateNotificationResult> {
  await ensureCommunicationsSchema();
  const resolved = await resolveAudience(author.id, audience);
  if (!resolved.ok) return resolved;
  if (resolved.recipientIds.length === 0) {
    return {
      ok: false,
      error: "Nenhuma pessoa se encaixa nessa audiência. Ajuste o público e tente de novo.",
    };
  }
  if (resolved.recipientIds.length > NOTIFICATION_RECIPIENTS_MAX) {
    return { ok: false, error: "Audiência grande demais para um único envio." };
  }
  const id = await db.transaction(async (tx) => {
    const [notification] = await tx
      .insert(notifications)
      .values({
        authorId: author.id,
        title,
        body,
        audienceType: audience.type,
        audienceLabel: resolved.label,
      })
      .returning({ id: notifications.id });
    await tx.insert(notificationRecipients).values(
      resolved.recipientIds.map((userId) => ({
        notificationId: notification.id,
        userId,
      })),
    );
    return notification.id;
  });
  return {
    ok: true,
    id,
    recipientCount: resolved.recipientIds.length,
    audienceLabel: resolved.label,
  };
}

export type NotificationView = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  authorName: string | null;
  createdAt: string;
  readAt: string | null;
};

/** Notificações da própria pessoa (somente as dela), mais recentes primeiro. */
export async function listMyNotifications(
  userId: number,
  options: { limit?: number; since?: Date | null } = {},
): Promise<{ notifications: NotificationView[]; unreadCount: number }> {
  await ensureCommunicationsSchema();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const conditions = [eq(notificationRecipients.userId, userId)];
  if (options.since) conditions.push(gt(notifications.createdAt, options.since));

  const [rows, unread] = await Promise.all([
    db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        audienceLabel: notifications.audienceLabel,
        createdAt: notifications.createdAt,
        readAt: notificationRecipients.readAt,
        authorFirstName: users.firstName,
        authorLastName: users.lastName,
        authorStageName: users.stageName,
      })
      .from(notificationRecipients)
      .innerJoin(
        notifications,
        eq(notifications.id, notificationRecipients.notificationId),
      )
      .leftJoin(users, eq(users.id, notifications.authorId))
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit),
    db
      .select({ total: count() })
      .from(notificationRecipients)
      .where(
        and(
          eq(notificationRecipients.userId, userId),
          isNull(notificationRecipients.readAt),
        ),
      ),
  ]);

  return {
    notifications: rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      audienceLabel: row.audienceLabel,
      authorName: row.authorFirstName
        ? displayName({
            firstName: row.authorFirstName,
            lastName: row.authorLastName ?? "",
            stageName: row.authorStageName,
          })
        : null,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt ? row.readAt.toISOString() : null,
    })),
    unreadCount: Number(unread[0]?.total ?? 0),
  };
}

/**
 * Marca como lida somente se a pessoa for destinatária.
 * Retorna false quando ela não é destinatária (a rota responde 404).
 */
export async function markNotificationRead(
  userId: number,
  notificationId: number,
): Promise<boolean> {
  await ensureCommunicationsSchema();
  const updated = await db
    .update(notificationRecipients)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notificationRecipients.notificationId, notificationId),
        eq(notificationRecipients.userId, userId),
        isNull(notificationRecipients.readAt),
      ),
    )
    .returning({ notificationId: notificationRecipients.notificationId });
  if (updated.length > 0) return true;
  // Já estava lida continua sendo sucesso; não-destinatário, não.
  const [existing] = await db
    .select({ notificationId: notificationRecipients.notificationId })
    .from(notificationRecipients)
    .where(
      and(
        eq(notificationRecipients.notificationId, notificationId),
        eq(notificationRecipients.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(existing);
}

export async function markAllNotificationsRead(userId: number): Promise<number> {
  await ensureCommunicationsSchema();
  const updated = await db
    .update(notificationRecipients)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notificationRecipients.userId, userId),
        isNull(notificationRecipients.readAt),
      ),
    )
    .returning({ notificationId: notificationRecipients.notificationId });
  return updated.length;
}

export type SentNotificationView = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  createdAt: string;
  recipientCount: number;
  readCount: number;
};

/** Histórico de envios para a área admin (contagens, sem expor quem leu). */
export async function listSentNotifications(
  limit = 20,
): Promise<SentNotificationView[]> {
  await ensureCommunicationsSchema();
  const rows = await db
    .select()
    .from(notifications)
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(Math.min(Math.max(limit, 1), 50));
  if (rows.length === 0) return [];

  const totals = await db
    .select({
      notificationId: notificationRecipients.notificationId,
      recipientCount: count(),
      readCount: sql<number>`count(${notificationRecipients.readAt})`,
    })
    .from(notificationRecipients)
    .where(
      inArray(
        notificationRecipients.notificationId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(notificationRecipients.notificationId);
  const byId = new Map(totals.map((row) => [row.notificationId, row]));

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    audienceLabel: row.audienceLabel,
    createdAt: row.createdAt.toISOString(),
    recipientCount: Number(byId.get(row.id)?.recipientCount ?? 0),
    readCount: Number(byId.get(row.id)?.readCount ?? 0),
  }));
}
