import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import MemberDashboard from "@/components/MemberDashboard";
import { db } from "@/db";
import {
  announcements,
  eventRsvps,
  oficinaCharges,
  oficinaEnrollments,
  oficinaPayerAliases,
  users,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { listMembers, publishedUpcomingEvents } from "@/lib/members";
import { displayName } from "@/lib/member-utils";
import { gerarCobrancasMensaisPadrao, lerCobrancaPadrao } from "@/lib/oficina-cobranca-padrao-server";
import type { OficinaCobrancaPadraoConfig } from "@/lib/oficina-cobranca-padrao";
import {
  studentStatus,
  toChargeView,
  todayYMD,
  type OficinaChargeView,
  type OficinaEnrollmentView,
  type OficinaStudentView,
} from "@/lib/oficina-financeiro";
import type { PayerAliasView } from "@/lib/oficina-conciliacao";
import { isMusicAdmin } from "@/lib/music-admin";
import { createMemberQrToken } from "@/lib/member-qr";
import { getSiteOrigin } from "@/lib/site-origin";

export const metadata: Metadata = {
  title: "Área do Integrante",
  description: "Área do integrante do Bloco Santo Pecado: carteirinha, dados, conversas e novidades do bloco.",
  alternates: { canonical: "/area-integrante" },
};
export const dynamic = "force-dynamic";

export default async function AreaIntegrantePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");

  const isAdmin = isMusicAdmin(user);
  const memberQrValue = `${await getSiteOrigin()}/q/${createMemberQrToken(user.id, user.memberId)}`;
  const [events, noticeRows, members] = await Promise.all([
    publishedUpcomingEvents(12),
    db.select().from(announcements)
      .where(eq(announcements.published, true))
      .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
      .limit(12),
    listMembers(),
  ]);

  const eventIds = events.map((event) => event.id);
  const rsvpRows = eventIds.length
    ? await db.select({ eventId: eventRsvps.eventId, status: eventRsvps.status })
      .from(eventRsvps)
      .where(and(eq(eventRsvps.memberId, user.memberId), inArray(eventRsvps.eventId, eventIds)))
    : [];

  const rsvpSummary = isAdmin && eventIds.length
    ? await db.select({
        eventId: eventRsvps.eventId,
        instrument: users.instrument,
        status: eventRsvps.status,
        total: count(),
      })
      .from(eventRsvps)
      .innerJoin(users, eq(users.memberId, eventRsvps.memberId))
      .where(and(inArray(eventRsvps.eventId, eventIds), eq(users.isDemo, false), ne(users.category, "ex")))
      .groupBy(eventRsvps.eventId, users.instrument, eventRsvps.status)
    : [];

  const activeMembers = members.filter((member) => !member.isDemo && member.category !== "ex");

  // Financeiro da Oficina BSP: matrícula e cobranças do usuário logado;
  // se for admin, todos os alunos matriculados com suas cobranças.
  // Se as tabelas ainda não existirem no banco (migração 0009 pendente),
  // a área do aluno fica oculta em vez de quebrar a página.
  let oficinaEnrollment: OficinaEnrollmentView | null = null;
  let oficinaChargesList: OficinaChargeView[] = [];
  let oficinaStudents: OficinaStudentView[] = [];
  let oficinaAliases: PayerAliasView[] = [];
  let oficinaConfig: OficinaCobrancaPadraoConfig | null = null;
  try {
    const today = todayYMD();
    // Cobrança mensal padrão (geração preguiçosa): ao abrir a Oficina em
    // dia igual ou posterior ao dia configurado, cria as cobranças do mês
    // que ainda não existam. Nunca quebra a página: falha silenciosa se a
    // migração 0014 ainda não foi aplicada no banco.
    await gerarCobrancasMensaisPadrao(today);
    try {
      oficinaConfig = await lerCobrancaPadrao();
    } catch {
      oficinaConfig = null;
    }
    const enrollmentRows = await db
      .select()
      .from(oficinaEnrollments)
      .where(eq(oficinaEnrollments.memberId, user.memberId))
      .limit(1);
    const myChargeRows = await db
      .select()
      .from(oficinaCharges)
      .where(eq(oficinaCharges.memberId, user.memberId))
      .orderBy(asc(oficinaCharges.dueDate));
    oficinaChargesList = myChargeRows.map(toChargeView);
    oficinaEnrollment = enrollmentRows[0]
      ? { memberId: enrollmentRows[0].memberId, startedAt: enrollmentRows[0].startedAt.toISOString() }
      : null;
    if (isAdmin) {
      const [enrollRows, allChargeRows] = await Promise.all([
        db.select().from(oficinaEnrollments).orderBy(asc(oficinaEnrollments.createdAt)),
        db.select().from(oficinaCharges).orderBy(asc(oficinaCharges.dueDate)),
      ]);
      const nameById = new Map(members.map((m) => [m.memberId, displayName(m) || m.memberId]));
      const chargesByMember = new Map<string, OficinaChargeView[]>();
      for (const row of allChargeRows) {
        const view = toChargeView(row);
        const list = chargesByMember.get(row.memberId) ?? [];
        list.push(view);
        chargesByMember.set(row.memberId, list);
      }
      oficinaStudents = enrollRows.map((row) => {
        const list = chargesByMember.get(row.memberId) ?? [];
        return {
          memberId: row.memberId,
          name: nameById.get(row.memberId) ?? row.memberId,
          enrolledAt: row.startedAt.toISOString(),
          charges: list,
          status: studentStatus(list, today),
        };
      });
      const aliasRows = await db
        .select()
        .from(oficinaPayerAliases)
        .orderBy(asc(oficinaPayerAliases.payerName));
      oficinaAliases = aliasRows.map((row) => ({
        id: row.id,
        payerName: row.payerName,
        memberId: row.memberId,
        studentName: nameById.get(row.memberId) ?? row.memberId,
      }));
    }
  } catch (error) {
    console.error("Financeiro da oficina indisponível:", error);
  }

  return (
    <section className="px-4 py-4 sm:px-6 sm:py-6">
      <div className="container-bsp">
        <MemberDashboard
          user={user}
          events={events.map((event) => ({
            id: event.id,
            title: event.title,
            startsAt: event.startsAt.toISOString(),
            timeLabel: event.timeLabel,
            location: event.location,
            description: event.description,
            kind: event.kind,
            free: event.free,
            concentrationAt: event.concentrationAt,
            dressCode: event.dressCode,
          }))}
          initialRsvps={rsvpRows.map((rsvp) => ({
            eventId: rsvp.eventId,
            status: rsvp.status === "unavailable" ? "unavailable" : "going",
          }))}
          notices={noticeRows.map((notice) => ({
            id: notice.id,
            title: notice.title,
            body: notice.body,
            author: notice.author,
            pinned: notice.pinned,
            createdAt: notice.createdAt.toISOString(),
          }))}
          members={activeMembers}
          rsvpSummary={rsvpSummary.map((row) => ({
            eventId: row.eventId,
            instrument: row.instrument,
            status: row.status === "unavailable" ? "unavailable" : "going",
            total: Number(row.total),
          }))}
          isAdmin={isAdmin}
          memberQrValue={memberQrValue}
          oficinaEnrollment={oficinaEnrollment}
          oficinaCharges={oficinaChargesList}
          oficinaStudents={oficinaStudents}
          oficinaAliases={oficinaAliases}
          oficinaConfig={oficinaConfig}
        />
      </div>
    </section>
  );
}
