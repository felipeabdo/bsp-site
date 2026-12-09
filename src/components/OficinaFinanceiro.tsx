"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { PublicMember } from "@/lib/members";
import {
  CHARGE_KIND_LABELS,
  COBRANCA_ATIVA,
  PAID_METHOD_LABELS,
  chargeState,
  formatBRL,
  formatDateTime,
  formatDueDate,
  studentStatus,
  todayYMD,
  type OficinaChargeView,
  type OficinaEnrollmentView,
  type OficinaStudentView,
} from "@/lib/oficina-financeiro";

type Props = {
  enrollment: OficinaEnrollmentView | null;
  charges: OficinaChargeView[];
  isAdmin: boolean;
  students: OficinaStudentView[];
  members: PublicMember[];
};

type Feedback = { ok: boolean; message: string };

async function postAction(payload: Record<string, unknown>): Promise<Feedback> {
  const response = await fetch("/api/oficina/financeiro", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) return { ok: false, message: data.error ?? "Não foi possível salvar. Tente de novo." };
  return { ok: true, message: "Salvo." };
}

function StatusBadge({ status }: { status: "Ativo" | "Suspenso" }) {
  return status === "Suspenso" ? (
    <span className="rounded-full bg-sol px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-creme">
      Suspenso
    </span>
  ) : (
    <span className="rounded-full bg-lago px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-creme">
      Ativo
    </span>
  );
}

function stateLabel(charge: OficinaChargeView, today: string): string {
  const state = chargeState(charge, today);
  if (state === "pago") return "Pago";
  if (state === "cancelado") return "Cancelado";
  if (state === "vencido") return "Vencido";
  if (state === "vence hoje") return "Vence hoje";
  return "A vencer";
}

function ChargeRow({
  charge,
  today,
  admin,
  paying,
  onStartPay,
  onPay,
  onCancel,
  payMethod,
  setPayMethod,
  payReference,
  setPayReference,
  canceling,
  setCanceling,
  busy,
}: {
  charge: OficinaChargeView;
  today: string;
  admin: boolean;
  paying: boolean;
  onStartPay: () => void;
  onPay: () => void;
  onCancel: () => void;
  payMethod: string;
  setPayMethod: (v: string) => void;
  payReference: string;
  setPayReference: (v: string) => void;
  canceling: boolean;
  setCanceling: (v: boolean) => void;
  busy: boolean;
}) {
  const state = chargeState(charge, today);
  const overdue = state === "vencido";
  return (
    <li
      className={`rounded-2xl border p-4 ${overdue ? "border-sol/40 bg-sol/10" : "border-lago/10 bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-extrabold text-lago">
            {CHARGE_KIND_LABELS[charge.kind] ?? "Cobrança"} — {charge.description}
          </p>
          <p className="mt-1 text-sm text-tinta/70">
            Vencimento: <strong>{formatDueDate(charge.dueDate)}</strong> · Valor:{" "}
            <strong>{formatBRL(charge.amountCents)}</strong>
          </p>
          {charge.status === "pago" && (
            <p className="mt-1 text-sm text-tinta/70">
              Pago em {formatDateTime(charge.paidAt)}
              {charge.paidMethod ? ` · ${PAID_METHOD_LABELS[charge.paidMethod] ?? charge.paidMethod}` : ""}
              {charge.paidReference ? ` · Comprovante: ${charge.paidReference}` : ""}
            </p>
          )}
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${
            state === "pago"
              ? "bg-lago/10 text-lago"
              : overdue
                ? "bg-sol px-3 py-1 text-creme"
                : state === "cancelado"
                  ? "bg-tinta/10 text-tinta/60"
                  : "bg-sol-100 text-sol-700"
          }`}
        >
          {stateLabel(charge, today)}
        </span>
      </div>
      {admin && charge.status === "pendente" && (
        <div className="mt-3">
          {paying ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <label className="block">
                <span className="field-label">Como foi pago</span>
                <select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  {Object.entries(PAID_METHOD_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Comprovante (opcional)</span>
                <input
                  className="input"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="Ex.: txid do Pix"
                  maxLength={120}
                />
              </label>
              <button type="button" className="btn btn-sol self-end" disabled={busy} onClick={onPay}>
                Confirmar baixa
              </button>
            </div>
          ) : canceling ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-tinta">Cancelar esta cobrança mesmo?</span>
              <button type="button" className="btn btn-sol" disabled={busy} onClick={onCancel}>
                Sim, cancelar
              </button>
              <button type="button" className="btn btn-creme" onClick={() => setCanceling(false)}>
                Voltar
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-sol" onClick={onStartPay}>
                Dar baixa
              </button>
              <button type="button" className="btn btn-creme" onClick={() => setCanceling(true)}>
                Cancelar cobrança
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function OficinaFinanceiro({
  enrollment,
  charges: initialCharges,
  isAdmin,
  students: initialStudents,
  members,
}: Props) {
  const router = useRouter();
  const [charges, setCharges] = useState(initialCharges);
  const [students, setStudents] = useState(initialStudents);
  const [enrolled, setEnrolled] = useState(!!enrollment);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const [enrollMemberId, setEnrollMemberId] = useState("");
  const [chargeMemberId, setChargeMemberId] = useState("");
  const [chargeKind, setChargeKind] = useState("mensalidade");
  const [chargeDescription, setChargeDescription] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [chargeDueDate, setChargeDueDate] = useState("");
  const [payingId, setPayingId] = useState<number | null>(null);
  const [payMethod, setPayMethod] = useState("pix");
  const [payReference, setPayReference] = useState("");
  const [cancelingId, setCancelingId] = useState<number | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);

  const today = todayYMD();
  const myStatus = enrolled ? studentStatus(charges, today) : null;
  const pending = useMemo(
    () =>
      charges
        .filter((c) => c.status === "pendente")
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [charges],
  );
  const history = useMemo(
    () => [...charges].sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.id - a.id),
    [charges],
  );
  const overdueCount = pending.filter((c) => chargeState(c, today) === "vencido").length;
  const enrolledIds = useMemo(() => new Set(students.map((s) => s.memberId)), [students]);
  const enrollable = useMemo(
    () => members.filter((m) => !m.isDemo && !enrolledIds.has(m.memberId)),
    [members, enrolledIds],
  );
  const sortedStudents = useMemo(
    () => [...students].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [students],
  );

  async function refresh() {
    try {
      const url = isAdmin ? "/api/oficina/financeiro?todos=1" : "/api/oficina/financeiro";
      const response = await fetch(url);
      if (!response.ok) return;
      const data = (await response.json()) as {
        enrollment?: OficinaEnrollmentView | null;
        charges?: OficinaChargeView[];
        students?: OficinaStudentView[];
      };
      if (data.charges) setCharges(data.charges);
      if (data.enrollment !== undefined) setEnrolled(!!data.enrollment);
      if (data.students) setStudents(data.students);
      router.refresh();
    } catch {
      /* mantém os dados da tela */
    }
  }

  async function run(payload: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    setFeedback(null);
    const result = await postAction(payload);
    if (result.ok) {
      await refresh();
      setFeedback({ ok: true, message: okMessage });
    } else {
      setFeedback(result);
    }
    setBusy(false);
  }

  async function enroll() {
    if (!enrollMemberId) return;
    await run({ action: "matricular", memberId: enrollMemberId }, "Aluno matriculado.");
    setEnrollMemberId("");
  }

  async function launchCharge() {
    const amount = Number(chargeAmount.replace(",", "."));
    if (!chargeMemberId || !chargeDescription.trim() || !Number.isFinite(amount) || amount <= 0 || !chargeDueDate)
      return;
    await run(
      {
        action: "lancar",
        memberId: chargeMemberId,
        kind: chargeKind,
        description: chargeDescription.trim(),
        amountCents: Math.round(amount * 100),
        dueDate: chargeDueDate,
      },
      "Cobrança lançada.",
    );
    setChargeDescription("");
    setChargeAmount("");
    setChargeDueDate("");
  }

  async function payCharge(charge: OficinaChargeView) {
    await run(
      { action: "dar-baixa", chargeId: charge.id, paidMethod: payMethod, paidReference: payReference.trim() || null },
      "Baixa registrada. O aluno volta a ficar ativo se não houver mais vencidos.",
    );
    setPayingId(null);
    setPayReference("");
  }

  if (!enrolled && !isAdmin) return null;

  return (
    <div className="space-y-5">
      {enrolled && myStatus && (
        <section
          className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8"
          aria-labelledby="oficina-student-title"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-600">Oficina BSP</p>
              <h2 id="oficina-student-title" className="font-display mt-2 text-3xl text-lago sm:text-4xl">
                Área do aluno da oficina
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-tinta/65">
                Suas mensalidades, vencimentos e todo o histórico financeiro da sua matrícula.
              </p>
            </div>
            <StatusBadge status={myStatus} />
          </div>

          {myStatus === "Suspenso" && (
            <p role="alert" className="mt-4 rounded-2xl bg-sol/10 p-4 text-sm font-bold text-sol-700">
              Você está suspenso porque há {overdueCount === 1 ? "uma mensalidade vencida" : `${overdueCount} mensalidades vencidas`}.
              Assim que o pagamento for confirmado, seu status volta para Ativo.
            </p>
          )}

          {!COBRANCA_ATIVA && (
            <p className="mt-4 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              A suspensão por atraso está pausada: enquanto o site não tiver cobrança integrada, ninguém fica
              suspenso.
            </p>
          )}

          <h3 className="font-display mt-6 text-2xl text-lago">Vencimentos</h3>
          {pending.length ? (
            <ul className="mt-3 space-y-3">
              {pending.map((charge) => (
                <ChargeRow
                  key={charge.id}
                  charge={charge}
                  today={today}
                  admin={false}
                  paying={false}
                  onStartPay={() => {}}
                  onPay={() => {}}
                  onCancel={() => {}}
                  payMethod={payMethod}
                  setPayMethod={setPayMethod}
                  payReference={payReference}
                  setPayReference={setPayReference}
                  canceling={false}
                  setCanceling={() => {}}
                  busy={busy}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              Nada a vencer por aqui. Você está em dia.
            </p>
          )}

          <h3 className="font-display mt-6 text-2xl text-lago">Histórico financeiro</h3>
          <p className="mt-1 text-sm text-tinta/65">
            Tudo que foi lançado e tudo que foi pago fica registrado aqui, para total transparência.
          </p>
          {history.length ? (
            <ul className="mt-3 space-y-3">
              {history.map((charge) => (
                <ChargeRow
                  key={charge.id}
                  charge={charge}
                  today={today}
                  admin={false}
                  paying={false}
                  onStartPay={() => {}}
                  onPay={() => {}}
                  onCancel={() => {}}
                  payMethod={payMethod}
                  setPayMethod={setPayMethod}
                  payReference={payReference}
                  setPayReference={setPayReference}
                  canceling={false}
                  setCanceling={() => {}}
                  busy={busy}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              Nenhuma cobrança lançada ainda.
            </p>
          )}
        </section>
      )}

      {isAdmin && (
        <section
          className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8"
          aria-labelledby="oficina-admin-title"
        >
          <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-600">Administração</p>
          <h2 id="oficina-admin-title" className="font-display mt-2 text-3xl text-lago sm:text-4xl">
            Alunos da oficina
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-tinta/65">
            Matrículas, mensalidades e baixas. O aluno fica suspenso sozinho quando uma cobrança vence sem
            pagamento, e volta a ativo quando a baixa é confirmada.
          </p>
          {!COBRANCA_ATIVA && (
            <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              Suspensão pausada: enquanto não houver cobrança integrada, nenhum aluno fica suspenso, mesmo com
              cobrança vencida.
            </p>
          )}

          {feedback && (
            <p
              role={feedback.ok ? "status" : "alert"}
              className={`mt-4 rounded-2xl p-4 text-sm font-bold ${
                feedback.ok ? "bg-lago/10 text-lago" : "bg-sol/10 text-sol-700"
              }`}
            >
              {feedback.message}
            </p>
          )}

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-lago/10 p-4">
              <h3 className="font-display text-xl text-lago">Matricular aluno</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <select
                  className="input min-w-0 flex-1"
                  value={enrollMemberId}
                  onChange={(e) => setEnrollMemberId(e.target.value)}
                  aria-label="Integrante para matricular"
                >
                  <option value="">Escolha um integrante…</option>
                  {enrollable.map((m) => (
                    <option key={m.memberId} value={m.memberId}>
                      {(m.stageName || `${m.firstName} ${m.lastName}`.trim())} · {m.memberId}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-sol" disabled={busy || !enrollMemberId} onClick={enroll}>
                  Matricular
                </button>
              </div>
              <p className="mt-2 text-xs text-tinta/60">
                Por enquanto o aluno precisa ter cadastro no site. A inscrição pública da oficina ainda não
                vira matrícula sozinha.
              </p>
            </div>

            <div className="rounded-2xl border border-lago/10 p-4">
              <h3 className="font-display text-xl text-lago">Lançar cobrança</h3>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="field-label">Aluno</span>
                  <select
                    className="input"
                    value={chargeMemberId}
                    onChange={(e) => setChargeMemberId(e.target.value)}
                  >
                    <option value="">Escolha um aluno…</option>
                    {sortedStudents.map((s) => (
                      <option key={s.memberId} value={s.memberId}>
                        {s.name} · {s.memberId}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Tipo</span>
                  <select className="input" value={chargeKind} onChange={(e) => setChargeKind(e.target.value)}>
                    {Object.entries(CHARGE_KIND_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Descrição</span>
                  <input
                    className="input"
                    value={chargeDescription}
                    onChange={(e) => setChargeDescription(e.target.value)}
                    placeholder="Ex.: Mensalidade — dezembro/2026"
                    maxLength={200}
                  />
                </label>
                <label className="block">
                  <span className="field-label">Valor (R$)</span>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={chargeAmount}
                    onChange={(e) => setChargeAmount(e.target.value)}
                    placeholder="150,00"
                  />
                </label>
                <label className="block">
                  <span className="field-label">Vencimento</span>
                  <input
                    className="input"
                    type="date"
                    value={chargeDueDate}
                    onChange={(e) => setChargeDueDate(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="button"
                className="btn btn-sol mt-3"
                disabled={
                  busy || !chargeMemberId || !chargeDescription.trim() || !chargeAmount || !chargeDueDate
                }
                onClick={launchCharge}
              >
                Lançar cobrança
              </button>
            </div>
          </div>

          <h3 className="font-display mt-6 text-2xl text-lago">Alunos matriculados</h3>
          {sortedStudents.length ? (
            <ul className="mt-3 space-y-4">
              {sortedStudents.map((student) => {
                const open = student.charges.filter((c) => c.status === "pendente");
                const overdue = open.filter((c) => chargeState(c, today) === "vencido").length;
                const paid = student.charges.filter((c) => c.status === "pago").length;
                return (
                  <li key={student.memberId} className="rounded-2xl border border-lago/10 bg-creme/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-lago">{student.name}</p>
                        <p className="text-xs text-tinta/60">
                          {student.memberId} · aluno desde {formatDateTime(student.enrolledAt)} · {open.length}{" "}
                          em aberto · {overdue} vencido(s) · {paid} pago(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={student.status} />
                        {open.length === 0 &&
                          (removingMemberId === student.memberId ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sol"
                                disabled={busy}
                                onClick={() =>
                                  run(
                                    { action: "desmatricular", memberId: student.memberId },
                                    "Aluno desmatriculado. As cobranças antigas continuam no histórico.",
                                  ).then(() => setRemovingMemberId(null))
                                }
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                className="btn btn-creme"
                                onClick={() => setRemovingMemberId(null)}
                              >
                                Voltar
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-creme"
                              onClick={() => setRemovingMemberId(student.memberId)}
                            >
                              Desmatricular
                            </button>
                          ))}
                      </div>
                    </div>
                    {student.charges.length > 0 && (
                      <ul className="mt-3 space-y-3">
                        {[...student.charges]
                          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                          .map((charge) => (
                            <ChargeRow
                              key={charge.id}
                              charge={charge}
                              today={today}
                              admin
                              paying={payingId === charge.id}
                              onStartPay={() => {
                                setPayingId(charge.id);
                                setCancelingId(null);
                              }}
                              onPay={() => payCharge(charge)}
                              onCancel={() =>
                                run(
                                  { action: "cancelar", chargeId: charge.id },
                                  "Cobrança cancelada.",
                                ).then(() => setCancelingId(null))
                              }
                              payMethod={payMethod}
                              setPayMethod={setPayMethod}
                              payReference={payReference}
                              setPayReference={setPayReference}
                              canceling={cancelingId === charge.id}
                              setCanceling={(v) => setCancelingId(v ? charge.id : null)}
                              busy={busy}
                            />
                          ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              Nenhum aluno matriculado ainda. Matricule o primeiro acima.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
