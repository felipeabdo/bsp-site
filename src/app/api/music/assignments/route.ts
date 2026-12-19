import { and, desc, eq, inArray, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import { chatMessages, musicAssignments, notificationRecipients, notifications, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { createNotification, parsePositiveInt } from "@/lib/communications";
import { displayName } from "@/lib/member-utils";
import { isMusicAdmin } from "@/lib/music-admin";
import {
  INSTRUMENTS,
  beatStepsForLength,
  createDefaultSoundSlot,
  instrumentForVoice,
  normalizeComposition,
  normalizeSoundSlots,
  normalizeSubdivision,
  ticksPerCellFor,
  trackSubdivision,
  voiceFromTrackId,
  type Instrument,
  type SoundSlot,
  type Subdivision,
} from "@/lib/music";
import { json, readBody, str } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Slots de um estudo a partir do padrão salvo (legado ou sem slots):
 * o padrão pode ter 16, 32 ou 64 passos e a normalização deriva os
 * eventos da Guira (tercina preservada) e do Timbau sem cortar.
 */
function slotsFromPattern(instrument: Instrument, pattern: number[], subdivision: Subdivision = 16): SoundSlot[] {
  const beatSteps = beatStepsForLength(pattern.length);
  const base = createDefaultSoundSlot(instrument);
  if (instrument.id === "guira" || instrument.id === "timbau") {
    // O pattern da Guira guarda o toque (1 seco, 2 arrasto, 3
    // tercina) e o do Timbau o código do evento (0–30, com as fusas
    // 28–30 no modo 32): viram eventos direto, sem reinterpretar
    // arrasto/tercina/slap.
    const ticksPerCell = ticksPerCellFor(subdivision);
    const events = Array(beatSteps * ticksPerCell).fill(0);
    pattern.forEach((value, index) => { events[index * ticksPerCell] = value; });
    const slot = instrument.id === "guira"
      ? { ...base, pattern: [...pattern], guiraEvents: events }
      : { ...base, pattern: [...pattern], timbauEvents: events };
    return normalizeSoundSlots([slot], instrument, beatSteps, undefined, subdivision);
  }
  return normalizeSoundSlots([{ ...base, pattern: [...pattern] }], instrument, beatSteps, undefined, subdivision);
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Entre na sua conta para ver seus estudos." }, 401);
  const columns = {
    id: musicAssignments.id,
    title: musicAssignments.title,
    instrument: musicAssignments.instrument,
    bpm: musicAssignments.bpm,
    pattern: musicAssignments.pattern,
    soundSlots: musicAssignments.soundSlots,
    composition: musicAssignments.composition,
    description: musicAssignments.description,
    audience: musicAssignments.audience,
    assignedBy: musicAssignments.assignedBy,
    recipientMemberId: musicAssignments.recipientMemberId,
    createdAt: musicAssignments.createdAt,
  };
  // ?notificacao=<id>: resolve o estudo daquela notificação kind=estudo
  // para quem a recebeu — o deep link do sino (/estudio?notificacao=<id>).
  // Dois caminhos, conforme a origem do estudo:
  // - conversa: a mensagem da notificação guarda o compartilhamento
  //   (chat_messages.arrangement_share_id) — resolve direto por ele;
  // - painel do admin: uma notificação serve a vários destinatários e
  //   cada um tem sua própria linha em music_assignments: o título vem
  //   do corpo da notificação ("<remetente> enviou um estudo: <título>")
  //   e vale o estudo mais recente daquele título criado até a
  //   notificação (o envio cria as linhas e só depois a notificação,
  //   na mesma requisição).
  const notificationId = parsePositiveInt(new URL(req.url).searchParams.get("notificacao") ?? undefined);
  let rows;
  if (notificationId) {
    const [notification] = await db
      .select({ body: notifications.body, kind: notifications.kind, messageId: notifications.messageId, createdAt: notifications.createdAt })
      .from(notifications)
      .where(eq(notifications.id, notificationId))
      .limit(1);
    if (!notification || notification.kind !== "estudo") {
      return json({ error: "Notificação não encontrada." }, 404);
    }
    const [recipient] = await db
      .select({ userId: notificationRecipients.userId })
      .from(notificationRecipients)
      .where(
        and(
          eq(notificationRecipients.notificationId, notificationId),
          eq(notificationRecipients.userId, user.id),
        ),
      )
      .limit(1);
    if (!recipient) return json({ error: "Notificação não encontrada." }, 404);
    // Estudo enviado pela conversa: o estudo não tem linha em
    // music_assignments (vive em chat_arrangement_shares) e o corpo da
    // notificação ("enviou o estudo ... para você.") não casa com o
    // padrão do painel — sem este atalho o sino sempre caía em
    // "Não encontrei este estudo". Resolve pelo compartilhamento da
    // mensagem; o StudyViewer abre pelo caminho de share, que já
    // confere remetente/destinatário e mensagem apagada.
    if (notification.messageId) {
      const [message] = await db
        .select({ arrangementShareId: chatMessages.arrangementShareId })
        .from(chatMessages)
        .where(eq(chatMessages.id, notification.messageId))
        .limit(1);
      if (message?.arrangementShareId) {
        return json({ assignments: [], shareId: message.arrangementShareId });
      }
    }
    const titleMatch = /^.*enviou um estudo:\s*(.+?)\s*$/.exec(notification.body);
    if (!titleMatch) return json({ assignments: [] });
    rows = await db
      .select(columns)
      .from(musicAssignments)
      .where(
        and(
          eq(musicAssignments.recipientMemberId, user.memberId),
          eq(musicAssignments.title, titleMatch[1]),
          lte(musicAssignments.createdAt, notification.createdAt),
        ),
      )
      .orderBy(desc(musicAssignments.createdAt))
      .limit(1);
  } else {
    // ?recebidos=1 (coleção do estúdio): só o que foi enviado para
    // quem pede — o admin também só vê o que recebeu, nunca o que
    // ele mesmo mandou para os outros.
    const onlyReceived = new URL(req.url).searchParams.get("recebidos") === "1";
    rows = onlyReceived
      ? await db.select(columns).from(musicAssignments).where(eq(musicAssignments.recipientMemberId, user.memberId)).orderBy(desc(musicAssignments.createdAt))
      : isMusicAdmin(user)
        ? await db.select(columns).from(musicAssignments).orderBy(desc(musicAssignments.createdAt)).limit(100)
        : await db.select(columns).from(musicAssignments).where(eq(musicAssignments.recipientMemberId, user.memberId)).orderBy(desc(musicAssignments.createdAt));
  }
  const assignments = rows.map((row) => {
    const instrumentDefinition = instrumentForVoice(row.instrument);
    if (!instrumentDefinition || instrumentDefinition.id === "voz") return { ...row, soundSlots: [], assignedByName: null as string | null };
    const maxPatternValue = instrumentDefinition.id === "timbau" ? 30 : instrumentDefinition.id === "guira" ? 3 : 2;
    // Sem cortar para 16: o trecho pode ter 32 ou 64 passos.
    const legacyPattern = Array.isArray(row.pattern) && row.pattern.length
      ? Array.from({ length: beatStepsForLength(row.pattern.length) }, (_, index) => Number.isInteger(row.pattern[index]) && row.pattern[index] >= 0 && row.pattern[index] <= maxPatternValue ? row.pattern[index] : 0)
      : [...instrumentDefinition.pattern];
    // Subdivisão do estudo guardado: o marcador nos slots, senão a
    // derivação do formato — que só vale para dados da régua v2 (o
    // `rulerVersion` da composição guardada diz qual é; sem ele, 16).
    const storedRulerVersion = (row.composition as { rulerVersion?: unknown } | null)?.rulerVersion === 2 ? 2 : 1;
    const subdivision = trackSubdivision({ soundSlots: row.soundSlots, composition: row.composition }, storedRulerVersion);
    const storedSlots = Array.isArray(row.soundSlots) && row.soundSlots.length
      ? normalizeSoundSlots(row.soundSlots, instrumentDefinition, undefined, undefined, subdivision)
      : [];
    const soundSlots = storedSlots.length ? storedSlots : slotsFromPattern(instrumentDefinition, legacyPattern, subdivision);
    return {
      ...row,
      subdivision,
      pattern: soundSlots[0]?.pattern ?? legacyPattern,
      soundSlots,
      composition: normalizeComposition(row.composition),
      assignedByName: null as string | null,
    };
  });
  // Nome de quem enviou, para a visualização do estudo ("enviado por").
  const senderIds = [...new Set(assignments.map((item) => item.assignedBy).filter(Boolean))];
  if (senderIds.length) {
    const senders = await db
      .select({ memberId: users.memberId, firstName: users.firstName, lastName: users.lastName, stageName: users.stageName })
      .from(users)
      .where(inArray(users.memberId, senderIds));
    const names = new Map(senders.map((sender) => [sender.memberId, displayName(sender)]));
    for (const item of assignments) item.assignedByName = names.get(item.assignedBy) ?? null;
  }
  return json({ assignments });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isMusicAdmin(user)) return json({ error: "Apenas administradores autorizados podem enviar estudos." }, user ? 403 : 401);
  const body = await readBody(req);
  const title = str(body.title, 100);
  const description = str(body.description, 1200);
  const audience = body.audience === "oficina" ? "oficina" : body.audience === "profissional" ? "profissional" : null;
  // O estudo guarda a voz base; se vier uma instância ("timbau#2"),
  // ela é resolvida para a voz — o rótulo da instância vai no
  // título/descrição enviados pelo estúdio.
  const instrument = typeof body.instrument === "string" ? voiceFromTrackId(body.instrument) : null;
  const recipientsRaw = Array.isArray(body.recipientMemberIds) ? body.recipientMemberIds : [];
  const recipients = [...new Set(recipientsRaw.filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean))].slice(0, 50);
  const pattern = body.pattern;
  const bpm = typeof body.bpm === "number" ? Math.round(body.bpm) : 92;
  if (!title) return json({ error: "Dê um nome para o estudo." }, 400);
  if (!audience) return json({ error: "Escolha Oficina BSP ou Profissional como público do envio." }, 400);
  if (!instrument || !INSTRUMENTS.some((item) => item.id === instrument)) return json({ error: "Escolha um instrumento válido." }, 400);
  if (!recipients.length) return json({ error: "Informe ao menos um ID de integrante." }, 400);
  // Subdivisão do estudo enviado (o estúdio manda 32 quando o naipe
  // está em fusa; sem ela, 16). Em 32 o trecho tem 32, 64 ou 128
  // células; em 16, 16, 32 ou 64 passos.
  const subdivision = normalizeSubdivision(body.subdivision);
  const validLengths = subdivision === 32 ? [32, 64, 128] : [16, 32, 64];
  // No Timbau o pattern guarda o código do evento (0–30, com as
  // fusas 28–30 no modo 32); na Guira, 1 seco, 2 arrasto, 3 tercina;
  // nas demais vozes, 0 silêncio, 1 toque, 2 acento.
  const maxPatternValue = instrument === "timbau" ? 30 : instrument === "guira" ? 3 : 2;
  if (!Array.isArray(pattern) || !validLengths.includes(pattern.length) || !pattern.every((value) => Number.isInteger(value) && value >= 0 && value <= maxPatternValue)) return json({ error: `A batida precisa ter ${validLengths.join(", ")} células válidas.` }, 400);
  if (bpm < 40 || bpm > 220) return json({ error: "O andamento deve estar entre 40 e 220 BPM." }, 400);

  const knownMembers = await db.select({ memberId: users.memberId }).from(users).where(inArray(users.memberId, recipients));
  const known = new Set(knownMembers.map((item) => item.memberId));
  const missing = recipients.filter((memberId) => !known.has(memberId));
  if (missing.length) return json({ error: `Não encontrei estes IDs: ${missing.join(", ")}. Confira a numeração.` }, 400);

  const instrumentDefinition = INSTRUMENTS.find((item) => item.id === instrument)!;
  // O tamanho do trecho é o maior entre o pattern e os slots/eventos
  // enviados, para nenhum dos dois encolher o outro.
  // Células de um array de eventos em ticks: em 32 são 3 por célula
  // (formato nativo, não v1); em 16, v1 tem 3 por passo e v2 tem 6 —
  // o `pattern` (em passos) diz qual é. Sem pattern, vale v2.
  const eventSteps = (events: unknown, patternLength: number) => {
    if (!Array.isArray(events)) return 0;
    if (subdivision === 32) return Math.floor(events.length / 3);
    if (patternLength > 0 && events.length === patternLength * 3) return patternLength;
    return Math.floor(events.length / 6);
  };
  const slotsLength = Array.isArray(body.soundSlots)
    ? body.soundSlots.reduce((max: number, entry: unknown) => {
        if (!entry || typeof entry !== "object") return max;
        const slot = entry as Partial<SoundSlot>;
        const patternLength = Array.isArray(slot.pattern) ? slot.pattern.length : 0;
        return Math.max(
          max,
          patternLength,
          Array.isArray(slot.scrapeSteps) ? slot.scrapeSteps.length : 0,
          eventSteps(slot.timbauEvents, patternLength),
          eventSteps(slot.guiraEvents, patternLength),
        );
      }, 0)
    : 0;
  const beatSteps = beatStepsForLength(Math.max(pattern.length, slotsLength));
  const requestedSlots = Array.isArray(body.soundSlots) ? normalizeSoundSlots(body.soundSlots, instrumentDefinition, beatSteps, undefined, subdivision) : [];
  const soundSlots = instrument === "voz"
    ? []
    : requestedSlots.length
      ? requestedSlots
      : slotsFromPattern(instrumentDefinition, pattern as number[], subdivision);
  const composition = normalizeComposition(body.composition);
  const created = await db.insert(musicAssignments).values(recipients.map((recipientMemberId) => ({
    title,
    recipientMemberId,
    instrument,
    bpm,
    pattern: (soundSlots[0]?.pattern ?? pattern) as number[],
    soundSlots,
    composition,
    description,
    audience,
    assignedBy: user.memberId,
  }))).returning({ id: musicAssignments.id, recipientMemberId: musicAssignments.recipientMemberId });
  // Notificação do estudo: antes o envio só gravava a linha em
  // music_assignments e ninguém era avisado — o estudo aparecia em
  // "Meus estudos" sem tocar o sino. Uma só notificação por envio,
  // com todos os destinatários, nunca o próprio remetente (o
  // resolveAudience já exclui o autor e contas demo).
  try {
    const recipientUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          inArray(users.memberId, recipients),
          eq(users.isDemo, false),
          ne(users.id, user.id),
        ),
      );
    if (recipientUsers.length > 0) {
      const senderName = displayName(user);
      const notified = await createNotification(
        user,
        senderName,
        `${senderName} enviou um estudo: ${title}`,
        { type: "users", userIds: recipientUsers.map((row) => row.id) },
        { kind: "estudo", linkUrl: "/area-integrante#estudos" },
      );
      if (!notified.ok) console.error("Estudo enviado sem notificação:", notified.error);
    }
  } catch (err) {
    // O estudo já foi enviado; a notificação não pode desfazer o envio.
    console.error("Estudo enviado sem notificação:", err);
  }
  return json({ ok: true, created: created.length, recipients: created.map((item) => item.recipientMemberId) });
}
