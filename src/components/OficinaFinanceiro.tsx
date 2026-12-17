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
import type { PayerAliasView } from "@/lib/oficina-conciliacao";
import {
  DEFAULT_COBRANCA_PADRAO,
  type OficinaCobrancaPadraoConfig,
} from "@/lib/oficina-cobranca-padrao";

type Props = {
  enrollment: OficinaEnrollmentView | null;
  charges: OficinaChargeView[];
  isAdmin: boolean;
  students: OficinaStudentView[];
  initialAliases: PayerAliasView[];
  initialConfig: OficinaCobrancaPadraoConfig | null;
  members: PublicMember[];
};

type AnaliseCobranca = {
  id: number;
  kind: string;
  description: string;
  amountCents: number;
  dueDate: string;
};

type AnaliseCandidato = { memberId: string; nome: string; cobrancas: AnaliseCobranca[] };

type AnaliseSugestao = {
  transacao: {
    id: string;
    data: string;
    descricao: string;
    valorCentavos: number;
    pagador: string | null;
    origem: string;
  };
  tipo: "automatico" | "dividir" | "escolher-aluno" | "sem-pagador" | "sem-cobranca" | "duplicata";
  candidatos: AnaliseCandidato[];
  cobrancaIds: number[];
  motivo: string;
  duplicataDe?: { via: string; descricao: string };
};

type AnaliseConciliacao = { sugestoes: AnaliseSugestao[]; ignoradas: number; total: number };

type DecisaoConciliacao = { aplicar: boolean; memberId: string; chargeIds: number[]; lembrar: boolean };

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
  // A descrição costuma já começar com o tipo ("Mensalidade — dezembro/2026"):
  // nesse caso não repete o rótulo no título.
  const kindLabel = CHARGE_KIND_LABELS[charge.kind] ?? "Cobrança";
  const title =
    charge.description === kindLabel || charge.description.startsWith(`${kindLabel} —`)
      ? charge.description
      : `${kindLabel} — ${charge.description}`;
  return (
    <li
      className={`rounded-2xl border p-4 ${overdue ? "border-sol/40 bg-sol/10" : "border-lago/10 bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-extrabold text-lago">{title}</p>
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
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
              charge.origin === "automatica" ? "bg-lago/10 text-lago" : "bg-tinta/10 text-tinta/60"
            }`}
          >
            {charge.origin === "automatica" ? "Automática" : "Manual"}
          </span>
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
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
  initialAliases,
  initialConfig,
  members,
}: Props) {
  const router = useRouter();
  const [charges, setCharges] = useState(initialCharges);
  const [students, setStudents] = useState(initialStudents);
  const [config, setConfig] = useState<OficinaCobrancaPadraoConfig | null>(initialConfig);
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

  const [aliases, setAliases] = useState(initialAliases);
  const [configAmount, setConfigAmount] = useState(
    ((initialConfig ?? DEFAULT_COBRANCA_PADRAO).amountCents / 100).toFixed(2).replace(".", ","),
  );
  const [configDueDay, setConfigDueDay] = useState(
    String((initialConfig ?? DEFAULT_COBRANCA_PADRAO).dueDay),
  );
  const [configKind, setConfigKind] = useState((initialConfig ?? DEFAULT_COBRANCA_PADRAO).kind);
  const [configDescription, setConfigDescription] = useState(
    (initialConfig ?? DEFAULT_COBRANCA_PADRAO).descriptionTemplate,
  );
  const [configAtiva, setConfigAtiva] = useState((initialConfig ?? DEFAULT_COBRANCA_PADRAO).ativa);
  const [analise, setAnalise] = useState<AnaliseConciliacao | null>(null);
  const [decisoes, setDecisoes] = useState<Record<string, DecisaoConciliacao>>({});
  const [analisando, setAnalisando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [novoAliasPagador, setNovoAliasPagador] = useState("");
  const [novoAliasAluno, setNovoAliasAluno] = useState("");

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
        config?: OficinaCobrancaPadraoConfig | null;
      };
      if (data.charges) setCharges(data.charges);
      if (data.enrollment !== undefined) setEnrolled(!!data.enrollment);
      if (data.students) setStudents(data.students);
      if (data.config !== undefined) setConfig(data.config);
      if (isAdmin) {
        const aliasResponse = await fetch("/api/oficina/conciliacao");
        if (aliasResponse.ok) {
          const aliasData = (await aliasResponse.json()) as { aliases?: PayerAliasView[] };
          if (aliasData.aliases) setAliases(aliasData.aliases);
        }
      }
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

  async function saveConfigPadrao() {
    const amount = Number(configAmount.replace(",", "."));
    const dueDay = Number(configDueDay);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28)
      return;
    if (!configDescription.trim()) return;
    await run(
      {
        action: "salvar-cobranca-padrao",
        amountCents: Math.round(amount * 100),
        dueDay,
        kind: configKind,
        descriptionTemplate: configDescription.trim(),
        ativa: configAtiva,
      },
      "Cobrança mensal padrão salva.",
    );
  }

  async function payCharge(charge: OficinaChargeView) {
    await run(
      { action: "dar-baixa", chargeId: charge.id, paidMethod: payMethod, paidReference: payReference.trim() || null },
      "Baixa registrada. O aluno volta a ficar ativo se não houver mais vencidos.",
    );
    setPayingId(null);
    setPayReference("");
  }

  async function runConciliacao(payload: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    setFeedback(null);
    const response = await fetch("/api/oficina/conciliacao", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setFeedback({ ok: false, message: data.error ?? "Não foi possível salvar. Tente de novo." });
    } else {
      await refresh();
      setFeedback({ ok: true, message: okMessage });
    }
    setBusy(false);
  }

  async function analisarArquivo(arquivo: File) {
    setAnalisando(true);
    setFeedback(null);
    try {
      const texto = await arquivo.text();
      const response = await fetch("/api/oficina/conciliacao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "analisar", texto }),
      });
      const data = (await response.json()) as AnaliseConciliacao & { error?: string };
      if (!response.ok) {
        setFeedback({ ok: false, message: data.error ?? "Não consegui ler o extrato." });
        setAnalise(null);
        return;
      }
      const novas: Record<string, DecisaoConciliacao> = {};
      for (const sugestao of data.sugestoes) {
        const automatica = sugestao.tipo === "automatico" || sugestao.tipo === "dividir";
        novas[sugestao.transacao.id] = {
          aplicar: automatica,
          memberId: automatica && sugestao.candidatos.length === 1 ? sugestao.candidatos[0].memberId : "",
          chargeIds: automatica ? sugestao.cobrancaIds : [],
          lembrar: !!sugestao.transacao.pagador,
        };
      }
      setDecisoes(novas);
      setAnalise(data);
    } catch {
      setFeedback({ ok: false, message: "Não consegui ler o extrato. Tente de novo." });
    } finally {
      setAnalisando(false);
    }
  }

  function atualizarDecisao(id: string, patch: Partial<DecisaoConciliacao>) {
    setDecisoes((atual) => ({ ...atual, [id]: { ...atual[id], ...patch } }));
  }

  function sugerirCobrancas(cobrancas: AnaliseCobranca[], valorCentavos: number): number[] {
    const ordenadas = [...cobrancas].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const ids: number[] = [];
    let soma = 0;
    for (const cobranca of ordenadas) {
      if (soma + cobranca.amountCents > valorCentavos) continue;
      ids.push(cobranca.id);
      soma += cobranca.amountCents;
      if (soma === valorCentavos) break;
    }
    return soma === valorCentavos ? ids : [];
  }

  function escolherAlunoSugestao(sugestao: AnaliseSugestao, memberId: string) {
    const candidato = sugestao.candidatos.find((c) => c.memberId === memberId);
    const chargeIds = candidato
      ? sugerirCobrancas(candidato.cobrancas, sugestao.transacao.valorCentavos)
      : [];
    atualizarDecisao(sugestao.transacao.id, { memberId, chargeIds });
  }

  async function aplicarConciliacao() {
    if (!analise) return;
    const paraAplicar = analise.sugestoes
      .map((sugestao) => ({ sugestao, decisao: decisoes[sugestao.transacao.id] }))
      .filter(({ decisao }) => decisao?.aplicar && decisao.chargeIds.length > 0)
      .map(({ sugestao, decisao }) => ({
        transacao: sugestao.transacao,
        chargeIds: decisao.chargeIds,
        lembrarPagador: decisao.lembrar && !!sugestao.transacao.pagador,
      }));
    const ignoradas = analise.sugestoes
      .filter((sugestao) => !decisoes[sugestao.transacao.id]?.aplicar)
      .map((sugestao) => ({
        transacao: sugestao.transacao,
        chargeIds: [],
        lembrarPagador: false,
        ignorar: true,
      }));
    if (!paraAplicar.length && !ignoradas.length) return;
    setAplicando(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/oficina/conciliacao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "aplicar", decisoes: [...paraAplicar, ...ignoradas] }),
      });
      const data = (await response.json()) as {
        error?: string;
        aplicadas?: number;
        aliasesCriados?: number;
        erros?: string[];
      };
      if (!response.ok) {
        setFeedback({ ok: false, message: data.error ?? "Não foi possível aplicar a conciliação." });
        return;
      }
      await refresh();
      setAnalise(null);
      setDecisoes({});
      const partes = [`${data.aplicadas ?? 0} baixa(s) aplicada(s)`];
      if (data.aliasesCriados) partes.push(`${data.aliasesCriados} pagador(es) lembrado(s)`);
      if (data.erros?.length) partes.push(`${data.erros.length} erro(s): ${data.erros.join(" ")}`);
      setFeedback({ ok: !data.erros?.length, message: `${partes.join(" · ")}.` });
    } catch {
      setFeedback({ ok: false, message: "Não foi possível aplicar a conciliação. Tente de novo." });
    } finally {
      setAplicando(false);
    }
  }

  async function adicionarAlias() {
    if (!novoAliasPagador.trim() || !novoAliasAluno) return;
    await runConciliacao(
      { action: "adicionar-alias", payerName: novoAliasPagador.trim(), memberId: novoAliasAluno },
      "Pagador lembrado.",
    );
    setNovoAliasPagador("");
    setNovoAliasAluno("");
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
              <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-700">Oficina BSP</p>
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
          <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-700">Administração</p>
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

          <div className="mt-5 rounded-2xl border border-lago/10 p-4">
            <h3 className="font-display text-xl text-lago">Cobrança mensal padrão</h3>
            <p className="mt-2 text-sm text-tinta/65">
              Todo mês, no dia configurado, ao abrir esta tela a cobrança é criada para todos os alunos
              matriculados até aquele dia — uma por aluno, sem duplicar. Não há um relógio no servidor: as
              cobranças aparecem no dia quando alguém abre a Oficina. Aluno matriculado depois do dia só
              entra no mês seguinte. Para uma condição especial de uma pessoa, use o “Lançar cobrança”
              abaixo — o lançamento manual continua valendo junto com a automática.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Valor padrão (R$)</span>
                <input
                  className="input"
                  type="text"
                  inputMode="decimal"
                  value={configAmount}
                  onChange={(e) => setConfigAmount(e.target.value)}
                  placeholder="150,00"
                />
              </label>
              <label className="block">
                <span className="field-label">Dia do mês (1 a 28)</span>
                <input
                  className="input"
                  type="number"
                  min="1"
                  max="28"
                  step="1"
                  inputMode="numeric"
                  value={configDueDay}
                  onChange={(e) => setConfigDueDay(e.target.value)}
                />
              </label>
              <label className="block">
                <span className="field-label">Tipo</span>
                <select className="input" value={configKind} onChange={(e) => setConfigKind(e.target.value)}>
                  {Object.entries(CHARGE_KIND_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Descrição</span>
                <input
                  className="input"
                  value={configDescription}
                  onChange={(e) => setConfigDescription(e.target.value)}
                  placeholder="Mensalidade — {mes}/{ano}"
                  maxLength={200}
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-tinta/60">
              Na descrição, {"{mes}"} vira o nome do mês e {"{ano}"} vira o ano — ex.: “Mensalidade —
              dezembro/2026”.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm font-bold text-lago">
                <input
                  type="checkbox"
                  checked={configAtiva}
                  onChange={(e) => setConfigAtiva(e.target.checked)}
                />
                Gerar todo mês
              </label>
              <button
                type="button"
                className="btn btn-sol"
                disabled={
                  busy ||
                  !configAmount ||
                  !configDueDay ||
                  !configDescription.trim()
                }
                onClick={() => void saveConfigPadrao()}
              >
                Salvar cobrança padrão
              </button>
              {config && (
                <span className="text-xs font-semibold text-tinta/60">
                  Em vigor: {formatBRL(config.amountCents)} · dia {config.dueDay} ·{" "}
                  {config.ativa ? "gerando todo mês" : "pausada"}
                </span>
              )}
            </div>
          </div>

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
                A matrícula é feita aqui, para quem já tem cadastro no site.
              </p>
            </div>

            <div className="rounded-2xl border border-lago/10 p-4">
              <h3 className="font-display text-xl text-lago">Lançar cobrança</h3>
              <p className="mt-1 text-xs text-tinta/60">
                Lançamento manual, para condições especiais de um aluno — vale junto com a automática do mês.
              </p>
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


          <div className="mt-6 rounded-2xl border border-lago/10 p-4">
            <h3 className="font-display text-xl text-lago">Conciliar extrato</h3>
            <p className="mt-2 text-sm text-tinta/65">
              Suba o extrato do mês em CSV ou OFX (no Inter: Extrato → Exportar). O site lê os
              recebimentos, casa o valor e o nome de quem pagou com as cobranças em aberto e dá baixa
              sozinho. O arquivo é lido e descartado: só as baixas e os pagadores lembrados ficam salvos.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="btn btn-creme cursor-pointer">
                Escolher extrato…
                <input
                  type="file"
                  accept=".csv,.ofx,.txt,text/csv"
                  className="hidden"
                  disabled={analisando || aplicando}
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    if (arquivo) void analisarArquivo(arquivo);
                    e.target.value = "";
                  }}
                />
              </label>
              {analisando && <span className="text-sm font-semibold text-tinta/65">Lendo o extrato…</span>}
              {analise && (
                <button
                  type="button"
                  className="btn btn-creme"
                  disabled={analisando || aplicando}
                  onClick={() => {
                    setAnalise(null);
                    setDecisoes({});
                  }}
                >
                  Descartar análise
                </button>
              )}
            </div>

            {analise && (
              <div className="mt-4 space-y-4">
                <p className="text-sm font-semibold text-tinta/65">
                  {analise.total} recebimento(s) no extrato ·{" "}
                  {analise.sugestoes.filter((s) => s.tipo === "automatico" || s.tipo === "dividir").length}{" "}
                  pronto(s) para baixar ·{" "}
                  {analise.sugestoes.filter((s) => s.tipo !== "automatico" && s.tipo !== "dividir" && s.tipo !== "duplicata").length}{" "}
                  precisando da sua decisão ·{" "}
                  {analise.sugestoes.filter((s) => s.tipo === "duplicata").length} já baixado(s) por outra via ·{" "}
                  {analise.ignoradas} linha(s) ignorada(s) (saídas e tarifas).
                </p>
                <ul className="space-y-3">
                  {analise.sugestoes.map((sugestao) => {
                    const decisao = decisoes[sugestao.transacao.id];
                    const automatica = sugestao.tipo === "automatico" || sugestao.tipo === "dividir";
                    const alunoEscolhido = sugestao.candidatos.find(
                      (c) => c.memberId === decisao?.memberId,
                    );
                    const opcoesAlunos = [
                      ...sugestao.candidatos.map((c) => ({ memberId: c.memberId, nome: c.nome })),
                      ...sortedStudents
                        .filter((st) => !sugestao.candidatos.some((c) => c.memberId === st.memberId))
                        .map((st) => ({ memberId: st.memberId, nome: st.name })),
                    ];
                    return (
                      <li key={sugestao.transacao.id} className="rounded-2xl bg-creme/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-extrabold text-lago">
                              {formatBRL(sugestao.transacao.valorCentavos)} ·{" "}
                              {sugestao.transacao.pagador ?? "Pagador não identificado"}
                            </p>
                            <p className="text-xs text-tinta/60">
                              {formatDueDate(sugestao.transacao.data)} ·{" "}
                              {sugestao.transacao.origem === "pix"
                                ? "Pix"
                                : sugestao.transacao.origem === "boleto"
                                  ? "Boleto"
                                  : "Outro"}{" "}
                              · {sugestao.transacao.descricao}
                            </p>
                            <p className="mt-1 text-sm text-tinta/65">{sugestao.motivo}</p>
                          </div>
                          <label className="flex items-center gap-2 text-sm font-bold text-lago">
                            <input
                              type="checkbox"
                              checked={decisao?.aplicar ?? false}
                              disabled={!automatica && !decisao?.chargeIds.length}
                              onChange={(e) =>
                                atualizarDecisao(sugestao.transacao.id, { aplicar: e.target.checked })
                              }
                            />
                            Aplicar
                          </label>
                        </div>
                        {automatica && (
                          <ul className="mt-2 space-y-1 text-sm">
                            {sugestao.cobrancaIds.map((id) => {
                              const cobranca = sugestao.candidatos
                                .flatMap((c) => c.cobrancas)
                                .find((c) => c.id === id);
                              const aluno = sugestao.candidatos.find((c) =>
                                c.cobrancas.some((cc) => cc.id === id),
                              );
                              if (!cobranca || !aluno) return null;
                              return (
                                <li key={id} className="text-tinta/75">
                                  {aluno.nome} ·{" "}
                                  {CHARGE_KIND_LABELS[cobranca.kind as keyof typeof CHARGE_KIND_LABELS] ??
                                    cobranca.kind}{" "}
                                  · vence {formatDueDate(cobranca.dueDate)} ·{" "}
                                  {formatBRL(cobranca.amountCents)}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        {!automatica && (
                          <div className="mt-3 grid gap-2">
                            <label className="block">
                              <span className="field-label">De quem é este pagamento?</span>
                              <select
                                className="input"
                                value={decisao?.memberId ?? ""}
                                onChange={(e) => escolherAlunoSugestao(sugestao, e.target.value)}
                              >
                                <option value="">Escolha o aluno…</option>
                                {opcoesAlunos.map((opcao) => (
                                  <option key={opcao.memberId} value={opcao.memberId}>
                                    {opcao.nome} · {opcao.memberId}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {alunoEscolhido && alunoEscolhido.cobrancas.length > 0 && (
                              <fieldset>
                                <legend className="field-label">
                                  Cobranças para baixar (a soma tem que ser{" "}
                                  {formatBRL(sugestao.transacao.valorCentavos)})
                                </legend>
                                <ul className="space-y-1">
                                  {alunoEscolhido.cobrancas.map((cobranca) => (
                                    <li key={cobranca.id}>
                                      <label className="flex items-center gap-2 text-sm text-tinta/80">
                                        <input
                                          type="checkbox"
                                          checked={decisao?.chargeIds.includes(cobranca.id) ?? false}
                                          onChange={(e) => {
                                            const atual = decisao?.chargeIds ?? [];
                                            atualizarDecisao(sugestao.transacao.id, {
                                              chargeIds: e.target.checked
                                                ? [...atual, cobranca.id]
                                                : atual.filter((id) => id !== cobranca.id),
                                              aplicar: true,
                                            });
                                          }}
                                        />
                                        {CHARGE_KIND_LABELS[
                                          cobranca.kind as keyof typeof CHARGE_KIND_LABELS
                                        ] ?? cobranca.kind}{" "}
                                        · vence {formatDueDate(cobranca.dueDate)} ·{" "}
                                        {formatBRL(cobranca.amountCents)}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              </fieldset>
                            )}
                            {alunoEscolhido && alunoEscolhido.cobrancas.length === 0 && (
                              <p className="text-sm text-tinta/65">
                                Esse aluno não tem cobrança em aberto.
                              </p>
                            )}
                            {sugestao.transacao.pagador && (
                              <label className="flex items-center gap-2 text-sm font-semibold text-tinta/75">
                                <input
                                  type="checkbox"
                                  checked={decisao?.lembrar ?? false}
                                  onChange={(e) =>
                                    atualizarDecisao(sugestao.transacao.id, { lembrar: e.target.checked })
                                  }
                                />
                                Lembrar “{sugestao.transacao.pagador}” como pagador deste aluno
                              </label>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  className="btn btn-sol"
                  disabled={
                    aplicando ||
                    analisando ||
                    !Object.values(decisoes).some((d) => d.aplicar && d.chargeIds.length > 0)
                  }
                  onClick={() => void aplicarConciliacao()}
                >
                  {aplicando ? "Aplicando…" : "Aplicar conciliação"}
                </button>
              </div>
            )}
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

          <h3 className="font-display mt-6 text-2xl text-lago">Pagadores lembrados</h3>
          <p className="mt-2 text-sm text-tinta/65">
            Quem paga por cada aluno. Um pagador pode pagar para vários alunos, e um aluno pode ter
            vários pagadores — cada par é lembrado separadamente.
          </p>
          {aliases.length ? (
            <ul className="mt-3 space-y-2">
              {aliases.map((alias) => (
                <li
                  key={alias.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-lago/10 bg-creme/60 p-3"
                >
                  <p className="text-sm font-bold text-lago">
                    {alias.payerName}{" "}
                    <span className="font-semibold text-tinta/60">paga para {alias.studentName}</span>
                  </p>
                  <button
                    type="button"
                    className="btn btn-creme"
                    disabled={busy}
                    onClick={() =>
                      void runConciliacao({ action: "remover-alias", id: alias.id }, "Pagador esquecido.")
                    }
                  >
                    Esquecer
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-areia p-4 text-sm font-semibold text-tinta/65">
              Nenhum pagador lembrado ainda. Eles aparecem aqui quando você confirma uma conciliação
              marcando “lembrar”.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className="input min-w-0 flex-1"
              value={novoAliasPagador}
              onChange={(e) => setNovoAliasPagador(e.target.value)}
              placeholder="Nome de quem paga (como aparece no extrato)"
              maxLength={120}
            />
            <select
              className="input min-w-0 flex-1"
              value={novoAliasAluno}
              onChange={(e) => setNovoAliasAluno(e.target.value)}
            >
              <option value="">Escolha o aluno…</option>
              {sortedStudents.map((s) => (
                <option key={s.memberId} value={s.memberId}>
                  {s.name} · {s.memberId}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sol"
              disabled={busy || !novoAliasPagador.trim() || !novoAliasAluno}
              onClick={() => void adicionarAlias()}
            >
              Lembrar pagador
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
