import { sql } from "drizzle-orm";
import {
  bigint,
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
    cpf: text("cpf"),
    rg: text("rg"),
    country: text("country"), // BR por omissão (cadastros antigos)
    documentId: text("document_id"), // documento principal fora do Brasil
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
    approvalStatus: text("approval_status").notNull().default("aprovado"), // pendente | aprovado | recusado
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

// Financeiro da Oficina BSP — matrículas e cobranças. O status do aluno
// (Ativo/Suspenso) é derivado das cobranças em src/lib/oficina-financeiro.ts:
// Suspenso quando há cobrança vencida (vencimento passado e não paga).
export const oficinaEnrollments = pgTable("oficina_enrollments", {
  id: serial("id").primaryKey(),
  memberId: text("member_id").notNull().unique().references(() => users.memberId, { onDelete: "cascade" }),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  createdBy: text("created_by").notNull(), // memberId do admin que matriculou
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const oficinaCharges = pgTable(
  "oficina_charges",
  {
    id: serial("id").primaryKey(),
    memberId: text("member_id").notNull().references(() => users.memberId, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("mensalidade"), // matricula | mensalidade | outro
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(),
    dueDate: text("due_date").notNull(), // YYYY-MM-DD
    status: text("status").notNull().default("pendente"), // pendente | pago | cancelado
    paidAt: timestamp("paid_at"),
    paidMethod: text("paid_method"), // pix | boleto | cartao | dinheiro | outro
    paidReference: text("paid_reference"), // txid / comprovante
    origem: text("origem").notNull().default("manual"), // manual | automatica
    referenciaMes: text("referencia_mes"), // YYYY-MM da cobrança automática
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("oficina_charges_member_idx").on(t.memberId),
    // No máximo uma cobrança automática por aluno/mês (o manual não entra).
    uniqueIndex("oficina_charges_auto_mes_idx")
      .on(t.memberId, t.referenciaMes)
      .where(sql`origem = 'automatica' AND referencia_mes IS NOT NULL`),
  ],
);

// Cobrança mensal padrão da Oficina BSP (migração 0014): uma única linha
// (id = 1) com valor, dia do mês, tipo e descrição. Todo mês, no dia
// configurado (ou depois, quando alguém abrir a Oficina), o site gera a
// cobrança para cada aluno matriculado até aquele dia — ver
// src/lib/oficina-cobranca-padrao.ts. A suspensão continua pausada
// (COBRANCA_ATIVA=false); gerar a cobrança não suspende ninguém.
export const oficinaCobrancaPadrao = pgTable("oficina_cobranca_padrao", {
  id: integer("id").primaryKey(), // sempre 1: configuração única
  amountCents: integer("amount_cents").notNull().default(15000),
  dueDay: integer("due_day").notNull().default(10), // 1 a 28
  kind: text("kind").notNull().default("mensalidade"), // mensalidade | matricula | outro
  descriptionTemplate: text("description_template")
    .notNull()
    .default("Mensalidade — {mes}/{ano}"),
  ativa: boolean("ativa").notNull().default(true),
  updatedBy: text("updated_by"), // memberId do admin que salvou por último
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Pagadores lembrados na conciliação por extrato da Oficina BSP:
// cada linha liga um pagador (nome como aparece no extrato) a um aluno.
// 1 pagador → N alunos e N pagadores → 1 aluno são várias linhas.
export const oficinaPayerAliases = pgTable(
  "oficina_payer_aliases",
  {
    id: serial("id").primaryKey(),
    memberId: text("member_id").notNull().references(() => users.memberId, { onDelete: "cascade" }),
    payerName: text("payer_name").notNull(),
    payerKey: text("payer_key").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("oficina_payer_aliases_payer_key_member_idx").on(t.payerKey, t.memberId),
    index("oficina_payer_aliases_payer_key_idx").on(t.payerKey),
  ],
);

// Portal Financeiro do bloco (migração drizzle/0015) — compras do bloco
// e a parte de cada integrante numa compra. A parte vence na data da
// compra (não há vencimento próprio por parte): parte pendente cuja compra
// tem data anterior a hoje está vencida — ver o cálculo em
// src/lib/portal-financeiro.ts.
export const blocoCompras = pgTable(
  "bloco_compras",
  {
    id: serial("id").primaryKey(),
    descricao: text("descricao").notNull(),
    valorTotalCents: integer("valor_total_cents").notNull(),
    data: text("data").notNull(), // YYYY-MM-DD, data da compra
    categoria: text("categoria").notNull().default("outro"), // instrumento | figurino | transporte | evento | manutencao | outro
    comprovante: text("comprovante"), // URL ou referência do comprovante
    imagem: text("imagem"), // data URL base64 da foto do item (migração 0017)
    local: text("local"), // onde foi feita (loja/local)
    motivo: text("motivo"), // motivo da compra
    criadoPor: text("criado_por").notNull(), // memberId do admin que lançou
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
  },
  (t) => [index("bloco_compras_data_idx").on(t.data)],
);

export const blocoCompraDistribuicoes = pgTable(
  "bloco_compra_distribuicoes",
  {
    id: serial("id").primaryKey(),
    compraId: integer("compra_id")
      .notNull()
      .references(() => blocoCompras.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => users.memberId, { onDelete: "cascade" }),
    valorCents: integer("valor_cents").notNull(),
    status: text("status").notNull().default("pendente"), // pendente | pago
    pagoEm: timestamp("pago_em"),
    baixaId: text("baixa_id"), // txid / comprovante da baixa
  },
  (t) => [
    uniqueIndex("bloco_compra_distribuicoes_compra_member_idx").on(t.compraId, t.memberId),
    index("bloco_compra_distribuicoes_compra_idx").on(t.compraId),
    index("bloco_compra_distribuicoes_member_idx").on(t.memberId),
  ],
);

// Recibos do Portal Financeiro (migração drizzle/0016, Fase 2): um
// comprovante recebido (upload ou WhatsApp) que entra na fila como
// "pendente" para conferir. Só a confirmação manual dá baixa — nunca
// automática. O arquivo vai em arquivo_data como data URL base64, o
// mesmo padrão das fotos de perfil. Imagem não tem OCR: os campos são
// preenchidos à mão pelo admin olhando a prévia; PDF com texto legível
// tem o texto em texto_extraido e os campos em campos_extraidos.
export const blocoRecibos = pgTable(
  "bloco_recibos",
  {
    id: serial("id").primaryKey(),
    origem: text("origem").notNull().default("upload"), // upload | whatsapp
    status: text("status").notNull().default("pendente"), // pendente | confirmado | ja-baixado | descartado
    memberId: text("member_id").references(() => users.memberId, { onDelete: "set null" }),
    pagadorNome: text("pagador_nome"),
    valorCents: integer("valor_cents"),
    data: text("data"), // YYYY-MM-DD do pagamento
    referencia: text("referencia"), // txid / nº do comprovante
    alvoTipo: text("alvo_tipo"), // oficina | compra
    alvoId: integer("alvo_id"),
    arquivoNome: text("arquivo_nome").notNull(),
    arquivoTipo: text("arquivo_tipo").notNull(),
    arquivoData: text("arquivo_data").notNull(), // data URL base64
    textoExtraido: text("texto_extraido"),
    camposExtraidos: jsonb("campos_extraidos").$type<Record<string, unknown> | null>(),
    observacao: text("observacao"),
    criadoPor: text("criado_por").notNull(),
    criadoEm: timestamp("criado_em").notNull().defaultNow(),
    confirmadoPor: text("confirmado_por"),
    confirmadoEm: timestamp("confirmado_em"),
  },
  (t) => [
    index("bloco_recibos_status_idx").on(t.status),
    index("bloco_recibos_member_idx").on(t.memberId),
    index("bloco_recibos_data_idx").on(t.data),
  ],
);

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
 *
 * Grupos (kind = 'group') usam a mesma tabela: o par fica NULL e os
 * membros vivem em chat_conversation_members; o nome e a foto do grupo
 * ficam aqui. Conversas diretas continuam com o par preenchido.
 */
export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: serial("id").primaryKey(),
    userLowId: integer("user_low_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    userHighId: integer("user_high_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    /** 'direct' (duas pessoas) ou 'group' (várias pessoas). */
    kind: text("kind").notNull().default("direct"),
    /** Nome do grupo (só kind = 'group'). */
    name: text("name"),
    /** Foto do grupo em data URL (só kind = 'group', até ~300 KB). */
    photoData: text("photo_data"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_conversations_pair_idx").on(t.userLowId, t.userHighId),
    check(
      "chat_conversations_pair_order_check",
      sql`(${t.kind} = 'group') OR (${t.userLowId} IS NOT NULL AND ${t.userHighId} IS NOT NULL AND ${t.userLowId} < ${t.userHighId})`,
    ),
    index("chat_conversations_low_updated_idx").on(t.userLowId, t.updatedAt),
    index("chat_conversations_high_updated_idx").on(t.userHighId, t.updatedAt),
  ],
);

/** Membros de um grupo: quem participa e quem administra o grupo. */
export const chatConversationMembers = pgTable(
  "chat_conversation_members",
  {
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 'admin' (criou o grupo, ou foi promovido) ou 'member'. */
    role: text("role").notNull().default("member"),
    joinedAt: timestamp("joined_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_conversation_members_pk").on(t.conversationId, t.userId),
    index("chat_conversation_members_user_idx").on(t.userId),
  ],
);

/**
 * Leituras por pessoa em grupos: numa conversa direta o read_at da
 * mensagem basta (só há um leitor); no grupo cada membro tem a sua
 * linha aqui — é o que alimenta o "Visto por" e a contagem de não lidas.
 */
export const chatMessageReads = pgTable(
  "chat_message_reads",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_message_reads_pk").on(t.messageId, t.userId),
    index("chat_message_reads_user_idx").on(t.userId),
  ],
);

/**
 * Menções com @ em grupos: quem foi mencionado em cada mensagem.
 * Metadado (não é conteúdo): o servidor valida que só membros do grupo
 * são mencionados e as linhas somem junto com a mensagem (cascade).
 * Mensagens antigas não têm linhas aqui — é como não ter menção.
 */
export const chatMessageMentions = pgTable(
  "chat_message_mentions",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId] }),
    index("chat_message_mentions_user_idx").on(t.userId),
  ],
);

/**
 * Chamadas de vídeo (Jitsi Meet gratuito): só metadados — em qual conversa,
 * qual sala e quem começou. O áudio e o vídeo nunca passam pelo servidor do
 * bloco: vão para a sala do Jitsi, que faz o papel de central. A sala é
 * `bsp-<conversa>-<24 hex aleatórios>` (sufixo sorteado no servidor, só
 * devolvido a quem participa da conversa). A chamada acaba quando o último
 * participante sai (ended_at) ou sozinha após 2 min sem "estou aqui".
 */
export const chatVideoCalls = pgTable(
  "chat_video_calls",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    room: text("room").notNull(),
    startedByUserId: integer("started_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    endedAt: timestamp("ended_at"),
  },
  (t) => [
    uniqueIndex("chat_video_calls_room_idx").on(t.room),
    index("chat_video_calls_conversation_idx").on(t.conversationId, t.startedAt),
  ],
);

/** Quem está dentro da chamada agora (o "estou aqui" atualiza lastSeenAt). */
export const chatVideoCallParticipants = pgTable(
  "chat_video_call_participants",
  {
    callId: integer("call_id")
      .notNull()
      .references(() => chatVideoCalls.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.callId, t.userId] }),
    index("chat_video_call_participants_user_idx").on(t.userId),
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
    // Cifrada de ponta a ponta (AES-GCM, v2): o corpo é base64 opaco
    // (IV + cifrado) e o servidor não consegue ler. Mensagens antigas
    // (v1, encrypted=false) continuam legíveis como antes.
    encrypted: boolean("encrypted").notNull().default(false),
    encVersion: integer("enc_version").notNull().default(1),
    // Id do cliente (otimista), para o aparelho reconhecer a mensagem
    // confirmada sem confundir texto claro com texto cifrado.
    clientId: text("client_id"),
    // text | photo | video | arrangement (aditivo; mensagens antigas = text)
    kind: text("kind").notNull().default("text"),
    // Slug da figurinha oficial (só quando kind === "sticker"); null no resto.
    stickerId: text("sticker_id"),
    attachmentId: integer("attachment_id"),
    arrangementShareId: integer("arrangement_share_id"),
    // 'sent' saiu do aparelho, 'delivered' chegou ao outro lado, 'read' lida.
    deliveryStatus: text("delivery_status").notNull().default("sent"),
    deliveredAt: timestamp("delivered_at"),
    // Apagada pelo remetente: a linha vira aviso discreto e o conteúdo,
    // a mídia e o arranjo somem para os dois lados (nunca é apagada de
    // verdade, para a ordem da conversa e o polling não quebrarem).
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    readAt: timestamp("read_at"),
  },
  (t) => [
    // Legível (v1): 1..2000 caracteres. Cifrada (v2): base64 de IV +
    // cifrado, até 20000 caracteres (o texto claro continua 1..2000).
    check(
      "chat_messages_body_length_check_v2",
      sql`(${t.encrypted} = false AND char_length(btrim(${t.body})) BETWEEN 1 AND 2000) OR (${t.encrypted} = true AND char_length(btrim(${t.body})) BETWEEN 1 AND 20000)`,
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
    // aviso | mensagem | foto | video | estudo (aditivo; antigos = aviso)
    kind: text("kind").notNull().default("aviso"),
    linkUrl: text("link_url"),
    conversationId: integer("conversation_id"),
    messageId: integer("message_id"),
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

/** Reação com emoji a uma mensagem; uma por pessoa/emoji/mensagem. */
export const chatMessageReactions = pgTable(
  "chat_message_reactions",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId, t.emoji] }),
    index("chat_message_reactions_message_idx").on(t.messageId),
  ],
);

/**
 * Foto/vídeo de uma conversa. O arquivo fica em partes base64 no banco
 * (mesmo espírito das fotos de perfil e samples), enviado em pedaços
 * para não esbarrar no limite de corpo da requisição do servidor
 * publicado. Só os participantes da conversa acessam.
 */
export const chatAttachments = pgTable(
  "chat_attachments",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    uploaderId: integer("uploader_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: integer("message_id").references(() => chatMessages.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").notNull(), // photo | video
    mimeType: text("mime_type").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    chunkCount: integer("chunk_count").notNull(),
    caption: text("caption"),
    // Pedaços cifrados (AES-GCM) no aparelho: o servidor guarda bytes
    // opacos e não consegue ver a foto, o vídeo nem a figurinha.
    encrypted: boolean("encrypted").notNull().default(false),
    status: text("status").notNull().default("pending"), // pending | ready
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("chat_attachments_conversation_idx").on(t.conversationId)],
);

export const chatAttachmentChunks = pgTable(
  "chat_attachment_chunks",
  {
    attachmentId: integer("attachment_id")
      .notNull()
      .references(() => chatAttachments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    data: text("data").notNull(), // base64 do pedaço
  },
  (t) => [primaryKey({ columns: [t.attachmentId, t.chunkIndex] })],
);

/**
 * Estudo/arranjo enviado numa conversa: cópia (snapshot) do arranjo no
 * momento do envio, para o destinatário ver exatamente o que foi enviado
 * mesmo se o autor editar ou excluir o original depois.
 */
export const chatArrangementShares = pgTable(
  "chat_arrangement_shares",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    senderId: integer("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipientId: integer("recipient_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceCompositionId: integer("source_composition_id"),
    title: text("title").notNull(),
    bpm: integer("bpm").notNull().default(92),
    arrangement: jsonb("arrangement").$type<unknown>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("chat_arrangement_shares_conversation_idx").on(t.conversationId)],
);

/**
 * Sincronização de figurinhas pessoais entre aparelhos do mesmo usuário:
 * CAIXA DE CORREIO TEMPORÁRIA, não biblioteca do servidor.
 *
 * O pacote vive no servidor só até o outro aparelho baixar e confirmar
 * (ou até expirar, 7 dias) — depois é apagado. Não há cópia permanente
 * da coleção no servidor: a biblioteca continua no IndexedDB de cada
 * aparelho. Um pacote por usuário (o envio novo substitui o anterior
 * ainda não baixado).
 */
export const stickerSyncPackages = pgTable(
  "sticker_sync_packages",
  {
    id: text("id").primaryKey(), // uuid gerado no servidor
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceDeviceId: text("source_device_id").notNull(),
    stickerCount: integer("sticker_count").notNull(),
    totalBytes: integer("total_bytes").notNull(),
    status: text("status").notNull().default("ready"), // ready | claimed
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    index("sticker_sync_packages_user_idx").on(t.userId),
    index("sticker_sync_packages_expires_idx").on(t.expiresAt),
  ],
);

export const stickerSyncItems = pgTable(
  "sticker_sync_items",
  {
    packageId: text("package_id")
      .notNull()
      .references(() => stickerSyncPackages.id, { onDelete: "cascade" }),
    syncKey: text("sync_key").notNull(), // SHA-256 dos bytes: identidade da figurinha
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    animated: boolean("animated").notNull().default(false),
    source: text("source").notNull().default("importada"), // importada | criada
    createdAtMs: bigint("created_at_ms", { mode: "number" }).notNull(),
    data: text("data").notNull(), // base64 dos bytes originais (animação intacta)
  },
  (t) => [primaryKey({ columns: [t.packageId, t.syncKey] })],
);

// ---------------------------------------------------------------------------
// Criptografia de ponta a ponta do chat (2026-12-07)
// ---------------------------------------------------------------------------

/**
 * Chave pública de identidade de um aparelho (ECDH P-256, JWK). A chave
 * privada correspondente NUNCA vem para o servidor: fica no IndexedDB do
 * aparelho (e só viaja dentro do backup, cifrada com a senha da pessoa).
 * O servidor só guarda a pública, para os outros aparelhos poderem
 * cifrar envelopes de chave de conversa para este aparelho.
 */
export const chatDeviceKeys = pgTable(
  "chat_device_keys",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    publicKeyJwk: text("public_key_jwk").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.deviceId] }),
    index("chat_device_keys_user_idx").on(t.userId),
  ],
);

/**
 * Envelope da chave de uma conversa, endereçado a um aparelho: a chave
 * simétrica da conversa cifrada com o segredo ECDH entre quem envia e o
 * aparelho de destino. Conteúdo opaco para o servidor — um envelope por
 * aparelho de destino por conversa (o mais recente vale).
 */
export const chatKeyEnvelopes = pgTable(
  "chat_key_envelopes",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    recipientUserId: integer("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipientDeviceId: text("recipient_device_id").notNull(),
    senderDeviceId: text("sender_device_id").notNull(),
    envelope: text("envelope").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_key_envelopes_recipient_idx").on(
      t.conversationId,
      t.recipientUserId,
      t.recipientDeviceId,
    ),
    index("chat_key_envelopes_recipient_user_idx").on(
      t.recipientUserId,
      t.recipientDeviceId,
    ),
  ],
);

/**
 * Backup cifrado do chat, sincronizado pela conta: UM arquivo opaco por
 * usuário (o mesmo formato do backup local — JSON cifrado com a senha
 * que só a pessoa conhece), com o tamanho e a data do último envio.
 * O servidor nunca vê a senha nem o conteúdo: sem a senha, o arquivo
 * não abre. Só a versão mais recente é guardada.
 */
export const chatAccountBackups = pgTable("chat_account_backups", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Pedido de chave: um aparelho que recebeu mensagens cifradas sem ter a
 * chave da conversa pede aqui; o aparelho da outra pessoa (que tem a
 * chave) responde criando o envelope e apagando o pedido.
 */
export const chatKeyRequests = pgTable(
  "chat_key_requests",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    requesterUserId: integer("requester_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requesterDeviceId: text("requester_device_id").notNull(),
    requesterPublicKeyJwk: text("requester_public_key_jwk").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_key_requests_device_idx").on(
      t.conversationId,
      t.requesterDeviceId,
    ),
    index("chat_key_requests_conversation_idx").on(t.conversationId),
  ],
);
