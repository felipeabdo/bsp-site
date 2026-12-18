import { randomBytes, randomUUID } from "node:crypto";
import {
  and,
  asc,
  count,
  desc,
  max,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
  chatArrangementShares,
  chatAttachmentChunks,
  chatAttachments,
  chatAccountBackups,
  chatConversations,
  chatConversationMembers,
  chatDeviceKeys,
  chatKeyEnvelopes,
  chatKeyRequests,
  chatMessageReads,
  chatMessageMentions,
  chatMessageReactions,
  chatMessages,
  chatVideoCallParticipants,
  chatVideoCalls,
  musicCompositions,
  notificationRecipients,
  notifications,
  stickerSyncItems,
  stickerSyncPackages,
  users,
} from "@/db/schema";
import { arrangementTrackEntries, normalizeSongArrangement, type SongArrangement } from "@/lib/music";
import type { CurrentUser } from "@/lib/auth";
import { displayName } from "@/lib/member-utils";
import { parseVideoCallInvite } from "@/lib/chat-video-calls";
import { isMusicAdmin } from "@/lib/music-admin";
import {
  bspStickerById,
  isBspStickerId,
  parseStickerReaction,
  stickerDisplayText,
} from "@/lib/stickers";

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
/** Limites de mídia da conversa (foto/vídeo enviados em pedaços). */
export const CHAT_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const CHAT_VIDEO_MAX_BYTES = 15 * 1024 * 1024;
/** Mensagem de áudio gravada (até 2 min a 128 kbps ≈ 2 MB; teto com folga). */
export const CHAT_AUDIO_MAX_BYTES = 5 * 1024 * 1024;
/**
 * Figurinha pessoal/importada (GIF animado, WebP animado, PNG, JPG ou
 * WebP estático): no máximo 3 MB. A biblioteca pessoal vive no aparelho
 * de quem criou (IndexedDB, src/lib/personal-stickers.ts) e NÃO numa
 * tabela do servidor; só o envio atravessa o servidor, como anexo da
 * mensagem — o mesmo caminho de foto/vídeo — para chegar ao outro lado.
 * Por isso não há tabela nova aqui: o anexo "sticker" reusa
 * chat_attachments/chat_attachment_chunks (kind é texto livre) e a
 * mensagem reusa kind "sticker" + attachment_id, que já existiam.
 */
export const CHAT_STICKER_MAX_BYTES = 3 * 1024 * 1024;
export const CHAT_STICKER_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const CHAT_ATTACHMENT_CHUNK_BYTES = 512 * 1024;
/**
 * Sincronização de figurinhas pessoais entre aparelhos do mesmo usuário:
 * o servidor é só uma CAIXA DE CORREIO TEMPORÁRIA. O pacote fica no
 * servidor no máximo 7 dias, até o outro aparelho baixar e confirmar —
 * depois é apagado e não sobra cópia da coleção no servidor. Um pacote
 * por usuário; enviar de novo substitui o anterior ainda não baixado.
 * Limites: no máximo 100 figurinhas e 20 MB por pacote.
 */
export const STICKER_SYNC_MAX_ITEMS = 100;
export const STICKER_SYNC_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const STICKER_SYNC_TTL_DAYS = 7;
export const CHAT_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const CHAT_VIDEO_MIME_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/x-matroska"] as const;
/**
 * Saídas do MediaRecorder para voz, em qualquer aparelho/navegador:
 * Chrome/Android e Chrome no PC (webm/opus), Safari/iPhone (mp4/aac),
 * Firefox (ogg/opus); alguns aparelhos/navegadores declaram 3GP, M4A,
 * WAV, MP3, FLAC ou AAC. O que vale é o conteúdo real (assinatura do
 * arquivo); o MIME declarado só diz qual deles esperar.
 */
export const CHAT_AUDIO_MIME_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/3gpp",
  "audio/3gpp2",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/flac",
  "audio/aac",
] as const;

/**
 * Normaliza um MIME declarado: tira parâmetros (";codecs=opus", que o
 * MediaRecorder inclui — ex. "audio/webm;codecs=opus" vira "audio/webm"),
 * minúsculas e espaços. O tipo base é o que as listas aceitam; o conteúdo
 * real continua sendo conferido pela assinatura do arquivo.
 */
export function normalizeMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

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
        // --- Conversas ricas: emojis/reacões, mídia, estudos e
        // notificações por tipo. Tudo aditivo e idempotente. ---
        // --- Confirmação de entrega/leitura: status explícito por mensagem
        // ('sent' saiu do aparelho, 'delivered' chegou ao outro lado,
        // 'read' foi lida). O bloco DO só roda na primeira vez, então o
        // backfill nunca toca mensagens novas: lidas ficam 'read' e as
        // demais ficam 'delivered', sem inventar leitura que não houve. ---
        `DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'chat_messages' AND column_name = 'delivery_status'
            ) THEN
              ALTER TABLE chat_messages ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'sent';
              ALTER TABLE chat_messages ADD COLUMN delivered_at TIMESTAMP;
              UPDATE chat_messages SET delivery_status = 'read' WHERE read_at IS NOT NULL;
              UPDATE chat_messages SET delivery_status = 'delivered',
                delivered_at = COALESCE(delivered_at, created_at) WHERE read_at IS NULL;
            END IF;
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chat_messages_delivery_status_check'
            ) THEN
              ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_delivery_status_check
                CHECK (delivery_status IN ('sent', 'delivered', 'read'));
            END IF;
          END $$`,
        `CREATE INDEX IF NOT EXISTS chat_messages_delivery_idx
          ON chat_messages (conversation_id, sender_id, delivery_status)`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text'`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS sticker_id TEXT`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_id INTEGER`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS arrangement_share_id INTEGER`,
        // Apagar a própria mensagem: só marca a hora; o conteúdo some na
        // visão (toMessageView) e a mídia/arranjo são removidos na exclusão.
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP`,
        `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'aviso'`,
        `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link_url TEXT`,
        `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS conversation_id INTEGER`,
        `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS message_id INTEGER`,
        `CREATE TABLE IF NOT EXISTS chat_message_reactions (
          message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          emoji TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (message_id, user_id, emoji)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_message_reactions_message_idx
          ON chat_message_reactions (message_id)`,
        `CREATE TABLE IF NOT EXISTS chat_attachments (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          uploader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          message_id INTEGER REFERENCES chat_messages(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_name TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          chunk_count INTEGER NOT NULL,
          caption TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`,
        `CREATE INDEX IF NOT EXISTS chat_attachments_conversation_idx
          ON chat_attachments (conversation_id)`,
        `CREATE TABLE IF NOT EXISTS chat_attachment_chunks (
          attachment_id INTEGER NOT NULL REFERENCES chat_attachments(id) ON DELETE CASCADE,
          chunk_index INTEGER NOT NULL,
          data TEXT NOT NULL,
          PRIMARY KEY (attachment_id, chunk_index)
        )`,
        `CREATE TABLE IF NOT EXISTS chat_arrangement_shares (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source_composition_id INTEGER,
          title TEXT NOT NULL,
          bpm INTEGER NOT NULL DEFAULT 92,
          arrangement JSONB NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`,
        `CREATE INDEX IF NOT EXISTS chat_arrangement_shares_conversation_idx
          ON chat_arrangement_shares (conversation_id)`,
        // --- Sincronização de figurinhas pessoais: caixa de correio
        // TEMPORÁRIA entre aparelhos do mesmo usuário. Não é biblioteca:
        // o pacote expira em 7 dias e é apagado ao ser baixado+confirmado.
        `CREATE TABLE IF NOT EXISTS sticker_sync_packages (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source_device_id TEXT NOT NULL,
          sticker_count INTEGER NOT NULL,
          total_bytes INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'ready',
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMP NOT NULL
        )`,
        `CREATE INDEX IF NOT EXISTS sticker_sync_packages_user_idx
          ON sticker_sync_packages (user_id)`,
        `CREATE INDEX IF NOT EXISTS sticker_sync_packages_expires_idx
          ON sticker_sync_packages (expires_at)`,
        `CREATE TABLE IF NOT EXISTS sticker_sync_items (
          package_id TEXT NOT NULL REFERENCES sticker_sync_packages(id) ON DELETE CASCADE,
          sync_key TEXT NOT NULL,
          name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          animated BOOLEAN NOT NULL DEFAULT FALSE,
          source TEXT NOT NULL DEFAULT 'importada',
          created_at_ms BIGINT NOT NULL,
          data TEXT NOT NULL,
          PRIMARY KEY (package_id, sync_key)
        )`,
        // Correção: as primeiras criações usaram INTEGER para
        // created_at_ms e o timestamp em ms estoura o int32.
        `DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'sticker_sync_items'
                AND column_name = 'created_at_ms'
                AND data_type = 'integer'
            ) THEN
              ALTER TABLE sticker_sync_items ALTER COLUMN created_at_ms TYPE BIGINT;
            END IF;
          END $$`,
        // --- Criptografia de ponta a ponta (2026-12-07): o servidor vira
        // correio temporário. O conteúdo legível sai do banco: texto e
        // mídia novos viajam cifrados (AES-GCM, no aparelho) e o servidor
        // guarda só o cifrado opaco + chaves públicas + envelopes opacos.
        // Tudo aditivo e idempotente; mensagens antigas (legíveis)
        // continuam exatamente como estavam.
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS enc_version INTEGER NOT NULL DEFAULT 1`,
        `ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS client_id TEXT`,
        `ALTER TABLE chat_attachments ADD COLUMN IF NOT EXISTS encrypted BOOLEAN NOT NULL DEFAULT FALSE`,
        // Corpo legível: 1..2000. Corpo cifrado: base64 de IV + cifrado,
        // até 20000 (o texto claro continua 1..2000; o resto é overhead).
        `DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chat_messages_body_length_check'
            ) THEN
              ALTER TABLE chat_messages DROP CONSTRAINT chat_messages_body_length_check;
            END IF;
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chat_messages_body_length_check_v2'
            ) THEN
              ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_body_length_check_v2
                CHECK ((NOT encrypted AND char_length(btrim(body)) BETWEEN 1 AND 2000)
                  OR (encrypted AND char_length(btrim(body)) BETWEEN 1 AND 20000));
            END IF;
          END $$`,
        `CREATE TABLE IF NOT EXISTS chat_device_keys (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          device_id TEXT NOT NULL,
          public_key_jwk TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, device_id)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_device_keys_user_idx
          ON chat_device_keys (user_id)`,
        `CREATE TABLE IF NOT EXISTS chat_key_envelopes (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          recipient_device_id TEXT NOT NULL,
          sender_device_id TEXT NOT NULL,
          envelope TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS chat_key_envelopes_recipient_idx
          ON chat_key_envelopes (conversation_id, recipient_user_id, recipient_device_id)`,
        `CREATE INDEX IF NOT EXISTS chat_key_envelopes_recipient_user_idx
          ON chat_key_envelopes (recipient_user_id, recipient_device_id)`,
        `CREATE TABLE IF NOT EXISTS chat_key_requests (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          requester_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          requester_device_id TEXT NOT NULL,
          requester_public_key_jwk TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS chat_key_requests_device_idx
          ON chat_key_requests (conversation_id, requester_device_id)`,
        `CREATE INDEX IF NOT EXISTS chat_key_requests_conversation_idx
          ON chat_key_requests (conversation_id)`,
        // --- Sincronização do backup cifrado pela conta (2026-12-07): UM
        // arquivo opaco por usuário (o mesmo formato do backup local),
        // tamanho e data do último envio. O servidor nunca vê a senha nem
        // o conteúdo; só a versão mais recente é guardada. ---
        `CREATE TABLE IF NOT EXISTS chat_account_backups (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`,
        // --- Grupos de conversa (2026-12-07): a mesma tabela de
        // conversas ganha kind/name/photo_data; o par ordenado só vale
        // para conversas diretas (fica NULL no grupo) e os membros
        // vivem em chat_conversation_members. Leituras de grupo são por
        // pessoa (chat_message_reads) — numa conversa direta o read_at
        // da mensagem basta, porque só há um leitor. Tudo aditivo e
        // idempotente; conversas diretas não mudam.
        `ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'direct'`,
        `ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS name TEXT`,
        `ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS photo_data TEXT`,
        `ALTER TABLE chat_conversations ALTER COLUMN user_low_id DROP NOT NULL`,
        `ALTER TABLE chat_conversations ALTER COLUMN user_high_id DROP NOT NULL`,
        `DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chat_conversations_pair_order_check'
                AND pg_get_constraintdef(oid) NOT LIKE '%group%'
            ) THEN
              ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_pair_order_check;
            END IF;
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'chat_conversations_pair_order_check'
            ) THEN
              ALTER TABLE chat_conversations ADD CONSTRAINT chat_conversations_pair_order_check
                CHECK ((kind = 'group') OR (user_low_id IS NOT NULL AND user_high_id IS NOT NULL AND user_low_id < user_high_id));
            END IF;
          END $$`,
        `CREATE TABLE IF NOT EXISTS chat_conversation_members (
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member',
          joined_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (conversation_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_conversation_members_user_idx
          ON chat_conversation_members (user_id)`,
        `CREATE TABLE IF NOT EXISTS chat_message_reads (
          message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          read_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (message_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_message_reads_user_idx
          ON chat_message_reads (user_id)`,
        // --- Menções com @ em grupos (2026-12-07): quem foi mencionado
        // em cada mensagem. Só metadado (quem, não o conteúdo): o
        // servidor valida que só membros do grupo são mencionados e as
        // linhas somem junto com a mensagem. Mensagens antigas não têm
        // linhas — é como não ter menção.
        `CREATE TABLE IF NOT EXISTS chat_message_mentions (
          message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (message_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_message_mentions_user_idx
          ON chat_message_mentions (user_id)`,
        // --- Chamadas de vídeo (2026-12-07): só metadados (conversa, sala,
        // quem começou, quem está dentro, quando acabou). A mídia vai para
        // o Jitsi Meet gratuito e nunca passa pelo servidor do bloco. A
        // chamada acaba quando o último participante sai, ou sozinha após
        // 2 min sem "estou aqui" (aba fechada, queda de rede).
        `CREATE TABLE IF NOT EXISTS chat_video_calls (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          room TEXT NOT NULL,
          started_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          started_at TIMESTAMP NOT NULL DEFAULT NOW(),
          ended_at TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS chat_video_calls_room_idx
          ON chat_video_calls (room)`,
        `CREATE INDEX IF NOT EXISTS chat_video_calls_conversation_idx
          ON chat_video_calls (conversation_id, started_at)`,
        `CREATE TABLE IF NOT EXISTS chat_video_call_participants (
          call_id INTEGER NOT NULL REFERENCES chat_video_calls(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
          PRIMARY KEY (call_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS chat_video_call_participants_user_idx
          ON chat_video_call_participants (user_id)`,
      ];
      // Uma só viagem ao banco: antes era uma por instrução (~30 idas e
      // voltas sequenciais) na primeira chamada de chat de cada instância
      // fria do servidor — com o banco acordando, cada uma custa dezenas
      // a centenas de ms antes mesmo da consulta da lista começar. As
      // instruções são idempotentes e a ordem é preservada dentro da
      // mesma requisição; em caso de erro, o resto é abortado como
      // antes e a próxima chamada tenta tudo de novo.
      await db.execute(sql.raw(statements.join(";\n")));
    })().catch((error) => {
      communicationsSchemaReady = null;
      throw error;
    });
  }
  return communicationsSchemaReady;
}

export type ChatMessageKind = "text" | "photo" | "video" | "arrangement" | "sticker" | "audio";

export type ChatReactionView = {
  emoji: string;
  count: number;
  userIds: number[];
  reactedByMe: boolean;
};

export type ChatAttachmentView = {
  id: number;
  kind: "photo" | "video" | "sticker" | "audio";
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  url: string;
  /** Pedaços cifrados no aparelho: o download devolve bytes opacos. */
  encrypted: boolean;
};

export type ChatArrangementCardView = {
  shareId: number;
  title: string;
  bpm: number;
  sectionCount: number;
  voices: string[];
};

export type ChatMessageDeliveryStatus = "sent" | "delivered" | "read";

export type ChatMessageView = {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  /** true = corpo cifrado (base64 opaco); o aparelho decifra localmente. */
  encrypted: boolean;
  /** Id do cliente (otimista), para o aparelho casar a confirmada. */
  clientId: string | null;
  kind: ChatMessageKind;
  /** Slug da figurinha oficial (só quando kind === "sticker"). */
  stickerId: string | null;
  attachment: ChatAttachmentView | null;
  arrangement: ChatArrangementCardView | null;
  reactions: ChatReactionView[];
  createdAt: string;
  readAt: string | null;
  /** 'sent' saiu, 'delivered' chegou ao outro lado, 'read' foi lida. */
  deliveryStatus: ChatMessageDeliveryStatus;
  deliveredAt: string | null;
  /**
   * Apagada pelo remetente: o corpo, a mídia, o arranjo e as reações já
   * vêm vazios do servidor; o cliente mostra só o aviso discreto.
   */
  deletedAt: string | null;
  /**
   * Quem já leu (só em grupos: numa conversa direta o deliveryStatus
   * 'read' já diz tudo; no grupo, é a lista de quem viu a mensagem).
   */
  readByUserIds: number[];
  /**
   * Quem foi mencionado com @ nesta mensagem (só em grupos; na direta é
   * sempre vazio). O cliente destaca "@Nome" na bolha a partir daqui e
   * avisa quem foi mencionado na janelinha de mensagens.
   */
  mentions: number[];
};

type MessageRow = typeof chatMessages.$inferSelect;

function messageKind(row: MessageRow): ChatMessageKind {
  return row.kind === "photo" ||
    row.kind === "video" ||
    row.kind === "arrangement" ||
    row.kind === "sticker" ||
    row.kind === "audio"
    ? row.kind
    : "text";
}

function toMessageView(row: MessageRow): ChatMessageView {
  const deliveryStatus =
    row.deliveryStatus === "delivered" || row.deliveryStatus === "read"
      ? row.deliveryStatus
      : "sent";
  // Mensagem apagada: o conteúdo original nunca sai do servidor — nem
  // texto, nem legenda de foto/vídeo. O cliente só recebe o aviso.
  const deleted = row.deletedAt !== null && row.deletedAt !== undefined;
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    body: deleted ? "" : row.body,
    encrypted: row.encrypted === true,
    clientId: typeof row.clientId === "string" ? row.clientId : null,
    kind: messageKind(row),
    stickerId:
      !deleted && messageKind(row) === "sticker" && typeof row.stickerId === "string"
        ? row.stickerId
        : null,
    attachment: null,
    arrangement: null,
    reactions: [],
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    deliveryStatus,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    deletedAt: deleted && row.deletedAt ? row.deletedAt.toISOString() : null,
    readByUserIds: [],
    mentions: [],
  };
}

/** Completa as mensagens com reações, anexo e cartão de arranjo. */
async function enrichMessages(
  rows: MessageRow[],
  viewerId?: number,
): Promise<ChatMessageView[]> {
  const views = rows.map(toMessageView);
  if (rows.length === 0) return views;
  const byId = new Map(views.map((view) => [view.id, view]));
  const messageIds = rows.map((row) => row.id);
  const attachmentIds = rows
    .map((row) => row.attachmentId)
    .filter((id): id is number => typeof id === "number");
  const shareIds = rows
    .map((row) => row.arrangementShareId)
    .filter((id): id is number => typeof id === "number");

  const [reactionRows, attachmentRows, shareRows, readRows, mentionRows] = await Promise.all([
    db
      .select()
      .from(chatMessageReactions)
      .where(inArray(chatMessageReactions.messageId, messageIds))
      .orderBy(asc(chatMessageReactions.createdAt)),
    attachmentIds.length
      ? db.select().from(chatAttachments).where(inArray(chatAttachments.id, attachmentIds))
      : Promise.resolve([]),
    shareIds.length
      ? db
          .select()
          .from(chatArrangementShares)
          .where(inArray(chatArrangementShares.id, shareIds))
      : Promise.resolve([]),
    // Leituras por pessoa (grupos): quem viu cada mensagem.
    db
      .select()
      .from(chatMessageReads)
      .where(inArray(chatMessageReads.messageId, messageIds)),
    // Menções com @: quem foi mencionado em cada mensagem.
    db
      .select()
      .from(chatMessageMentions)
      .where(inArray(chatMessageMentions.messageId, messageIds)),
  ]);
  for (const read of readRows) {
    const view = byId.get(read.messageId);
    if (view) view.readByUserIds.push(read.userId);
  }
  for (const mention of mentionRows) {
    const view = byId.get(mention.messageId);
    // Apagada: sem menções — nada do conteúdo original volta a aparecer.
    if (view && !view.deletedAt) view.mentions.push(mention.userId);
  }

  for (const reaction of reactionRows) {
    const view = byId.get(reaction.messageId);
    if (!view || view.deletedAt) continue;
    let group = view.reactions.find((item) => item.emoji === reaction.emoji);
    if (!group) {
      group = { emoji: reaction.emoji, count: 0, userIds: [], reactedByMe: false };
      view.reactions.push(group);
    }
    group.count += 1;
    group.userIds.push(reaction.userId);
    if (viewerId !== undefined && reaction.userId === viewerId) group.reactedByMe = true;
  }
  const attachmentById = new Map(attachmentRows.map((row) => [row.id, row]));
  const shareById = new Map(shareRows.map((row) => [row.id, row]));
  for (const row of rows) {
    const view = byId.get(row.id);
    // Apagada: sem anexo, sem arranjo e sem reações — nada do conteúdo
    // original volta a aparecer, nem por polling antigo.
    if (!view || view.deletedAt) continue;
    const attachment = row.attachmentId ? attachmentById.get(row.attachmentId) : undefined;
    if (attachment && attachment.status === "ready") {
      view.attachment = {
        id: attachment.id,
        kind:
          attachment.kind === "video"
            ? "video"
            : attachment.kind === "sticker"
              ? "sticker"
              : attachment.kind === "audio"
                ? "audio"
                : "photo",
        mimeType: attachment.mimeType,
        fileName: attachment.fileName,
        sizeBytes: attachment.sizeBytes,
        url: `/api/chat/attachments/${attachment.id}`,
        encrypted: attachment.encrypted === true,
      };
    }
    const share = row.arrangementShareId ? shareById.get(row.arrangementShareId) : undefined;
    if (share) {
      const arrangement = normalizeSongArrangement(share.arrangement);
      // Rótulos das instâncias ("Timbau 1", "Timbau 2"), nunca o id
      // cru ("timbau#2"); a normalização preserva as duplicatas.
      const voices = new Set(arrangementTrackEntries(arrangement).map((entry) => entry.label));
      view.arrangement = {
        shareId: share.id,
        title: share.title,
        bpm: share.bpm,
        sectionCount: arrangement.sections.length,
        voices: [...voices],
      };
    }
  }
  return views;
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

// ---------------------------------------------------------------------------
// Grupos de conversa (várias pessoas, mesmas funções da conversa privada)
// ---------------------------------------------------------------------------

export const GROUP_NAME_MAX = 60;
export const GROUP_PHOTO_MAX_CHARS = 400_000;

function cleanGroupName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > GROUP_NAME_MAX) return null;
  return name;
}

function cleanGroupPhoto(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return null;
  if (value.length > GROUP_PHOTO_MAX_CHARS) return null;
  if (!/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return null;
  return value;
}

export type CreateGroupResult =
  | { ok: true; conversationId: number }
  | { ok: false; status: 400 | 403 | 404; error: string };

/**
 * Cria um grupo. Só administradores do site criam grupos; quem cria vira
 * admin do grupo. A chave de ponta a ponta do grupo é criada no aparelho
 * de quem cria (como na conversa direta) e entregue por envelopes a cada
 * membro — quem entra depois só lê o que chega depois de entrar.
 */
export async function createChatGroup(
  creator: CurrentUser,
  name: unknown,
  memberIds: unknown,
  photoData: unknown,
): Promise<CreateGroupResult> {
  await ensureCommunicationsSchema();
  if (!isAdmin(creator)) {
    return { ok: false, status: 403, error: "Só administradores do site podem criar grupos." };
  }
  const cleanName = cleanGroupName(name);
  if (!cleanName) {
    return {
      ok: false,
      status: 400,
      error: `Dê um nome ao grupo (1 a ${GROUP_NAME_MAX} caracteres).`,
    };
  }
  const cleanPhoto = cleanGroupPhoto(photoData);
  if (photoData && !cleanPhoto) {
    return { ok: false, status: 400, error: "A foto do grupo deve ser uma imagem de até 300 KB." };
  }
  const ids = Array.isArray(memberIds)
    ? [...new Set(memberIds.map((id) => parsePositiveInt(id)).filter((id): id is number => id !== null))]
    : [];
  const others = ids.filter((id) => id !== creator.id);
  if (others.length < 1) {
    return { ok: false, status: 400, error: "Escolha ao menos uma pessoa para o grupo." };
  }
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, others));
  if (existing.length !== others.length) {
    return { ok: false, status: 404, error: "Uma das pessoas escolhidas não foi encontrada." };
  }
  const [conversation] = await db
    .insert(chatConversations)
    .values({ kind: "group", name: cleanName, photoData: cleanPhoto })
    .returning({ id: chatConversations.id });
  await db.insert(chatConversationMembers).values([
    { conversationId: conversation.id, userId: creator.id, role: "admin" },
    ...others.map((userId) => ({
      conversationId: conversation.id,
      userId,
      role: "member",
    })),
  ]);
  return { ok: true, conversationId: conversation.id };
}

export type GroupMembersResult =
  | { ok: true; added: number[] }
  | { ok: false; status: 400 | 403 | 404; error: string };

/** Adiciona membros ao grupo (admin do grupo ou admin do site). */
export async function addGroupMembers(
  conversationId: number,
  user: CurrentUser,
  memberIds: unknown,
): Promise<GroupMembersResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  if (access.kind !== "group") {
    return { ok: false, status: 400, error: "Isto não é um grupo." };
  }
  if (!(await canManageGroup(conversationId, user))) {
    return { ok: false, status: 403, error: "Só quem administra o grupo pode adicionar pessoas." };
  }
  const ids = Array.isArray(memberIds)
    ? [...new Set(memberIds.map((id) => parsePositiveInt(id)).filter((id): id is number => id !== null))]
    : [];
  const fresh = ids.filter((id) => id !== user.id && !access.memberIds.includes(id));
  if (fresh.length === 0) {
    return { ok: false, status: 400, error: "Escolha pessoas que ainda não estão no grupo." };
  }
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, fresh));
  if (existing.length !== fresh.length) {
    return { ok: false, status: 404, error: "Uma das pessoas escolhidas não foi encontrada." };
  }
  await db
    .insert(chatConversationMembers)
    .values(
      fresh.map((userId) => ({ conversationId, userId, role: "member" })),
    )
    .onConflictDoNothing();
  return { ok: true, added: fresh };
}

export type GroupMemberChangeResult =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404; error: string };

/**
 * Remove um membro (admin do grupo/site) ou sai do grupo (a própria
 * pessoa). Se sair o último admin e ainda houver membros, o mais antigo
 * vira admin para o grupo não ficar sem ninguém para cuidar dele.
 */
export async function removeGroupMember(
  conversationId: number,
  user: CurrentUser,
  memberId: number,
): Promise<GroupMemberChangeResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  if (access.kind !== "group") {
    return { ok: false, status: 400, error: "Isto não é um grupo." };
  }
  const leavingSelf = memberId === user.id;
  if (!leavingSelf && !(await canManageGroup(conversationId, user))) {
    return { ok: false, status: 403, error: "Só quem administra o grupo pode remover pessoas." };
  }
  if (!access.memberIds.includes(memberId)) {
    return { ok: false, status: 404, error: "Esta pessoa não está no grupo." };
  }
  const [target] = await db
    .select()
    .from(chatConversationMembers)
    .where(
      and(
        eq(chatConversationMembers.conversationId, conversationId),
        eq(chatConversationMembers.userId, memberId),
      ),
    )
    .limit(1);
  await db
    .delete(chatConversationMembers)
    .where(
      and(
        eq(chatConversationMembers.conversationId, conversationId),
        eq(chatConversationMembers.userId, memberId),
      ),
    );
  // O grupo ficou sem admin: promove o membro mais antigo.
  if (target?.role === "admin") {
    const remaining = await db
      .select()
      .from(chatConversationMembers)
      .where(eq(chatConversationMembers.conversationId, conversationId))
      .orderBy(asc(chatConversationMembers.joinedAt));
    const anyAdmin = remaining.some((row) => row.role === "admin");
    if (!anyAdmin && remaining.length > 0) {
      await db
        .update(chatConversationMembers)
        .set({ role: "admin" })
        .where(
          and(
            eq(chatConversationMembers.conversationId, conversationId),
            eq(chatConversationMembers.userId, remaining[0].userId),
          ),
        );
    }
  }
  return { ok: true };
}

export type UpdateGroupResult =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404; error: string };

/** Renomeia o grupo e/ou troca a foto (admin do grupo ou admin do site). */
export async function updateChatGroup(
  conversationId: number,
  user: CurrentUser,
  input: { name?: unknown; photoData?: unknown },
): Promise<UpdateGroupResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, user.id);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  if (access.kind !== "group") {
    return { ok: false, status: 400, error: "Isto não é um grupo." };
  }
  if (!(await canManageGroup(conversationId, user))) {
    return { ok: false, status: 403, error: "Só quem administra o grupo pode mudar o grupo." };
  }
  const patch: { name?: string; photoData?: string | null } = {};
  if (input.name !== undefined) {
    const cleanName = cleanGroupName(input.name);
    if (!cleanName) {
      return {
        ok: false,
        status: 400,
        error: `O nome do grupo precisa ter 1 a ${GROUP_NAME_MAX} caracteres.`,
      };
    }
    patch.name = cleanName;
  }
  if (input.photoData !== undefined) {
    const cleanPhoto = cleanGroupPhoto(input.photoData);
    if (input.photoData && !cleanPhoto) {
      return { ok: false, status: 400, error: "A foto do grupo deve ser uma imagem de até 300 KB." };
    }
    patch.photoData = cleanPhoto;
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: "Nada para mudar." };
  }
  await db
    .update(chatConversations)
    .set(patch)
    .where(eq(chatConversations.id, conversationId));
  return { ok: true };
}

export type ConversationAccess =
  | {
      ok: true;
      conversation: typeof chatConversations.$inferSelect;
      kind: "direct";
      /** A outra pessoa da conversa direta. */
      otherId: number;
      memberIds: [];
      isGroupAdmin: false;
    }
  | {
      ok: true;
      conversation: typeof chatConversations.$inferSelect;
      kind: "group";
      otherId: null;
      /** Membros do grupo. */
      memberIds: number[];
      /** true quando a pessoa é admin do grupo. */
      isGroupAdmin: boolean;
    }
  | { ok: false; status: 403 | 404; error: string };

/** Membros de um grupo, com o papel de cada um. */
export type GroupMemberView = PublicPerson & { role: "admin" | "member" };

export async function listGroupMembers(
  conversationId: number,
): Promise<GroupMemberView[]> {
  await ensureCommunicationsSchema();
  const rows = await db
    .select()
    .from(chatConversationMembers)
    .where(eq(chatConversationMembers.conversationId, conversationId))
    .orderBy(asc(chatConversationMembers.joinedAt));
  if (rows.length === 0) return [];
  const peopleRows = await db
    .select(personColumns)
    .from(users)
    .where(
      inArray(
        users.id,
        rows.map((row) => row.userId),
      ),
    );
  const peopleById = new Map(peopleRows.map((row) => [row.id, toPublicPerson(row)]));
  return rows
    .map((row) => {
      const person = peopleById.get(row.userId);
      if (!person) return null;
      return { ...person, role: row.role === "admin" ? "admin" : "member" };
    })
    .filter((item): item is GroupMemberView => item !== null);
}

/** Admin do grupo = papel 'admin' na tabela, ou admin do site. */
export async function canManageGroup(
  conversationId: number,
  user: CurrentUser | null | undefined,
): Promise<boolean> {
  if (!user) return false;
  if (isAdmin(user)) return true;
  const [row] = await db
    .select()
    .from(chatConversationMembers)
    .where(
      and(
        eq(chatConversationMembers.conversationId, conversationId),
        eq(chatConversationMembers.userId, user.id),
      ),
    )
    .limit(1);
  return row?.role === "admin";
}

/** Somente os participantes acessam a conversa (dois, na direta; membros, no grupo). */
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
  if (conversation.kind === "group") {
    const [member] = await db
      .select()
      .from(chatConversationMembers)
      .where(
        and(
          eq(chatConversationMembers.conversationId, conversationId),
          eq(chatConversationMembers.userId, userId),
        ),
      )
      .limit(1);
    if (!member) {
      return { ok: false, status: 403, error: "Você não participa deste grupo." };
    }
    const members = await db
      .select({ userId: chatConversationMembers.userId })
      .from(chatConversationMembers)
      .where(eq(chatConversationMembers.conversationId, conversationId));
    return {
      ok: true,
      conversation,
      otherId: null,
      kind: "group",
      memberIds: members.map((row) => row.userId),
      isGroupAdmin: member.role === "admin",
    };
  }
  if (conversation.userLowId !== userId && conversation.userHighId !== userId) {
    return { ok: false, status: 403, error: "Você não participa desta conversa." };
  }
  const otherId =
    conversation.userLowId === userId ? conversation.userHighId : conversation.userLowId;
  // Conversa direta sem par não deveria existir; sem a outra pessoa,
  // não há como abrir a conversa.
  if (otherId === null || otherId === undefined) {
    return { ok: false, status: 404, error: "Conversa inválida." };
  }
  return {
    ok: true,
    conversation,
    otherId,
    kind: "direct",
    memberIds: [],
    isGroupAdmin: false,
  };
}

// ---------------------------------------------------------------------------
// Chamadas de vídeo (Jitsi Meet gratuito)
// ---------------------------------------------------------------------------
// Só metadados: qual conversa, qual sala, quem começou, quem está dentro,
// quando acabou. O áudio e o vídeo nunca passam por aqui — vão para a sala
// do Jitsi, que faz o papel de central. A sala tem um sufixo aleatório de
// 96 bits sorteado no servidor e só é devolvida a quem participa da
// conversa; sem ele, o nome da sala não é adivinhável. A chamada acaba
// quando o último participante sai, ou sozinha quando ninguém responde ao
// "estou aqui" por 2 minutos (aba fechada, queda de rede).

export type VideoCallView = {
  id: number;
  conversationId: number;
  room: string;
  startedByUserId: number;
  startedAt: string;
  participantUserIds: number[];
};

type VideoCallResult =
  | { ok: true; call: VideoCallView | null; created?: boolean; ended?: boolean }
  | { ok: false; status: number; error: string };

/** Sem "estou aqui" por 2 min, a chamada é dada como encerrada (o prazo
 *  vive no SQL do pruneStaleVideoCall, em `INTERVAL '120 seconds'`). */

function videoCallRoom(conversationId: number): string {
  return `bsp-${conversationId}-${randomBytes(12).toString("hex")}`;
}

function toVideoCallView(
  call: typeof chatVideoCalls.$inferSelect,
  participantUserIds: number[],
): VideoCallView {
  return {
    id: call.id,
    conversationId: call.conversationId,
    room: call.room,
    startedByUserId: call.startedByUserId,
    startedAt: call.startedAt.toISOString(),
    participantUserIds,
  };
}

async function listVideoCallParticipants(callId: number): Promise<number[]> {
  const rows = await db
    .select({ userId: chatVideoCallParticipants.userId })
    .from(chatVideoCallParticipants)
    .where(eq(chatVideoCallParticipants.callId, callId));
  return rows.map((row) => row.userId);
}

/** Fecha a chamada quando ninguém está dentro (ou ninguém responde há 2 min).
 *  O relógio é o do banco (NOW()): o `timestamp` sem fuso do Postgres é
 *  lido pelo Node como UTC enquanto o NOW() do banco usa o fuso local —
 *  misturar os dois fazia uma chamada recém-criada parecer ter 3 h de
 *  idade e morrer na hora. Tudo aqui usa o relógio do banco, dos dois
 *  lados da comparação. */
async function pruneStaleVideoCall(callId: number): Promise<boolean> {
  const [call] = await db
    .select()
    .from(chatVideoCalls)
    .where(eq(chatVideoCalls.id, callId))
    .limit(1);
  if (!call || call.endedAt) return false;
  const fresh = await db
    .select({ userId: chatVideoCallParticipants.userId })
    .from(chatVideoCallParticipants)
    .where(
      and(
        eq(chatVideoCallParticipants.callId, callId),
        sql`${chatVideoCallParticipants.lastSeenAt} > NOW() - INTERVAL '120 seconds'`,
      ),
    );
  if (fresh.length > 0) return true;
  await db
    .update(chatVideoCalls)
    .set({ endedAt: sql`NOW()` })
    .where(eq(chatVideoCalls.id, callId));
  await db
    .delete(chatVideoCallParticipants)
    .where(eq(chatVideoCallParticipants.callId, callId));
  return false;
}

async function touchVideoCallParticipant(callId: number, userId: number): Promise<void> {
  // lastSeenAt com o relógio do banco (ver pruneStaleVideoCall): o
  // DEFAULT NOW() da inserção e o UPDATE usam o mesmo relógio.
  await db
    .insert(chatVideoCallParticipants)
    .values({ callId, userId, lastSeenAt: sql`NOW()` })
    .onConflictDoUpdate({
      target: [chatVideoCallParticipants.callId, chatVideoCallParticipants.userId],
      set: { lastSeenAt: sql`NOW()` },
    });
}

/** Chamada ativa da conversa (null = nenhuma), só para participantes. */
export async function getActiveVideoCall(
  conversationId: number,
  userId: number,
): Promise<VideoCallResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, userId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const [call] = await db
    .select()
    .from(chatVideoCalls)
    .where(
      and(
        eq(chatVideoCalls.conversationId, conversationId),
        isNull(chatVideoCalls.endedAt),
      ),
    )
    .orderBy(desc(chatVideoCalls.startedAt))
    .limit(1);
  if (!call) return { ok: true, call: null };
  const alive = await pruneStaleVideoCall(call.id);
  if (!alive) return { ok: true, call: null };
  return { ok: true, call: toVideoCallView(call, await listVideoCallParticipants(call.id)) };
}

/** Entra na chamada ativa, ou cria uma (sala nova) quando não há nenhuma. */
export async function startOrJoinVideoCall(
  conversationId: number,
  userId: number,
): Promise<VideoCallResult> {
  const existing = await getActiveVideoCall(conversationId, userId);
  if (!existing.ok) return existing;
  if (existing.call) {
    await touchVideoCallParticipant(existing.call.id, userId);
    const participants = await listVideoCallParticipants(existing.call.id);
    return { ok: true, call: { ...existing.call, participantUserIds: participants }, created: false };
  }
  const [call] = await db
    .insert(chatVideoCalls)
    .values({
      conversationId,
      room: videoCallRoom(conversationId),
      startedByUserId: userId,
    })
    .returning();
  await touchVideoCallParticipant(call.id, userId);
  return { ok: true, call: toVideoCallView(call, [userId]), created: true };
}

/** "Estou aqui": mantém a chamada viva e marca quem está dentro. */
export async function heartbeatVideoCall(
  conversationId: number,
  userId: number,
): Promise<VideoCallResult> {
  const existing = await getActiveVideoCall(conversationId, userId);
  if (!existing.ok) return existing;
  if (!existing.call) return { ok: true, call: null };
  await touchVideoCallParticipant(existing.call.id, userId);
  const participants = await listVideoCallParticipants(existing.call.id);
  return { ok: true, call: { ...existing.call, participantUserIds: participants } };
}

/** Sai da chamada; quando o último sai, a chamada acaba. */
export async function leaveVideoCall(
  conversationId: number,
  userId: number,
): Promise<VideoCallResult> {
  const existing = await getActiveVideoCall(conversationId, userId);
  if (!existing.ok) return existing;
  if (!existing.call) return { ok: true, call: null, ended: true };
  await db
    .delete(chatVideoCallParticipants)
    .where(
      and(
        eq(chatVideoCallParticipants.callId, existing.call.id),
        eq(chatVideoCallParticipants.userId, userId),
      ),
    );
  const remaining = await listVideoCallParticipants(existing.call.id);
  if (remaining.length === 0) {
    await db
      .update(chatVideoCalls)
      .set({ endedAt: sql`NOW()` })
      .where(eq(chatVideoCalls.id, existing.call.id));
    return { ok: true, call: null, ended: true };
  }
  return {
    ok: true,
    call: { ...existing.call, participantUserIds: remaining },
    ended: false,
  };
}

export type ConversationSummary = {
  id: number;
  kind: "direct" | "group";
  other: PublicPerson | null;
  /** Nome do grupo (só kind = 'group'). */
  name: string | null;
  /** Foto do grupo em data URL (só kind = 'group'). */
  photoData: string | null;
  /** Membros do grupo (só kind = 'group'). */
  members: PublicPerson[];
  /** true quando a pessoa é admin do grupo. */
  isGroupAdmin: boolean;
  lastMessage: ChatMessageView | null;
  unreadCount: number;
  updatedAt: string;
};

export async function listConversations(userId: number): Promise<ConversationSummary[]> {
  await ensureCommunicationsSchema();
  // Diretas: o par ordenado; grupos: a tabela de membros. Um grupo sem
  // mensagens continua na lista (aparece como "grupo criado").
  const [directRows, groupRows] = await Promise.all([
    db
      .select()
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.kind, "direct"),
          or(eq(chatConversations.userLowId, userId), eq(chatConversations.userHighId, userId)),
        ),
      ),
    db
      .select({ conversation: chatConversations })
      .from(chatConversationMembers)
      .innerJoin(
        chatConversations,
        eq(chatConversations.id, chatConversationMembers.conversationId),
      )
      .where(
        and(
          eq(chatConversationMembers.userId, userId),
          eq(chatConversations.kind, "group"),
        ),
      )
      .then((joined) => joined.map((row) => row.conversation)),
  ]);
  const rows = [...directRows, ...groupRows].sort(
    (a, b) =>
      b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id,
  );
  if (rows.length === 0) return [];

  const conversationIds = rows.map((row) => row.id);
  const otherIds = rows
    .filter((row) => row.kind !== "group")
    .map((row) => (row.userLowId === userId ? row.userHighId : row.userLowId))
    .filter((id): id is number => typeof id === "number");
  const groupIds = rows.filter((row) => row.kind === "group").map((row) => row.id);
  const directIds = conversationIds.filter((id) => !groupIds.includes(id));

  // Antes: buscava TODAS as mensagens de TODAS as conversas (sem
  // limite) só para ficar com a última de cada uma — o custo no banco
  // crescia com o histórico inteiro a cada polling de 5 s. Agora:
  // 1º o maior id por conversa, depois só essas linhas.
  const [
    peopleRows,
    latestIdRows,
    latestIdGroupRows,
    unreadDirectRows,
    unreadGroupRows,
    groupMemberRows,
  ] = await Promise.all([
      otherIds.length > 0
        ? db.select(personColumns).from(users).where(inArray(users.id, otherIds))
        : Promise.resolve([]),
      directIds.length > 0
        ? db
            .select({ conversationId: chatMessages.conversationId, maxId: max(chatMessages.id) })
            .from(chatMessages)
            .where(inArray(chatMessages.conversationId, directIds))
            .groupBy(chatMessages.conversationId)
        : Promise.resolve([]),
      // Grupo: a última mensagem só vale se chegou depois de eu entrar.
      groupIds.length > 0
        ? db
            .select({ conversationId: chatMessages.conversationId, maxId: max(chatMessages.id) })
            .from(chatMessages)
            .where(
              and(
                inArray(chatMessages.conversationId, groupIds),
                groupJoinedAtFilterForRow(userId),
              ),
            )
            .groupBy(chatMessages.conversationId)
        : Promise.resolve([]),
      // Direta: não lida = mensagem do outro lado com read_at vazio.
      directIds.length > 0
        ? db
            .select({ conversationId: chatMessages.conversationId, total: count() })
            .from(chatMessages)
            .where(
              and(
                inArray(chatMessages.conversationId, directIds),
                ne(chatMessages.senderId, userId),
                isNull(chatMessages.readAt),
              ),
            )
            .groupBy(chatMessages.conversationId)
        : Promise.resolve([]),
      // Grupo: não lida = sem linha em chat_message_reads para mim
      // (o read_at da mensagem é compartilhado e não serve aqui) e
      // chegada depois de eu entrar.
      groupIds.length > 0
        ? db
            .select({ conversationId: chatMessages.conversationId, total: count() })
            .from(chatMessages)
            .where(
              and(
                inArray(chatMessages.conversationId, groupIds),
                ne(chatMessages.senderId, userId),
                isNull(chatMessages.deletedAt),
                groupJoinedAtFilterForRow(userId),
                sql`NOT EXISTS (SELECT 1 FROM ${chatMessageReads} WHERE ${chatMessageReads.messageId} = ${chatMessages.id} AND ${chatMessageReads.userId} = ${userId})`,
              ),
            )
            .groupBy(chatMessages.conversationId)
        : Promise.resolve([]),
      groupIds.length > 0
        ? db
            .select()
            .from(chatConversationMembers)
            .where(inArray(chatConversationMembers.conversationId, groupIds))
        : Promise.resolve([]),
    ]);

  const latestIds = [...latestIdRows, ...latestIdGroupRows]
    .map((row) => row.maxId)
    .filter((id): id is number => typeof id === "number");
  const messageRows =
    latestIds.length > 0
      ? await db.select().from(chatMessages).where(inArray(chatMessages.id, latestIds))
      : [];

  const peopleById = new Map(peopleRows.map((row) => [row.id, toPublicPerson(row)]));
  const lastRows: MessageRow[] = [];
  const seenConversations = new Set<number>();
  for (const message of messageRows) {
    if (!seenConversations.has(message.conversationId)) {
      seenConversations.add(message.conversationId);
      lastRows.push(message);
    }
  }
  const lastViews = await enrichMessages(lastRows, userId);
  const lastByConversation = new Map(
    lastViews.map((view) => [view.conversationId, view]),
  );
  const unreadByConversation = new Map(
    [...unreadDirectRows, ...unreadGroupRows].map((row) => [
      row.conversationId,
      Number(row.total),
    ]),
  );
  // Membros dos grupos: para o nome na lista e a busca por membro.
  const memberUserIds = [...new Set(groupMemberRows.map((row) => row.userId))];
  const memberPeopleRows =
    memberUserIds.length > 0
      ? await db.select(personColumns).from(users).where(inArray(users.id, memberUserIds))
      : [];
  const memberPeopleById = new Map(
    memberPeopleRows.map((row) => [row.id, toPublicPerson(row)]),
  );
  const membersByConversation = new Map<number, PublicPerson[]>();
  const adminByConversation = new Map<number, boolean>();
  for (const row of groupMemberRows) {
    const person = memberPeopleById.get(row.userId);
    if (!person) continue;
    const list = membersByConversation.get(row.conversationId) ?? [];
    list.push(person);
    membersByConversation.set(row.conversationId, list);
    if (row.userId === userId && row.role === "admin") {
      adminByConversation.set(row.conversationId, true);
    }
  }

  return rows.map((row) => {
    if (row.kind === "group") {
      return {
        id: row.id,
        kind: "group" as const,
        other: null,
        name: row.name ?? "Grupo",
        photoData: row.photoData ?? null,
        members: membersByConversation.get(row.id) ?? [],
        isGroupAdmin: adminByConversation.get(row.id) ?? false,
        lastMessage: lastByConversation.get(row.id) ?? null,
        unreadCount: unreadByConversation.get(row.id) ?? 0,
        updatedAt: row.updatedAt.toISOString(),
      };
    }
    const otherId = row.userLowId === userId ? row.userHighId : row.userLowId;
    return {
      id: row.id,
      kind: "direct" as const,
      other: (otherId ? peopleById.get(otherId) : undefined) ?? null,
      name: null,
      photoData: null,
      members: [],
      isGroupAdmin: false,
      lastMessage: lastByConversation.get(row.id) ?? null,
      unreadCount: unreadByConversation.get(row.id) ?? 0,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function countUnreadChatMessages(userId: number): Promise<number> {
  await ensureCommunicationsSchema();
  const [directRow, groupRow] = await Promise.all([
    db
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
          eq(chatConversations.kind, "direct"),
          or(
            eq(chatConversations.userLowId, userId),
            eq(chatConversations.userHighId, userId),
          ),
        ),
      ),
    db
      .select({ total: count() })
      .from(chatMessages)
      .innerJoin(
        chatConversationMembers,
        and(
          eq(chatConversationMembers.conversationId, chatMessages.conversationId),
          eq(chatConversationMembers.userId, userId),
        ),
      )
      .where(
        and(
          ne(chatMessages.senderId, userId),
          isNull(chatMessages.deletedAt),
          groupJoinedAtFilterForRow(userId),
          sql`NOT EXISTS (SELECT 1 FROM ${chatMessageReads} WHERE ${chatMessageReads.messageId} = ${chatMessages.id} AND ${chatMessageReads.userId} = ${userId})`,
        ),
      ),
  ]);
  return Number(directRow?.[0]?.total ?? 0) + Number(groupRow?.[0]?.total ?? 0);
}

/**
 * Marca como entregues as mensagens que o outro lado já buscou.
 * "Entregue" = o destinatário pediu o histórico depois do envio; nunca
 * é o próprio remetente recarregando a conversa. Só avança de 'sent'
 * para 'delivered'; mensagem já lida continua 'read'.
 */
export async function markConversationDelivered(
  conversationId: number,
  userId: number,
): Promise<void> {
  await ensureCommunicationsSchema();
  await db
    .update(chatMessages)
    .set({ deliveryStatus: "delivered", deliveredAt: new Date() })
    .where(
      and(
        eq(chatMessages.conversationId, conversationId),
        ne(chatMessages.senderId, userId),
        eq(chatMessages.deliveryStatus, "sent"),
      ),
    );
}

export async function markConversationRead(
  conversationId: number,
  userId: number,
): Promise<void> {
  await ensureCommunicationsSchema();
  const now = new Date();
  const access = await getConversationForParticipant(conversationId, userId);
  if (access.ok && access.kind === "group") {
    // Grupo: a leitura é por pessoa. Marca as minhas leituras e só vira
    // 'read' a mensagem que TODOS os membros (menos o remetente) leram.
    const unread = await db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.conversationId, conversationId),
          ne(chatMessages.senderId, userId),
          isNull(chatMessages.deletedAt),
          groupJoinedAtFilter(conversationId, userId),
          sql`NOT EXISTS (SELECT 1 FROM ${chatMessageReads} WHERE ${chatMessageReads.messageId} = ${chatMessages.id} AND ${chatMessageReads.userId} = ${userId})`,
        ),
      );
    if (unread.length > 0) {
      await db
        .insert(chatMessageReads)
        .values(unread.map((row) => ({ messageId: row.id, userId })))
        .onConflictDoNothing();
    }
    // 'read' só quando não falta nenhum membro (além do remetente) —
    // contando só quem já era membro quando a mensagem foi enviada
    // (quem entrou depois não precisa ler o que não viu).
    await db.execute(sql`
      UPDATE ${chatMessages}
      SET delivery_status = 'read'
      WHERE conversation_id = ${conversationId}
        AND sender_id <> ${userId}
        AND delivery_status <> 'read'
        AND NOT EXISTS (
          SELECT 1 FROM ${chatConversationMembers} m
          WHERE m.conversation_id = ${chatMessages.conversationId}
            AND m.user_id <> ${chatMessages.senderId}
            AND m.joined_at <= ${chatMessages.createdAt}
            AND NOT EXISTS (
              SELECT 1 FROM ${chatMessageReads} r
              WHERE r.message_id = ${chatMessages.id}
                AND r.user_id = m.user_id
            )
        )
    `);
  } else {
    await db
      .update(chatMessages)
      .set({ readAt: now, deliveryStatus: "read" })
      .where(
        and(
          eq(chatMessages.conversationId, conversationId),
          ne(chatMessages.senderId, userId),
          isNull(chatMessages.readAt),
        ),
      );
  }
  // Abrir a conversa também limpa as notificações dela no sino.
  const mine = await db
    .select({ id: notifications.id })
    .from(notifications)
    .innerJoin(
      notificationRecipients,
      eq(notificationRecipients.notificationId, notifications.id),
    )
    .where(
      and(
        eq(notifications.conversationId, conversationId),
        eq(notificationRecipients.userId, userId),
        isNull(notificationRecipients.readAt),
      ),
    );
  if (mine.length > 0) {
    await db
      .update(notificationRecipients)
      .set({ readAt: now })
      .where(
        and(
          inArray(
            notificationRecipients.notificationId,
            mine.map((row) => row.id),
          ),
          eq(notificationRecipients.userId, userId),
          isNull(notificationRecipients.readAt),
        ),
      );
  }
}

/**
 * Mensagens em ordem cronológica. Sem cursor, devolve as mais recentes
 * (até `limit`); com `afterId` ou `since`, só as mais novas que o cursor
 * (polling leve).
 */
/**
 * No grupo, cada membro só vê o que chegou depois de entrar: mensagens
 * anteriores à entrada não são servidas — nem no histórico, nem como
 * última mensagem da lista, nem como não lidas. A cifra reforça isso no
 * aparelho (a chave do grupo só é entregue a quem já é membro).
 */
function groupJoinedAtFilter(conversationId: number, userId: number) {
  return sql`${chatMessages.createdAt} >= (SELECT ${chatConversationMembers.joinedAt} FROM ${chatConversationMembers} WHERE ${chatConversationMembers.conversationId} = ${conversationId} AND ${chatConversationMembers.userId} = ${userId})`;
}

/** Igual ao de cima, mas para consultas que varrem várias conversas. */
function groupJoinedAtFilterForRow(userId: number) {
  return sql`${chatMessages.createdAt} >= (SELECT ${chatConversationMembers.joinedAt} FROM ${chatConversationMembers} WHERE ${chatConversationMembers.conversationId} = ${chatMessages.conversationId} AND ${chatConversationMembers.userId} = ${userId})`;
}

export async function listMessages(
  conversationId: number,
  options: {
    afterId?: number | null;
    since?: Date | null;
    limit?: number;
    viewerId?: number;
  } = {},
): Promise<ChatMessageView[]> {
  await ensureCommunicationsSchema();
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  // Membro de grupo só recebe o que chegou depois de entrar.
  let joinedFilter = undefined;
  if (options.viewerId !== undefined) {
    const access = await getConversationForParticipant(conversationId, options.viewerId);
    if (access.ok && access.kind === "group") {
      joinedFilter = groupJoinedAtFilter(conversationId, options.viewerId);
    }
  }
  if (options.afterId || options.since) {
    const cursor = options.afterId
      ? gt(chatMessages.id, options.afterId)
      : gt(chatMessages.createdAt, options.since as Date);
    const rows = await db
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.conversationId, conversationId),
          cursor,
          joinedFilter,
        ),
      )
      .orderBy(asc(chatMessages.id))
      .limit(limit);
    return enrichMessages(rows, options.viewerId);
  }
  const rows = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.conversationId, conversationId), joinedFilter))
    .orderBy(desc(chatMessages.id))
    .limit(limit);
  return enrichMessages(rows.reverse(), options.viewerId);
}

type NewChatMessage = {
  body: string;
  kind: ChatMessageKind;
  stickerId?: string | null;
  attachmentId?: number | null;
  arrangementShareId?: number | null;
  /** Título da cópia do estudo, para a notificação. */
  arrangementTitle?: string;
  /**
   * Corpo cifrado no aparelho (base64 opaco). A notificação nunca leva o
   * conteúdo: para mensagem cifrada, o destinatário só vê "Nova mensagem".
   */
  encrypted?: boolean;
  /** Id do cliente (otimista), para o aparelho casar a confirmada. */
  clientId?: string | null;
  /**
   * Quem foi mencionado com @ (só em grupos; o aparelho extrai do texto
   * e o servidor valida que só membros do grupo são mencionados).
   */
  mentionedUserIds?: number[];
};

/**
 * Cria a mensagem e a notificação do destinatário na mesma transação:
 * mensagem, foto, vídeo e estudo sempre geram exatamente uma notificação,
 * nunca duplicada pelo polling.
 */
async function createChatMessageWithNotification(
  conversationId: number,
  senderId: number,
  input: NewChatMessage,
): Promise<ChatMessageView> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, senderId);
  if (!access.ok) throw new Error(access.error);
  // Direta: só a outra pessoa; grupo: todos os membros menos quem enviou.
  const recipientIds =
    access.kind === "group"
      ? access.memberIds.filter((id) => id !== senderId)
      : access.otherId !== null
        ? [access.otherId]
        : [];
  const groupName =
    access.kind === "group" ? (access.conversation.name ?? "Grupo") : null;
  // Menções com @: só em grupo, só membros, nunca o próprio remetente.
  // Qualquer id fora do grupo é descartado — o texto continua como foi
  // escrito, mas ninguém de fora é marcado nem notificado como mencionado.
  const mentionedIds =
    access.kind === "group" && Array.isArray(input.mentionedUserIds)
      ? [
          ...new Set(
            input.mentionedUserIds
              .map((id) => parsePositiveInt(id))
              .filter((id): id is number => id !== null),
          ),
        ]
          .filter((id) => id !== senderId && access.memberIds.includes(id))
          .slice(0, 50)
      : [];
  const [sender] = await db
    .select({
      firstName: users.firstName,
      lastName: users.lastName,
      stageName: users.stageName,
    })
    .from(users)
    .where(eq(users.id, senderId))
    .limit(1);
  const senderName = sender ? displayName(sender) : "Alguém do bloco";
  const notificationKind =
    input.kind === "photo"
      ? "foto"
      : input.kind === "video"
        ? "video"
        : input.kind === "arrangement"
          ? "estudo"
          : input.kind === "sticker"
            ? "figurinha"
            : "mensagem";
  // No grupo a notificação diz onde foi ("no grupo X"); na direta, como antes.
  const where = groupName ? ` no grupo “${groupName}”` : " para você";
  const notificationBody =
    parseVideoCallInvite(input.body)
      ? // Convite de chamada: o corpo é um JSON — a notificação leva o rótulo, nunca o JSON cru.
        `${senderName} iniciou uma chamada de vídeo${where}.`
      : input.encrypted === true
      ? // Cifrada: o servidor não sabe o conteúdo — nem a notificação leva.
        `${senderName} enviou uma mensagem${where}.`
      : input.kind === "photo"
        ? `${senderName} enviou uma foto${where}.`
        : input.kind === "video"
          ? `${senderName} enviou um vídeo${where}.`
          : input.kind === "audio"
            ? `${senderName} enviou uma mensagem de áudio${where}.`
            : input.kind === "arrangement"
              ? `${senderName} enviou o estudo “${input.arrangementTitle ?? input.body}”${where}.`
              : input.kind === "sticker"
                ? input.stickerId
                  ? `${senderName} enviou uma figurinha do bloco${where}.`
                  : `${senderName} enviou uma figurinha${where}.`
                : groupName
                  ? `${senderName}${where}: ${input.body.slice(0, 180)}`
                  : input.body.slice(0, 180);

  const message = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(chatMessages)
      .values({
        conversationId,
        senderId,
        body: input.body,
        encrypted: input.encrypted === true,
        encVersion: input.encrypted === true ? 2 : 1,
        clientId: input.clientId ?? null,
        kind: input.kind,
        stickerId: input.stickerId ?? null,
        attachmentId: input.attachmentId ?? null,
        arrangementShareId: input.arrangementShareId ?? null,
      })
      .returning();
    await tx
      .update(chatConversations)
      .set({ updatedAt: created.createdAt })
      .where(eq(chatConversations.id, conversationId));
    const [notification] = await tx
      .insert(notifications)
      .values({
        authorId: senderId,
        title: groupName ? `${senderName} · ${groupName}` : senderName,
        body: notificationBody,
        audienceType: "users",
        audienceLabel: groupName ? `Grupo ${groupName}` : "Conversa privada",
        kind: notificationKind,
        linkUrl: `/conversas?conversa=${conversationId}`,
        conversationId,
        messageId: created.id,
      })
      .returning({ id: notifications.id });
    if (mentionedIds.length > 0) {
      await tx
        .insert(chatMessageMentions)
        .values(
          mentionedIds.map((userId) => ({ messageId: created.id, userId })),
        )
        .onConflictDoNothing();
    }
    if (recipientIds.length > 0) {
      await tx.insert(notificationRecipients).values(
        recipientIds.map((userId) => ({
          notificationId: notification.id,
          userId,
        })),
      );
    }
    return created;
  });
  const [view] = await enrichMessages([message], senderId);
  return view;
}

export async function sendChatMessage(
  conversationId: number,
  senderId: number,
  body: string,
  options?: { encrypted?: boolean; clientId?: string | null; mentionedUserIds?: number[] },
): Promise<ChatMessageView> {
  return createChatMessageWithNotification(conversationId, senderId, {
    body,
    kind: "text",
    encrypted: options?.encrypted === true,
    clientId: options?.clientId ?? null,
    mentionedUserIds: options?.mentionedUserIds,
  });
}

export type SendStickerResult =
  | { ok: true; message: ChatMessageView }
  | { ok: false; status: 400 | 403 | 404; error: string };

/**
 * Envia uma figurinha do bloco. Só aceita id da lista oficial
 * (src/lib/stickers.ts): caminho arbitrário e URL externa nunca passam.
 * A privacidade é a mesma da mensagem: só os dois participantes veem.
 */
export async function sendChatSticker(
  conversationId: number,
  senderId: number,
  stickerId: string,
): Promise<SendStickerResult> {
  const sticker = bspStickerById(stickerId);
  if (!sticker) {
    return { ok: false, status: 400, error: "Escolha uma figurinha do bloco." };
  }
  const access = await getConversationForParticipant(conversationId, senderId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const message = await createChatMessageWithNotification(conversationId, senderId, {
    body: stickerDisplayText(sticker),
    kind: "sticker",
    stickerId: sticker.id,
  });
  return { ok: true, message };
}

export type DeleteMessageResult =
  | { ok: true; message: ChatMessageView; alreadyDeleted: boolean }
  | { ok: false; status: 403 | 404; error: string };

/**
 * Apaga a própria mensagem, para os dois lados da conversa.
 *
 * Só quem enviou apaga — o outro participante recebe 403, mesmo
 * adivinhando o id, e ninguém apaga mensagem de outra conversa: a
 * mensagem precisa pertencer à conversa informada. Não há como apagar
 * a conversa inteira por aqui: é sempre uma mensagem, por id.
 *
 * A linha vira aviso discreto (deleted_at): o texto some da visão, as
 * reações são removidas, o anexo (foto/vídeo/figurinha pessoal, com os
 * pedaços) e a cópia do estudo são apagados de verdade, então não dá
 * mais para baixar o arquivo nem abrir o arranjo pelo link antigo. A
 * mensagem apagada deixa de contar como não lida (read_at preenchido)
 * e a notificação que ela gerou é apagada de verdade — some da lista
 * de notificações e do sino, sem deixar "Mensagem apagada" no lugar.
 * Apagar de novo é idempotente: devolve o mesmo aviso, sem erro.
 */
export async function deleteChatMessage(
  conversationId: number,
  messageId: number,
  userId: number,
): Promise<DeleteMessageResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, userId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(
      and(eq(chatMessages.id, messageId), eq(chatMessages.conversationId, conversationId)),
    )
    .limit(1);
  if (!message) return { ok: false, status: 404, error: "Mensagem não encontrada." };
  if (message.senderId !== userId) {
    return { ok: false, status: 403, error: "Só quem enviou pode apagar a mensagem." };
  }
  if (message.deletedAt) {
    const [view] = await enrichMessages([message], userId);
    return { ok: true, message: view, alreadyDeleted: true };
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    // Reações somem junto com a mensagem.
    await tx
      .delete(chatMessageReactions)
      .where(eq(chatMessageReactions.messageId, messageId));
    // Menções com @ somem junto: ninguém fica marcado numa mensagem
    // que não existe mais.
    await tx
      .delete(chatMessageMentions)
      .where(eq(chatMessageMentions.messageId, messageId));
    // Anexo some de verdade: sem a linha, os pedaços caem em cascata e
    // o download passa a responder 404.
    if (message.attachmentId) {
      await tx
        .delete(chatAttachments)
        .where(eq(chatAttachments.id, message.attachmentId));
    }
    // Cópia do estudo some: abrir o arranjo antigo passa a dar 404.
    if (message.arrangementShareId) {
      await tx
        .delete(chatArrangementShares)
        .where(eq(chatArrangementShares.id, message.arrangementShareId));
    }
    // Aviso no lugar + fora da contagem de não lidas. O deliveryStatus
    // vai para 'read' junto com o read_at para os contadores e o
    // "Visto" não ficarem presos numa mensagem que não existe mais; o
    // cliente não mostra checks nem "Visto" no aviso apagado.
    await tx
      .update(chatMessages)
      .set({ deletedAt: now, readAt: now, deliveryStatus: "read" })
      .where(eq(chatMessages.id, messageId));
    // Notificação da mensagem: some de vez — apaga a notificação e os
    // destinatários caem em cascata (notification_recipients tem
    // ON DELETE CASCADE), então ela não aparece mais na lista nem no
    // sino, nem como "Mensagem apagada". Se não houver notificação
    // ligada à mensagem, nada muda.
    const linked = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.messageId, messageId));
    if (linked.length > 0) {
      await tx
        .delete(notifications)
        .where(
          inArray(
            notifications.id,
            linked.map((row) => row.id),
          ),
        );
    }
  });
  const [updated] = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.id, messageId))
    .limit(1);
  const [view] = await enrichMessages([updated], userId);
  return { ok: true, message: view, alreadyDeleted: false };
}

/**
 * Limpa as notificações antigas que ficaram com o corpo
 * "Mensagem apagada" (do comportamento anterior, que só marcava como
 * lida e trocava o corpo em vez de apagar).
 *
 * Só apaga notificações que cumprem tudo isso ao mesmo tempo:
 * - corpo exatamente "Mensagem apagada";
 * - ligadas a uma mensagem (message_id não nulo);
 * - a mensagem não existe mais como mensagem viva: ou foi apagada
 *   (deleted_at preenchido) ou nem existe mais no banco (por exemplo,
 *   a conversa foi removida junto com um usuário temporário).
 *
 * Não toca em avisos da administração (message_id nulo) nem em
 * notificações de mensagens que existem e não foram apagadas. Os
 * destinatários caem em cascata com a notificação. Idempotente: rodar
 * de novo não apaga nada além do que já foi limpo.
 */
export async function cleanupDeletedMessageNotifications(): Promise<{
  deleted: number;
}> {
  await ensureCommunicationsSchema();
  const stale = await db
    .select({ id: notifications.id })
    .from(notifications)
    .leftJoin(chatMessages, eq(chatMessages.id, notifications.messageId))
    .where(
      and(
        eq(notifications.body, "Mensagem apagada"),
        isNotNull(notifications.messageId),
        or(isNull(chatMessages.id), isNotNull(chatMessages.deletedAt)),
      ),
    );
  if (stale.length === 0) return { deleted: 0 };
  await db.delete(notifications).where(
    inArray(
      notifications.id,
      stale.map((row) => row.id),
    ),
  );
  return { deleted: stale.length };
}

// ---------------------------------------------------------------------------
// Reações com emojis
// ---------------------------------------------------------------------------

/** Emoji único (com modificadores/ZWJ), sem texto disfarçado. */
export function cleanReactionEmoji(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const emoji = value.trim();
  // Reação personalizada do bloco: "sticker:<id>" só da lista oficial.
  if (emoji.startsWith("sticker:")) {
    return isBspStickerId(emoji.slice("sticker:".length)) ? emoji : null;
  }
  if (emoji.length < 1 || emoji.length > 16) return null;
  if (/[A-Za-z0-9\s]/.test(emoji)) return null;
  return /\p{Extended_Pictographic}/u.test(emoji) ? emoji : null;
}

/** Nome legível de uma reação, para título/aria-label ("tridente do bloco"). */
export function reactionLabel(emoji: string): string {
  const sticker = parseStickerReaction(emoji);
  if (sticker) return `${sticker.name} (figurinha do bloco)`;
  return emoji;
}

export type ToggleReactionResult =
  | { ok: true; reactions: ChatReactionView[]; reacted: boolean }
  | { ok: false; status: 400 | 403 | 404; error: string };

/** Alterna a reação da pessoa: tocar de novo no mesmo emoji tira. */
export async function toggleMessageReaction(
  conversationId: number,
  messageId: number,
  userId: number,
  emoji: string,
): Promise<ToggleReactionResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, userId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  if (!cleanReactionEmoji(emoji)) {
    return { ok: false, status: 400, error: "Escolha uma reação válida." };
  }
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(
      and(eq(chatMessages.id, messageId), eq(chatMessages.conversationId, conversationId)),
    )
    .limit(1);
  if (!message) return { ok: false, status: 404, error: "Mensagem não encontrada." };
  if (message.deletedAt) {
    return { ok: false, status: 404, error: "Mensagem apagada." };
  }

  const deleted = await db
    .delete(chatMessageReactions)
    .where(
      and(
        eq(chatMessageReactions.messageId, messageId),
        eq(chatMessageReactions.userId, userId),
        eq(chatMessageReactions.emoji, emoji),
      ),
    )
    .returning({ messageId: chatMessageReactions.messageId });
  let reacted = false;
  if (deleted.length === 0) {
    await db
      .insert(chatMessageReactions)
      .values({ messageId, userId, emoji })
      .onConflictDoNothing();
    reacted = true;
  }
  const [view] = await enrichMessages([message], userId);
  return { ok: true, reactions: view.reactions, reacted };
}

// ---------------------------------------------------------------------------
// Fotos e vídeos (anexos em pedaços, só para os participantes)
// ---------------------------------------------------------------------------

export type AttachmentInitInput = {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  caption: string | null;
  /**
   * "sticker": figurinha pessoal/importada — só GIF, PNG, JPG e WebP,
   * no máximo 3 MB, e vira mensagem de figurinha (não foto). Sem isso,
   * o comportamento antigo de foto/vídeo não muda.
   */
  purpose?: "media" | "sticker";
  /**
   * Pedaços já cifrados no aparelho (AES-GCM): sizeBytes é o tamanho
   * cifrado e a legenda (caption) já vem cifrada. O servidor não confere
   * a assinatura do arquivo — só o aparelho confere, antes de cifrar.
   */
  encrypted?: boolean;
};

export type AttachmentInitResult =
  | {
      ok: true;
      attachmentId: number;
      kind: "photo" | "video" | "sticker" | "audio";
      chunkSize: number;
      chunkCount: number;
    }
  | { ok: false; status: number; error: string };

function attachmentKindForMime(
  mimeType: string,
  purpose: "media" | "sticker",
): "photo" | "video" | "sticker" | "audio" | null {
  const base = normalizeMimeType(mimeType);
  if (purpose === "sticker") {
    return (CHAT_STICKER_MIME_TYPES as readonly string[]).includes(base) ? "sticker" : null;
  }
  if ((CHAT_PHOTO_MIME_TYPES as readonly string[]).includes(base)) return "photo";
  if ((CHAT_VIDEO_MIME_TYPES as readonly string[]).includes(base)) return "video";
  if ((CHAT_AUDIO_MIME_TYPES as readonly string[]).includes(base)) return "audio";
  return null;
}

export async function initChatAttachment(
  conversationId: number,
  uploaderId: number,
  input: AttachmentInitInput,
): Promise<AttachmentInitResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(conversationId, uploaderId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const purpose = input.purpose === "sticker" ? "sticker" : "media";
  // Pedaços já cifrados no aparelho: o servidor guarda bytes opacos.
  const encrypted = input.encrypted === true;
  // Normaliza o MIME declarado ("audio/webm;codecs=opus" → "audio/webm"):
  // o navegador inclui os codecs, e o que fica guardado é o tipo base.
  const mimeType = normalizeMimeType(input.mimeType);
  const kind = attachmentKindForMime(mimeType, purpose);
  if (!kind) {
    return {
      ok: false,
      status: 400,
      error:
        purpose === "sticker"
          ? "Formato não aceito como figurinha. Use GIF, PNG, JPG ou WebP."
          : "Formato não aceito. Envie foto JPG, PNG, WebP ou GIF, vídeo MP4, WebM, MOV ou 3GP, ou áudio WebM, MP4, Ogg, M4A, 3GP, WAV, MP3, FLAC ou AAC.",
    };
  }
  const maxBytes =
    kind === "sticker"
      ? CHAT_STICKER_MAX_BYTES
      : kind === "photo"
        ? CHAT_PHOTO_MAX_BYTES
        : kind === "audio"
          ? CHAT_AUDIO_MAX_BYTES
          : CHAT_VIDEO_MAX_BYTES;
  // Cifrado cresce ~28 bytes (IV + tag GCM): folga para não recusar um
  // arquivo que, claro, estava dentro do limite.
  const sizeLimit = encrypted ? maxBytes + 64 : maxBytes;
  if (
    !Number.isSafeInteger(input.sizeBytes) ||
    input.sizeBytes < 1 ||
    input.sizeBytes > sizeLimit
  ) {
    return {
      ok: false,
      status: 400,
      error:
        kind === "sticker"
          ? "A figurinha pode ter no máximo 3 MB."
          : kind === "photo"
            ? "A foto pode ter no máximo 8 MB."
            : kind === "audio"
              ? "O áudio pode ter no máximo 5 MB."
              : "O vídeo pode ter no máximo 15 MB.",
    };
  }
  const fileName =
    input.fileName.trim().slice(0, 160) ||
    (kind === "sticker"
      ? "figurinha"
      : kind === "photo"
        ? "foto"
        : kind === "audio"
          ? "áudio"
          : "video");
  // Legenda cifrada já vem opaca do aparelho (não passa pelo cleanText);
  // legenda legível continua com o limite de 500 caracteres.
  const caption = encrypted
    ? typeof input.caption === "string" && input.caption.length > 0
      ? input.caption.slice(0, 20000)
      : null
    : input.caption
      ? cleanText(input.caption, 500)
      : null;
  if (!encrypted && input.caption && !caption) {
    return { ok: false, status: 400, error: "A legenda pode ter no máximo 500 caracteres." };
  }
  // Limpeza oportunista de envios abandonados há mais de um dia.
  await db.execute(
    sql`DELETE FROM chat_attachments WHERE status = 'pending' AND created_at < NOW() - INTERVAL '1 day'`,
  );
  const chunkCount = Math.ceil(input.sizeBytes / CHAT_ATTACHMENT_CHUNK_BYTES);
  const [created] = await db
    .insert(chatAttachments)
    .values({
      conversationId,
      uploaderId,
      kind,
      mimeType,
      fileName,
      sizeBytes: input.sizeBytes,
      chunkCount,
      caption,
      encrypted,
    })
    .returning({ id: chatAttachments.id });
  return {
    ok: true,
    attachmentId: created.id,
    kind,
    chunkSize: CHAT_ATTACHMENT_CHUNK_BYTES,
    chunkCount,
  };
}

async function getPendingAttachmentForUploader(attachmentId: number, uploaderId: number) {
  const [attachment] = await db
    .select()
    .from(chatAttachments)
    .where(eq(chatAttachments.id, attachmentId))
    .limit(1);
  if (!attachment) return { ok: false as const, status: 404, error: "Anexo não encontrado." };
  if (attachment.uploaderId !== uploaderId) {
    return { ok: false as const, status: 403, error: "Este anexo não é seu." };
  }
  if (attachment.status !== "pending") {
    return { ok: false as const, status: 409, error: "Este anexo já foi enviado." };
  }
  return { ok: true as const, attachment };
}

export async function uploadChatAttachmentChunk(
  attachmentId: number,
  uploaderId: number,
  chunkIndex: number,
  bytes: Buffer,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const found = await getPendingAttachmentForUploader(attachmentId, uploaderId);
  if (!found.ok) return found;
  const { attachment } = found;
  if (
    !Number.isSafeInteger(chunkIndex) ||
    chunkIndex < 0 ||
    chunkIndex >= attachment.chunkCount
  ) {
    return { ok: false, status: 400, error: "Pedaço do arquivo inválido." };
  }
  const expected =
    chunkIndex === attachment.chunkCount - 1
      ? attachment.sizeBytes - CHAT_ATTACHMENT_CHUNK_BYTES * (attachment.chunkCount - 1)
      : CHAT_ATTACHMENT_CHUNK_BYTES;
  if (bytes.length !== expected) {
    return { ok: false, status: 400, error: "Pedaço do arquivo com tamanho inesperado." };
  }
  await db
    .insert(chatAttachmentChunks)
    .values({ attachmentId, chunkIndex, data: bytes.toString("base64") })
    .onConflictDoUpdate({
      target: [chatAttachmentChunks.attachmentId, chatAttachmentChunks.chunkIndex],
      set: { data: bytes.toString("base64") },
    });
  return { ok: true };
}

/** Confere a assinatura do arquivo, não só o tipo declarado. */
function magicMatchesMime(mimeType: string, head: Buffer): boolean {
  const ascii = (start: number, length: number) =>
    head.subarray(start, start + length).toString("ascii");
  // O MIME pode vir com parâmetros ("audio/webm;codecs=opus"): vale o tipo base.
  switch (normalizeMimeType(mimeType)) {
    case "image/jpeg":
      return head[0] === 0xff && head[1] === 0xd8;
    case "image/png":
      return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "image/gif":
      return ascii(0, 4) === "GIF8";
    case "video/webm":
    case "video/x-matroska":
      return head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    case "video/mp4":
    case "video/quicktime":
    case "video/3gpp":
      return ascii(4, 4) === "ftyp";
    case "audio/webm":
      return head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    case "audio/mp4":
    case "audio/3gpp":
    case "audio/3gpp2":
    case "audio/x-m4a":
      return ascii(4, 4) === "ftyp";
    case "audio/ogg":
      return ascii(0, 4) === "OggS";
    case "audio/wav":
    case "audio/x-wav":
      return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE";
    case "audio/mpeg":
      // MP3: ID3 ou sincronia de quadro (bits de "layer" != 00, que é
      // reservado no MP3 — é o que distingue do quadro ADTS do AAC).
      return ascii(0, 3) === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0x00);
    case "audio/flac":
      return ascii(0, 4) === "fLaC";
    case "audio/aac":
      // AAC puro (ADTS): sincronia 0xFFF no início do quadro.
      return head[0] === 0xff && (head[1] & 0xf6) === 0xf0;
    default:
      return false;
  }
}

export type CompleteAttachmentResult =
  | { ok: true; message: ChatMessageView }
  | { ok: false; status: number; error: string };

export async function completeChatAttachment(
  attachmentId: number,
  uploaderId: number,
): Promise<CompleteAttachmentResult> {
  await ensureCommunicationsSchema();
  const found = await getPendingAttachmentForUploader(attachmentId, uploaderId);
  if (!found.ok) return found;
  const { attachment } = found;
  const chunks = await db
    .select()
    .from(chatAttachmentChunks)
    .where(eq(chatAttachmentChunks.attachmentId, attachmentId))
    .orderBy(asc(chatAttachmentChunks.chunkIndex));
  if (chunks.length !== attachment.chunkCount) {
    return { ok: false, status: 400, error: "O envio ficou incompleto. Tente de novo." };
  }
  let total = 0;
  for (const chunk of chunks) total += Buffer.from(chunk.data, "base64").length;
  if (total !== attachment.sizeBytes) {
    return { ok: false, status: 400, error: "O arquivo chegou incompleto. Tente de novo." };
  }
  // Cifrado no aparelho: o servidor não confere a assinatura do arquivo
  // (só bytes opacos chegam aqui) — o aparelho já conferiu antes de cifrar.
  if (!attachment.encrypted) {
    const head = Buffer.from(chunks[0].data, "base64").subarray(0, 16);
    if (!magicMatchesMime(attachment.mimeType, head)) {
      return {
        ok: false,
        status: 400,
        error: "O conteúdo do arquivo não combina com o formato declarado.",
      };
    }
  }
  // Figurinha pessoal: o arquivo vai INTEIRO (a animação do GIF/WebP é
  // preservada byte a byte) e a mensagem é de figurinha, não de foto.
  // A assinatura do arquivo já foi conferida acima (magicMatchesMime).
  const kind: ChatMessageKind =
    attachment.kind === "video"
      ? "video"
      : attachment.kind === "sticker"
        ? "sticker"
        : attachment.kind === "audio"
          ? "audio"
          : "photo";
  // Legenda cifrada viaja sozinha no corpo (sem prefixo), para o aparelho
  // conseguir decifrar o corpo inteiro; sem legenda, rótulo genérico.
  const encryptedBody = attachment.encrypted && attachment.caption ? attachment.caption : null;
  const body =
    encryptedBody ??
    (kind === "sticker"
      ? attachment.caption
        ? `Figurinha: ${attachment.caption}`
        : "Figurinha"
      : (attachment.caption ??
        (kind === "photo" ? "Foto" : kind === "video" ? "Vídeo" : "Áudio")));
  const message = await createChatMessageWithNotification(
    attachment.conversationId,
    uploaderId,
    { body, kind, attachmentId: attachment.id, encrypted: encryptedBody !== null },
  );
  await db
    .update(chatAttachments)
    .set({ status: "ready", messageId: message.id })
    .where(eq(chatAttachments.id, attachment.id));
  const [view] = await enrichMessages(
    [
      {
        id: message.id,
        conversationId: attachment.conversationId,
        senderId: uploaderId,
        body,
        encrypted: encryptedBody !== null,
        encVersion: encryptedBody !== null ? 2 : 1,
        clientId: null,
        kind,
        stickerId: null,
        attachmentId: attachment.id,
        arrangementShareId: null,
        createdAt: new Date(message.createdAt),
        readAt: null,
        deliveryStatus: "sent",
        deliveredAt: null,
        deletedAt: null,
      },
    ],
    uploaderId,
  );
  return { ok: true, message: view };
}

export type AttachmentDownload =
  | {
      ok: true;
      bytes: Buffer;
      mimeType: string;
      fileName: string;
      kind: "photo" | "video" | "sticker";
      /** true = bytes cifrados no aparelho (o cliente decifra). */
      encrypted: boolean;
    }
  | { ok: false; status: number; error: string };

/** Arquivo somente para os dois participantes da conversa. */
export async function getChatAttachmentForParticipant(
  attachmentId: number,
  userId: number,
): Promise<AttachmentDownload> {
  await ensureCommunicationsSchema();
  const [attachment] = await db
    .select()
    .from(chatAttachments)
    .where(eq(chatAttachments.id, attachmentId))
    .limit(1);
  if (!attachment || attachment.status !== "ready") {
    return { ok: false, status: 404, error: "Arquivo não encontrado." };
  }
  // Defesa em profundidade: mesmo que o anexo ainda existisse, a
  // mensagem apagada não libera mais o download.
  const [linkedMessage] = await db
    .select({ deletedAt: chatMessages.deletedAt })
    .from(chatMessages)
    .where(
      or(
        eq(chatMessages.attachmentId, attachmentId),
        eq(chatMessages.id, attachment.messageId ?? -1),
      ),
    )
    .limit(1);
  if (linkedMessage?.deletedAt) {
    return { ok: false, status: 404, error: "Arquivo não encontrado." };
  }
  const access = await getConversationForParticipant(attachment.conversationId, userId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const chunks = await db
    .select()
    .from(chatAttachmentChunks)
    .where(eq(chatAttachmentChunks.attachmentId, attachmentId))
    .orderBy(asc(chatAttachmentChunks.chunkIndex));
  const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.data, "base64")));
  return {
    ok: true,
    bytes,
    mimeType: attachment.mimeType,
    fileName: attachment.fileName,
    kind:
      attachment.kind === "video" ? "video" : attachment.kind === "sticker" ? "sticker" : "photo",
    encrypted: attachment.encrypted === true,
  };
}

// ---------------------------------------------------------------------------
// Sincronização de figurinhas pessoais entre aparelhos (caixa de correio)
// ---------------------------------------------------------------------------

export type StickerSyncItemInput = {
  syncKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  animated: boolean;
  source: "importada" | "criada";
  createdAtMs: number;
  /** base64 dos bytes originais (animação preservada byte a byte). */
  data: string;
};

export type StickerSyncStatus = {
  hasPackage: boolean;
  packageId: string | null;
  stickerCount: number;
  totalBytes: number;
  createdAt: string | null;
  expiresAt: string | null;
  sourceDeviceId: string | null;
  /** O pacote foi enviado por este aparelho (não há nada novo para puxar). */
  fromThisDevice: boolean;
};

/** Apaga pacotes expirados (do usuário e, de carona, de todo mundo). */
async function cleanupExpiredStickerSyncPackages(): Promise<void> {
  await db.execute(
    sql`DELETE FROM sticker_sync_packages WHERE expires_at < NOW() OR status = 'claimed'`,
  );
}

function isStickerSyncMime(mimeType: string): boolean {
  return (CHAT_STICKER_MIME_TYPES as readonly string[]).includes(normalizeMimeType(mimeType));
}

function validSyncKey(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Valida um item do pacote (tipo, tamanho, assinatura e base64 íntegro). */
function validateSyncItem(raw: unknown): StickerSyncItemInput | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (!validSyncKey(item.syncKey)) return null;
  const name = typeof item.name === "string" ? item.name.trim().slice(0, 60) : "";
  if (!name) return null;
  if (typeof item.mimeType !== "string" || !isStickerSyncMime(item.mimeType)) return null;
  if (
    !Number.isSafeInteger(item.sizeBytes) ||
    (item.sizeBytes as number) < 1 ||
    (item.sizeBytes as number) > CHAT_STICKER_MAX_BYTES
  )
    return null;
  if (typeof item.data !== "string" || item.data.length < 1) return null;
  let bytes: Buffer;
  try {
    bytes = Buffer.from(item.data, "base64");
  } catch {
    return null;
  }
  if (bytes.length !== (item.sizeBytes as number)) return null;
  if (!magicMatchesMime(item.mimeType, bytes.subarray(0, 16))) return null;
  if (!Number.isSafeInteger(item.createdAtMs) || (item.createdAtMs as number) < 0) return null;
  return {
    syncKey: item.syncKey as string,
    name,
    mimeType: normalizeMimeType(item.mimeType),
    sizeBytes: item.sizeBytes as number,
    animated: item.animated === true,
    source: item.source === "criada" ? "criada" : "importada",
    createdAtMs: item.createdAtMs as number,
    data: item.data,
  };
}

/** Estado da caixa de correio: há pacote esperando este usuário? */
export async function getStickerSyncStatus(
  userId: number,
  deviceId: string,
): Promise<StickerSyncStatus> {
  await ensureCommunicationsSchema();
  await cleanupExpiredStickerSyncPackages();
  const [pkg] = await db
    .select()
    .from(stickerSyncPackages)
    .where(eq(stickerSyncPackages.userId, userId))
    .orderBy(desc(stickerSyncPackages.createdAt))
    .limit(1);
  if (!pkg) {
    return {
      hasPackage: false,
      packageId: null,
      stickerCount: 0,
      totalBytes: 0,
      createdAt: null,
      expiresAt: null,
      sourceDeviceId: null,
      fromThisDevice: false,
    };
  }
  return {
    hasPackage: true,
    packageId: pkg.id,
    stickerCount: pkg.stickerCount,
    totalBytes: pkg.totalBytes,
    createdAt: pkg.createdAt.toISOString(),
    expiresAt: pkg.expiresAt.toISOString(),
    sourceDeviceId: pkg.sourceDeviceId,
    fromThisDevice: pkg.sourceDeviceId === deviceId,
  };
}

/**
 * Envia a coleção deste aparelho para a caixa de correio: substitui
 * qualquer pacote anterior ainda não baixado e expira em 7 dias.
 */
export async function uploadStickerSyncPackage(
  userId: number,
  input: { sourceDeviceId: string; items: unknown },
): Promise<
  | { ok: true; packageId: string; stickerCount: number; totalBytes: number; expiresAt: string }
  | { ok: false; status: number; error: string }
> {
  await ensureCommunicationsSchema();
  await cleanupExpiredStickerSyncPackages();
  const sourceDeviceId =
    typeof input.sourceDeviceId === "string" && input.sourceDeviceId.trim()
      ? input.sourceDeviceId.trim().slice(0, 80)
      : null;
  if (!sourceDeviceId) {
    return { ok: false, status: 400, error: "Não consegui identificar este aparelho." };
  }
  if (!Array.isArray(input.items) || input.items.length < 1) {
    return { ok: false, status: 400, error: "Você ainda não tem figurinhas para sincronizar." };
  }
  if (input.items.length > STICKER_SYNC_MAX_ITEMS) {
    return {
      ok: false,
      status: 400,
      error: `O pacote pode ter no máximo ${STICKER_SYNC_MAX_ITEMS} figurinhas.`,
    };
  }
  const items: StickerSyncItemInput[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const raw of input.items) {
    const item = validateSyncItem(raw);
    if (!item) {
      return {
        ok: false,
        status: 400,
        error: "Uma figurinha do pacote está inválida. Tente de novo.",
      };
    }
    if (seen.has(item.syncKey)) continue; // mesma figurinha duas vezes: manda uma só
    seen.add(item.syncKey);
    totalBytes += item.sizeBytes;
    items.push(item);
  }
  if (totalBytes > STICKER_SYNC_MAX_TOTAL_BYTES) {
    return {
      ok: false,
      status: 400,
      error: "O pacote pode ter no máximo 20 MB no total. Apague algumas figurinhas e tente de novo.",
    };
  }
  const packageId = randomUUID();
  const expiresAt = new Date(Date.now() + STICKER_SYNC_TTL_DAYS * 86400_000);
  await db.transaction(async (tx) => {
    await tx
      .delete(stickerSyncPackages)
      .where(eq(stickerSyncPackages.userId, userId));
    await tx.insert(stickerSyncPackages).values({
      id: packageId,
      userId,
      sourceDeviceId,
      stickerCount: items.length,
      totalBytes,
      status: "ready",
      expiresAt,
    });
    await tx.insert(stickerSyncItems).values(
      items.map((item) => ({
        packageId,
        syncKey: item.syncKey,
        name: item.name,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        animated: item.animated,
        source: item.source,
        createdAtMs: item.createdAtMs,
        data: item.data,
      })),
    );
  });
  return {
    ok: true,
    packageId,
    stickerCount: items.length,
    totalBytes,
    expiresAt: expiresAt.toISOString(),
  };
}

/** Baixa o pacote esperando (só o dono; não apaga — a confirmação apaga). */
export async function downloadStickerSyncPackage(
  userId: number,
): Promise<
  | { ok: true; package: { packageId: string; items: StickerSyncItemInput[]; expiresAt: string } }
  | { ok: false; status: number; error: string }
> {
  await ensureCommunicationsSchema();
  await cleanupExpiredStickerSyncPackages();
  const [pkg] = await db
    .select()
    .from(stickerSyncPackages)
    .where(eq(stickerSyncPackages.userId, userId))
    .orderBy(desc(stickerSyncPackages.createdAt))
    .limit(1);
  if (!pkg) {
    return { ok: false, status: 404, error: "Nenhuma figurinha esperando para sincronizar." };
  }
  const rows = await db
    .select()
    .from(stickerSyncItems)
    .where(eq(stickerSyncItems.packageId, pkg.id))
    .orderBy(asc(stickerSyncItems.createdAtMs));
  return {
    ok: true,
    package: {
      packageId: pkg.id,
      expiresAt: pkg.expiresAt.toISOString(),
      items: rows.map((row) => ({
        syncKey: row.syncKey,
        name: row.name,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        animated: row.animated,
        source: row.source === "criada" ? ("criada" as const) : ("importada" as const),
        createdAtMs: row.createdAtMs,
        data: row.data,
      })),
    },
  };
}

/**
 * Confirma que o outro aparelho baixou e guardou o pacote: a caixa de
 * correio é esvaziada na hora, sem deixar cópia da coleção no servidor.
 */
export async function confirmStickerSyncPackage(
  userId: number,
  packageId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const [pkg] = await db
    .select()
    .from(stickerSyncPackages)
    .where(eq(stickerSyncPackages.id, packageId))
    .limit(1);
  if (!pkg) return { ok: true }; // já apagado/expirado: nada a confirmar
  if (pkg.userId !== userId) {
    return { ok: false, status: 403, error: "Esse pacote não é seu." };
  }
  await db.delete(stickerSyncPackages).where(eq(stickerSyncPackages.id, packageId));
  return { ok: true };
}

/** Cancela o envio: apaga o pacote antes de qualquer aparelho baixar. */
export async function cancelStickerSyncPackage(
  userId: number,
): Promise<{ ok: true; cancelled: boolean }> {
  await ensureCommunicationsSchema();
  await cleanupExpiredStickerSyncPackages();
  const deleted = await db
    .delete(stickerSyncPackages)
    .where(eq(stickerSyncPackages.userId, userId))
    .returning({ id: stickerSyncPackages.id });
  return { ok: true, cancelled: deleted.length > 0 };
}

// ---------------------------------------------------------------------------
// Estudos/arranjos compartilhados (cópia do momento do envio)
// ---------------------------------------------------------------------------

export type ShareArrangementResult =
  | { ok: true; conversationId: number; message: ChatMessageView }
  | { ok: false; status: number; error: string };

async function createArrangementShareMessage(input: {
  conversationId: number;
  senderId: number;
  recipientId: number;
  title: string;
  bpm: number;
  arrangement: SongArrangement;
  note: string | null;
  sourceCompositionId: number | null;
  /** Recado cifrado no aparelho (o arranjo em si é um artefato do estúdio). */
  encrypted?: boolean;
}): Promise<ChatMessageView> {
  await ensureCommunicationsSchema();
  const [share] = await db
    .insert(chatArrangementShares)
    .values({
      conversationId: input.conversationId,
      senderId: input.senderId,
      recipientId: input.recipientId,
      sourceCompositionId: input.sourceCompositionId,
      title: input.title,
      bpm: input.bpm,
      arrangement: input.arrangement,
    })
    .returning({ id: chatArrangementShares.id });
  return createChatMessageWithNotification(input.conversationId, input.senderId, {
    body: input.note ?? `Estudo: ${input.title}`,
    kind: "arrangement",
    arrangementShareId: share.id,
    arrangementTitle: input.title,
    encrypted: input.encrypted === true,
  });
}

function cleanArrangementInput(raw: unknown): SongArrangement | null {
  if (!raw || typeof raw !== "object") return null;
  const sections = (raw as { sections?: unknown }).sections;
  if (!Array.isArray(sections) || sections.length < 1 || sections.length > 32) return null;
  return normalizeSongArrangement(raw);
}

/** Envia o estudo atual do estúdio para uma pessoa escolhida. */
export async function shareArrangementToPerson(input: {
  sender: CurrentUser;
  recipientId: number;
  title: unknown;
  bpm: unknown;
  arrangement: unknown;
  note: unknown;
  /** Recado já cifrado no aparelho (base64 opaco); sem ele, texto claro. */
  encryptedNote?: unknown;
}): Promise<ShareArrangementResult> {
  await ensureCommunicationsSchema();
  if (input.recipientId === input.sender.id) {
    return { ok: false, status: 400, error: "Escolha outra pessoa para receber o estudo." };
  }
  const recipient = await getPerson(input.recipientId);
  if (!recipient) return { ok: false, status: 404, error: "Pessoa não encontrada." };
  // Direção do envio de estudos (decisão do Felipe, 2026-12-15): admin manda
  // para qualquer pessoa; quem não é admin só manda para os administradores,
  // para dar ideias que eles repassam (ou não) para o bloco.
  if (!isAdmin(input.sender) && !isMusicAdmin({ memberId: recipient.memberId, email: null })) {
    return { ok: false, status: 403, error: "Estudos só podem ser enviados para os administradores. Mande sua ideia para um deles e eles repassam para o bloco se fizer sentido." };
  }
  const title = cleanText(input.title, 100);
  if (!title) return { ok: false, status: 400, error: "Dê um nome para o estudo." };
  const bpm =
    typeof input.bpm === "number" && Number.isFinite(input.bpm)
      ? Math.round(input.bpm)
      : 92;
  if (bpm < 40 || bpm > 220) {
    return { ok: false, status: 400, error: "O andamento deve estar entre 40 e 220 BPM." };
  }
  const arrangement = cleanArrangementInput(input.arrangement);
  if (!arrangement) {
    return { ok: false, status: 400, error: "O estudo precisa conter ao menos uma parte." };
  }
  const encryptedNote =
    typeof input.encryptedNote === "string" && input.encryptedNote.length > 0
      ? input.encryptedNote
      : null;
  const note = encryptedNote ?? (input.note ? cleanText(input.note, 500) : null);
  if (!encryptedNote && input.note && !note) {
    return { ok: false, status: 400, error: "O recado pode ter no máximo 500 caracteres." };
  }
  const conversation = await getOrCreateConversation(input.sender.id, input.recipientId);
  const message = await createArrangementShareMessage({
    conversationId: conversation.id,
    senderId: input.sender.id,
    recipientId: input.recipientId,
    title,
    bpm,
    arrangement,
    note,
    sourceCompositionId: null,
    encrypted: encryptedNote !== null,
  });
  return { ok: true, conversationId: conversation.id, message };
}

/** Anexa um arranjo salvo próprio a partir da conversa. */
export async function shareSavedCompositionInConversation(input: {
  conversationId: number;
  sender: CurrentUser;
  compositionId: number;
  note: unknown;
  /** Recado já cifrado no aparelho (base64 opaco); sem ele, texto claro. */
  encryptedNote?: string | null;
}): Promise<ShareArrangementResult> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(input.conversationId, input.sender.id);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  // Estudos são cópias privadas para uma pessoa só; no grupo não há
  // destinatário único para a cópia — fica para uma próxima versão.
  if (access.kind === "group") {
    return {
      ok: false,
      status: 400,
      error: "Estudos só podem ser enviados numa conversa privada.",
    };
  }
  const [composition] = await db
    .select()
    .from(musicCompositions)
    .where(eq(musicCompositions.id, input.compositionId))
    .limit(1);
  if (!composition) return { ok: false, status: 404, error: "Arranjo salvo não encontrado." };
  if (composition.createdBy !== input.sender.memberId) {
    return {
      ok: false,
      status: 403,
      error: "Você só pode enviar estudos salvos por você.",
    };
  }
  // Mesma direção do envio de estudos: quem não é admin só manda para um
  // administrador (o outro lado desta conversa privada).
  if (!isAdmin(input.sender)) {
    const other = access.otherId === null ? null : await getPerson(access.otherId);
    if (!other || !isMusicAdmin({ memberId: other.memberId, email: null })) {
      return { ok: false, status: 403, error: "Estudos só podem ser enviados para os administradores. Mande sua ideia para um deles e eles repassam para o bloco se fizer sentido." };
    }
  }
  const encryptedNote =
    typeof input.encryptedNote === "string" && input.encryptedNote.length > 0
      ? input.encryptedNote
      : null;
  const note = encryptedNote ?? (input.note ? cleanText(input.note, 500) : null);
  if (!encryptedNote && input.note && !note) {
    return { ok: false, status: 400, error: "O recado pode ter no máximo 500 caracteres." };
  }
  const message = await createArrangementShareMessage({
    conversationId: input.conversationId,
    senderId: input.sender.id,
    recipientId: access.otherId,
    title: composition.title,
    bpm: composition.bpm,
    arrangement: normalizeSongArrangement(composition.arrangement),
    note,
    sourceCompositionId: composition.id,
    encrypted: encryptedNote !== null,
  });
  return { ok: true, conversationId: input.conversationId, message };
}

export type ArrangementShareView = {
  shareId: number;
  conversationId: number;
  title: string;
  bpm: number;
  arrangement: SongArrangement;
  sender: PublicPerson | null;
  recipient: PublicPerson | null;
  createdAt: string;
};

/** Abre o estudo somente para remetente e destinatário. */
export async function getArrangementShareForParticipant(
  shareId: number,
  userId: number,
): Promise<
  | { ok: true; share: ArrangementShareView }
  | { ok: false; status: number; error: string }
> {
  await ensureCommunicationsSchema();
  const [share] = await db
    .select()
    .from(chatArrangementShares)
    .where(eq(chatArrangementShares.id, shareId))
    .limit(1);
  if (!share) return { ok: false, status: 404, error: "Estudo não encontrado." };
  if (share.senderId !== userId && share.recipientId !== userId) {
    return { ok: false, status: 403, error: "Este estudo não foi enviado para você." };
  }
  // Defesa em profundidade: a mensagem apagada não reabre o estudo,
  // mesmo que a cópia ainda existisse.
  const [linkedMessage] = await db
    .select({ deletedAt: chatMessages.deletedAt })
    .from(chatMessages)
    .where(eq(chatMessages.arrangementShareId, shareId))
    .limit(1);
  if (linkedMessage?.deletedAt) {
    return { ok: false, status: 404, error: "Estudo não encontrado." };
  }
  const [sender, recipient] = await Promise.all([
    getPerson(share.senderId),
    getPerson(share.recipientId),
  ]);
  return {
    ok: true,
    share: {
      shareId: share.id,
      conversationId: share.conversationId,
      title: share.title,
      bpm: share.bpm,
      arrangement: normalizeSongArrangement(share.arrangement),
      sender,
      recipient,
      createdAt: share.createdAt.toISOString(),
    },
  };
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
  options: { kind?: NotificationKind; linkUrl?: string | null } = {},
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
        kind: options.kind ?? "aviso",
        linkUrl: options.linkUrl ?? null,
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

export type NotificationKind =
  | "aviso"
  | "mensagem"
  | "foto"
  | "video"
  | "estudo"
  | "figurinha";

export type NotificationView = {
  id: number;
  title: string;
  body: string;
  audienceLabel: string;
  authorName: string | null;
  author: PublicPerson | null;
  kind: NotificationKind;
  linkUrl: string | null;
  conversationId: number | null;
  messageId: number | null;
  createdAt: string;
  readAt: string | null;
};

function notificationKind(value: string): NotificationKind {
  return value === "mensagem" ||
    value === "foto" ||
    value === "video" ||
    value === "estudo" ||
    value === "figurinha"
    ? value
    : "aviso";
}

/** Notificações da própria pessoa (somente as dela), mais recentes primeiro.
 *
 * Mensagens de conversa NÃO entram aqui: texto, foto, vídeo, figurinha
 * e áudio chegam na janelinha do canto inferior direito (ChatPopups),
 * não na lista nem no sino. A exceção é o ESTUDO compartilhado no
 * chat: o sino é o lugar dos estudos (filtro "Estudos", selo "Estudo",
 * botão "Abrir no estúdio"), e sem a exceção o estudo enviado pela
 * conversa criava a notificação mas o sino nunca a mostrava — o corte
 * era conversation_id, e toda notificação de conversa tem um. O estudo
 * do painel do admin já aparecia (sem conversation_id); com a exceção,
 * o estudo aparece no sino pelos dois caminhos, uma só notificação por
 * envio, sem duplicar nada. */
export async function listMyNotifications(
  userId: number,
  options: { limit?: number; since?: Date | null } = {},
): Promise<{ notifications: NotificationView[]; unreadCount: number }> {
  await ensureCommunicationsSchema();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  // Sem mensagens de conversa: só avisos e notificações fora do chat.
  // Exceção: estudo compartilhado no chat (kind "estudo" com
  // conversation_id) ENTRA no sino — ver o comentário acima.
  const conditions = [
    eq(notificationRecipients.userId, userId),
    or(
      isNull(notifications.conversationId),
      eq(notifications.kind, "estudo"),
    ),
  ];
  if (options.since) conditions.push(gt(notifications.createdAt, options.since));

  const [rows, unread] = await Promise.all([
    db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        audienceLabel: notifications.audienceLabel,
        kind: notifications.kind,
        linkUrl: notifications.linkUrl,
        conversationId: notifications.conversationId,
        messageId: notifications.messageId,
        createdAt: notifications.createdAt,
        readAt: notificationRecipients.readAt,
        authorId: users.id,
        authorMemberId: users.memberId,
        authorFirstName: users.firstName,
        authorLastName: users.lastName,
        authorStageName: users.stageName,
        authorCategory: users.category,
        authorInstrument: users.instrument,
        authorSilhouette: users.silhouette,
        authorBodyPhotoType: users.bodyPhotoType,
        authorHasBody: sql<boolean>`(${users.photoBody} is not null)`.as("author_has_body"),
        authorHasPortrait: sql<boolean>`(${users.photoPortrait} is not null)`.as(
          "author_has_portrait",
        ),
        authorPhotoVersion: users.photoVersion,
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
      .innerJoin(
        notifications,
        eq(notifications.id, notificationRecipients.notificationId),
      )
      .where(
        and(
          eq(notificationRecipients.userId, userId),
          isNull(notificationRecipients.readAt),
          // O sino conta só o que a lista mostra: sem mensagens de
          // conversa — com a mesma exceção do estudo (ver acima).
          or(
            isNull(notifications.conversationId),
            eq(notifications.kind, "estudo"),
          ),
        ),
      ),
  ]);

  return {
    notifications: rows.map((row) => {
      const author: PublicPerson | null =
        row.authorId && row.authorMemberId && row.authorFirstName
          ? toPublicPerson({
              id: row.authorId,
              memberId: row.authorMemberId,
              firstName: row.authorFirstName,
              lastName: row.authorLastName ?? "",
              stageName: row.authorStageName,
              category: row.authorCategory ?? "atual",
              instrument: row.authorInstrument,
              silhouette: row.authorSilhouette ?? "m",
              bodyPhotoType: row.authorBodyPhotoType ?? "full",
              hasBody: Boolean(row.authorHasBody),
              hasPortrait: Boolean(row.authorHasPortrait),
              photoVersion: row.authorPhotoVersion ?? 0,
            })
          : null;
      return {
        id: row.id,
        title: row.title,
        body: row.body,
        audienceLabel: row.audienceLabel,
        authorName: author?.displayName ?? null,
        author,
        kind: notificationKind(row.kind),
        linkUrl: row.linkUrl,
        conversationId: row.conversationId,
        messageId: row.messageId,
        createdAt: row.createdAt.toISOString(),
        readAt: row.readAt ? row.readAt.toISOString() : null,
      };
    }),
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
    .where(eq(notifications.kind, "aviso"))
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

// ---------------------------------------------------------------------------
// Criptografia de ponta a ponta: chaves públicas, envelopes e pedidos
// ---------------------------------------------------------------------------
//
// O servidor aqui é só um quadro de avisos: guarda chaves PÚBLICAS (ECDH
// P-256, JWK), envelopes opacos (a chave da conversa cifrada para um
// aparelho) e pedidos de chave. Nada disso permite ler nenhuma mensagem:
// a privada de cada aparelho nunca sai dele (só viaja dentro do backup,
// cifrada com a senha da pessoa).
//
// Regras de acesso: chave pública de outra pessoa só é visível para quem
// já tem uma conversa com ela; envelope só é criado por participante da
// conversa e só para participante (o outro lado ou o próprio usuário, em
// outro aparelho); pedido de chave idem. O servidor nunca aceita chave
// privada nem conteúdo legível por aqui.

export type DeviceKeyView = {
  deviceId: string;
  publicKeyJwk: string;
};

/** JWK de chave pública ECDH P-256, ou null se não for válida. */
export function cleanPublicKeyJwk(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 10 || value.length > 4000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const jwk = parsed as Record<string, unknown>;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256") return null;
  if (typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  if (jwk.x.length < 10 || jwk.y.length < 10) return null;
  return value;
}

function cleanDeviceId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (id.length < 1 || id.length > 200) return null;
  return id;
}

function cleanEnvelope(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 10 || value.length > 8000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const envelope = parsed as Record<string, unknown>;
  if (envelope.v !== 1) return null;
  if (typeof envelope.senderDeviceId !== "string") return null;
  if (!envelope.senderPublicJwk || typeof envelope.senderPublicJwk !== "object") return null;
  if (typeof envelope.salt !== "string" || typeof envelope.iv !== "string") return null;
  if (typeof envelope.data !== "string") return null;
  return value;
}

/**
 * Registra (ou atualiza) a chave pública deste aparelho. Só a pública
 * viaja: a privada fica no IndexedDB do aparelho.
 */
export async function registerDeviceKey(
  userId: number,
  deviceId: string,
  publicKeyJwk: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const cleanId = cleanDeviceId(deviceId);
  const cleanJwk = cleanPublicKeyJwk(publicKeyJwk);
  if (!cleanId) return { ok: false, status: 400, error: "Identificador do aparelho inválido." };
  if (!cleanJwk) return { ok: false, status: 400, error: "Chave pública inválida." };
  await db
    .insert(chatDeviceKeys)
    .values({ userId, deviceId: cleanId, publicKeyJwk: cleanJwk })
    .onConflictDoUpdate({
      target: [chatDeviceKeys.userId, chatDeviceKeys.deviceId],
      set: { publicKeyJwk: cleanJwk, lastSeenAt: new Date() },
    });
  return { ok: true };
}

/** Chaves públicas de um usuário (as minhas, ou as de quem conversa comigo). */
export async function listDeviceKeysForUser(
  requesterId: number,
  userId: number,
): Promise<DeviceKeyView[]> {
  await ensureCommunicationsSchema();
  if (requesterId !== userId) {
    const [shared] = await db
      .select({ id: chatConversations.id })
      .from(chatConversations)
      .where(
        or(
          and(
            eq(chatConversations.userLowId, Math.min(requesterId, userId)),
            eq(chatConversations.userHighId, Math.max(requesterId, userId)),
          ),
        ),
      )
      .limit(1);
    if (!shared) return [];
  }
  const rows = await db
    .select()
    .from(chatDeviceKeys)
    .where(eq(chatDeviceKeys.userId, userId))
    .orderBy(desc(chatDeviceKeys.lastSeenAt));
  return rows.map((row) => ({ deviceId: row.deviceId, publicKeyJwk: row.publicKeyJwk }));
}

export type AccountBackupMeta = {
  exists: boolean;
  sizeBytes: number | null;
  updatedAtMs: number | null;
};

/**
 * Backup cifrado da conta (sincronização entre aparelhos): o conteúdo é
 * um arquivo opaco — o servidor guarda e devolve sem abrir. Só o dono
 * da conta lê e escreve o próprio backup.
 */
export async function getAccountBackupMeta(
  userId: number,
): Promise<AccountBackupMeta> {
  await ensureCommunicationsSchema();
  const [row] = await db
    .select()
    .from(chatAccountBackups)
    .where(eq(chatAccountBackups.userId, userId))
    .limit(1);
  if (!row) return { exists: false, sizeBytes: null, updatedAtMs: null };
  return {
    exists: true,
    sizeBytes: row.sizeBytes,
    updatedAtMs: row.updatedAt.getTime(),
  };
}

export async function getAccountBackupContent(userId: number): Promise<string | null> {
  await ensureCommunicationsSchema();
  const [row] = await db
    .select({ content: chatAccountBackups.content })
    .from(chatAccountBackups)
    .where(eq(chatAccountBackups.userId, userId))
    .limit(1);
  return row?.content ?? null;
}

export async function saveAccountBackup(
  userId: number,
  content: string,
): Promise<{ sizeBytes: number; updatedAtMs: number }> {
  await ensureCommunicationsSchema();
  const sizeBytes = Buffer.byteLength(content, "utf8");
  const now = new Date();
  await db
    .insert(chatAccountBackups)
    .values({ userId, content, sizeBytes, updatedAt: now })
    .onConflictDoUpdate({
      target: [chatAccountBackups.userId],
      set: { content, sizeBytes, updatedAt: now },
    });
  return { sizeBytes, updatedAtMs: now.getTime() };
}

export async function deleteAccountBackup(userId: number): Promise<void> {
  await ensureCommunicationsSchema();
  await db
    .delete(chatAccountBackups)
    .where(eq(chatAccountBackups.userId, userId));
}

export type KeyEnvelopeView = {
  id: number;
  conversationId: number;
  recipientDeviceId: string;
  senderDeviceId: string;
  envelope: string;
  createdAt: string;
};

/** Envelopes endereçados a este aparelho (para abrir a chave da conversa). */
export async function listEnvelopesForDevice(
  userId: number,
  deviceId: string,
  conversationId?: number | null,
): Promise<KeyEnvelopeView[]> {
  await ensureCommunicationsSchema();
  const cleanId = cleanDeviceId(deviceId);
  if (!cleanId) return [];
  const rows = await db
    .select()
    .from(chatKeyEnvelopes)
    .where(
      and(
        eq(chatKeyEnvelopes.recipientUserId, userId),
        eq(chatKeyEnvelopes.recipientDeviceId, cleanId),
        conversationId ? eq(chatKeyEnvelopes.conversationId, conversationId) : undefined,
      ),
    )
    .orderBy(desc(chatKeyEnvelopes.createdAt));
  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversationId,
    recipientDeviceId: row.recipientDeviceId,
    senderDeviceId: row.senderDeviceId,
    envelope: row.envelope,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Guarda o envelope da chave de uma conversa para um aparelho de
 * destino (o outro lado, ou outro aparelho meu). Só participantes criam.
 */
export async function upsertKeyEnvelope(input: {
  senderId: number;
  conversationId: number;
  recipientUserId: number;
  recipientDeviceId: string;
  envelope: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(input.conversationId, input.senderId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  // O envelope só vai para quem participa: a outra pessoa (direta),
  // qualquer membro (grupo) ou os meus outros aparelhos.
  const recipientOk =
    input.recipientUserId === input.senderId ||
    (access.kind === "group"
      ? access.memberIds.includes(input.recipientUserId)
      : input.recipientUserId === access.otherId);
  if (!recipientOk) {
    return { ok: false, status: 403, error: "O destinatário não participa desta conversa." };
  }
  const cleanId = cleanDeviceId(input.recipientDeviceId);
  const cleanEnv = cleanEnvelope(input.envelope);
  if (!cleanId) return { ok: false, status: 400, error: "Aparelho de destino inválido." };
  if (!cleanEnv) return { ok: false, status: 400, error: "Envelope inválido." };
  const senderDeviceId = cleanDeviceId(
    (JSON.parse(cleanEnv) as { senderDeviceId?: unknown }).senderDeviceId,
  );
  if (!senderDeviceId) return { ok: false, status: 400, error: "Envelope inválido." };
  await db
    .insert(chatKeyEnvelopes)
    .values({
      conversationId: input.conversationId,
      recipientUserId: input.recipientUserId,
      recipientDeviceId: cleanId,
      senderDeviceId,
      envelope: cleanEnv,
    })
    .onConflictDoUpdate({
      target: [
        chatKeyEnvelopes.conversationId,
        chatKeyEnvelopes.recipientUserId,
        chatKeyEnvelopes.recipientDeviceId,
      ],
      set: { senderDeviceId, envelope: cleanEnv, createdAt: new Date() },
    });
  return { ok: true };
}

export type KeyRequestView = {
  id: number;
  conversationId: number;
  requesterUserId: number;
  requesterDeviceId: string;
  requesterPublicKeyJwk: string;
  createdAt: string;
};

/** Um aparelho pede a chave de uma conversa que não consegue abrir. */
export async function createKeyRequest(input: {
  requesterId: number;
  conversationId: number;
  requesterDeviceId: string;
  requesterPublicKeyJwk: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const access = await getConversationForParticipant(input.conversationId, input.requesterId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  const cleanId = cleanDeviceId(input.requesterDeviceId);
  const cleanJwk = cleanPublicKeyJwk(input.requesterPublicKeyJwk);
  if (!cleanId) return { ok: false, status: 400, error: "Identificador do aparelho inválido." };
  if (!cleanJwk) return { ok: false, status: 400, error: "Chave pública inválida." };
  await db
    .insert(chatKeyRequests)
    .values({
      conversationId: input.conversationId,
      requesterUserId: input.requesterId,
      requesterDeviceId: cleanId,
      requesterPublicKeyJwk: cleanJwk,
    })
    .onConflictDoNothing({
      target: [chatKeyRequests.conversationId, chatKeyRequests.requesterDeviceId],
    });
  return { ok: true };
}

/**
 * Pedidos de chave nas minhas conversas.
 *
 * Inclui os pedidos feitos pelos MEUS outros aparelhos (mesma conta,
 * outro aparelho): é assim que o resgate automático funciona — abro
 * Conversas num aparelho novo, ele pede a chave, e o meu aparelho
 * antigo responde sozinho, em segundo plano, sem eu precisar aprovar
 * nada nem restaurar backup. Também inclui os pedidos do outro lado
 * (ou de outro membro do grupo), como antes: quem participa da
 * conversa pode pedir a chave dela. Quem NÃO participa nunca vê nem
 * cria pedidos aqui: a lista só cobre conversas em que eu participo.
 */
export async function listKeyRequestsForUser(userId: number): Promise<KeyRequestView[]> {
  await ensureCommunicationsSchema();
  const rows = await db
    .select()
    .from(chatKeyRequests)
    .innerJoin(
      chatConversations,
      eq(chatConversations.id, chatKeyRequests.conversationId),
    )
    .where(
      or(
        eq(chatConversations.userLowId, userId),
        eq(chatConversations.userHighId, userId),
        sql`EXISTS (SELECT 1 FROM ${chatConversationMembers} WHERE ${chatConversationMembers.conversationId} = ${chatConversations.id} AND ${chatConversationMembers.userId} = ${userId})`,
      ),
    )
    .orderBy(asc(chatKeyRequests.createdAt));
  return rows.map(({ chat_key_requests: row }) => ({
    id: row.id,
    conversationId: row.conversationId,
    requesterUserId: row.requesterUserId,
    requesterDeviceId: row.requesterDeviceId,
    requesterPublicKeyJwk: row.requesterPublicKeyJwk,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** Apaga o pedido depois de responder com o envelope (ou ao desistir). */
export async function deleteKeyRequest(
  userId: number,
  requestId: number,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureCommunicationsSchema();
  const [row] = await db
    .select()
    .from(chatKeyRequests)
    .where(eq(chatKeyRequests.id, requestId))
    .limit(1);
  if (!row) return { ok: false, status: 404, error: "Pedido não encontrado." };
  const access = await getConversationForParticipant(row.conversationId, userId);
  if (!access.ok) return { ok: false, status: access.status, error: access.error };
  await db.delete(chatKeyRequests).where(eq(chatKeyRequests.id, requestId));
  return { ok: true };
}
