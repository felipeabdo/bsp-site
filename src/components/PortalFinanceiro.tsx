"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { displayName } from "@/lib/member-utils";
import type { PublicMember } from "@/lib/members";
import { formatBRL, formatDueDate } from "@/lib/oficina-financeiro";
import { lerTextoRecibo, type OcrProgresso } from "@/lib/recibo-ocr";

/**
 * Portal Financeiro do bloco — aba "Financeiro" da área do integrante.
 * Só para administradores (a aba só existe quando isAdmin; as rotas
 * devolvem 401 sem login e 403 para não-admin).
 *
 * Valores sempre em centavos. Sub-abas: Resumo, Compras do bloco,
 * Inadimplentes e Estatísticas. Gráficos em SVG/CSS puro, sem biblioteca.
 */

const CATEGORIA_LABELS: Record<string, string> = {
  instrumento: "Instrumento",
  figurino: "Figurino",
  transporte: "Transporte",
  evento: "Evento",
  manutencao: "Manutenção",
  outro: "Outro",
};
const CATEGORIAS = ["instrumento", "figurino", "transporte", "evento", "manutencao", "outro"];
const VINCULO_LABELS: Record<string, string> = {
  fundador: "Fundador",
  atual: "Integrante atual",
  ex: "Ex-integrante",
};

type DistribuicaoView = {
  id: number;
  compraId: number;
  memberId: string;
  nome: string;
  valorCents: number;
  status: string;
  pagoEm: string | null;
  baixaId: string | null;
};

type CompraView = {
  id: number;
  descricao: string;
  valorTotalCents: number;
  data: string;
  categoria: string;
  comprovante: string | null;
  imagem: string | null;
  local: string | null;
  motivo: string | null;
  criadoPor: string;
  criadoPorNome: string;
  criadoEm: string;
  distribuicoes: DistribuicaoView[];
  totalDistribuidoCents: number;
  totalPagoCents: number;
  totalPendenteCents: number;
};

type ResumoPortal = {
  entradasCents: number;
  saidasCents: number;
  lucroCents: number;
  sobraDisponivelCents: number;
  compras: number;
  alunos: number;
  distribuicoesPendentes: number;
  valorPendenteCents: number;
  inadimplentes: { portao: { cobrancaAtiva: boolean; motivo: string }; total: number };
  ultimasCompras: CompraView[];
};

type EstatisticasPortal = {
  periodo: { de: string; ate: string; preset: string };
  entradasCents: number;
  saidasCents: number;
  lucroCents: number;
  sobraCents: number;
  sobraDisponivelCents: number;
  entradasPorOrigem: { mensalidade: number; matricula: number; outro: number; partesCompras: number };
  saidasPorCategoria: Record<string, number>;
  contagem: { compras: number; mensalidadesPagas: number; partesPagas: number };
  inadimplencia: {
    valorDevidoCents: number;
    valorVencidoNaoPagoCents: number;
    valorPagoCents: number;
    taxa: number;
    taxaPercentual: number;
  };
};

type ItemInadimplencia = {
  tipo: string;
  descricao: string;
  valorCents: number;
  vencimento: string;
  origem: string;
  referenciaId: number;
};

type InadimplenteView = {
  memberId: string;
  nome: string;
  mesesEmAtraso: number;
  valorVencidoCents: number;
  valorDevidoCents: number;
  itens: ItemInadimplencia[];
};

type RelatorioInadimplente = {
  memberId: string;
  nome: string;
  inadimplente: boolean;
  mesesEmAtraso: number;
  valorVencidoCents: number;
  valorDevidoCents: number;
  valorPagoCents: number;
  itensVencidos: ItemInadimplencia[];
  itensPendentes: ItemInadimplencia[];
  portao: { cobrancaAtiva: boolean; aviso: string };
};

type ReciboView = {
  id: number;
  origem: string;
  status: string;
  memberId: string | null;
  nome: string | null;
  pagadorNome: string | null;
  valorCents: number | null;
  data: string | null;
  referencia: string | null;
  alvoTipo: string | null;
  alvoId: number | null;
  alvoDescricao: string | null;
  arquivoNome: string;
  arquivoTipo: string;
  arquivoData: string;
  textoExtraido: string | null;
  camposExtraidos: {
    valorCents: number | null;
    data: string | null;
    pagador: string | null;
    referencia: string | null;
    fontes: { valor: string; data: string; pagador: string; referencia: string };
  } | null;
  observacao: string | null;
  criadoPor: string;
  criadoEm: string;
  confirmadoPor: string | null;
  confirmadoEm: string | null;
};

type AlvoRecibo = {
  tipo: string;
  id: number;
  memberId: string;
  nome: string;
  descricao: string;
  valorCents: number;
  vencimento: string;
};

const RECIBO_STATUS_LABELS: Record<string, string> = {
  pendente: "Na fila",
  confirmado: "Confirmado",
  "ja-baixado": "Já baixado",
  descartado: "Descartado",
};

/** De onde veio um campo lido do recibo: PDF ("arquivo"), foto por OCR ("ocr") ou digitado ("manual"). */
function rotuloFonteRecibo(fonte: string): string {
  if (fonte === "arquivo") return "extraído do arquivo";
  if (fonte === "ocr") return "lido da foto — confira";
  return "a preencher";
}

type DistribuicaoInput =
  | { tipo: "membros"; memberIds: string[] }
  | { tipo: "grupo"; filtro: { instrumento?: string; joinYear?: number; category?: string; isOficinaStudent?: boolean } }
  | { tipo: "valores"; partes: { memberId: string; valorCents: number }[] };

function hojeYMD(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function addDaysYMD(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00-03:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function monthRange(ymd: string): { de: string; ate: string } {
  const [y, m] = ymd.split("-");
  const last = new Date(Number(y), Number(m), 0).getDate();
  return { de: `${y}-${m}-01`, ate: `${y}-${m}-${String(last).padStart(2, "0")}` };
}

function mesLabel(ymd: string): string {
  const [y, m] = ymd.split("-");
  const nomes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${nomes[Number(m) - 1]}/${String(y).slice(2)}`;
}

function reaisParaCents(valor: string): number | null {
  const n = Number(String(valor).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = (await response.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
  if (!response.ok) throw new Error(data.error ?? "Não foi possível carregar. Tente de novo.");
  return data as T;
}

/* ------------------------------------------------------------ gráficos */

function BarrasTempo({
  pontos,
}: {
  pontos: { rotulo: string; entradas: number; saidas: number }[];
}) {
  const max = Math.max(1, ...pontos.map((p) => Math.max(p.entradas, p.saidas)));
  const w = 680;
  const h = 230;
  const base = 200;
  const topo = 16;
  // Área do gráfico entre x0 e x1: as barras do último ponto ficavam
  // cortadas na borda direita (o slot era calculado sobre a largura
  // total, sem descontar a margem do eixo Y).
  const x0 = 56;
  const x1 = w - 8;
  const escala = (base - topo) / max;
  const slot = (x1 - x0) / Math.max(pontos.length, 1);
  const larguraBarra = Math.min(22, Math.max(6, slot / 4));
  // Rótulo curto do eixo Y ("R$ 2,6 mil"): o formatBRL completo não
  // cabia na margem e era cortado à esquerda.
  const rotuloEixo = (cents: number) =>
    cents >= 100000
      ? `R$ ${(cents / 100000).toFixed(1).replace(".", ",")} mil`
      : `R$ ${Math.round(cents / 100)}`;
  const grades = [0.25, 0.5, 0.75, 1].map((f) => ({ y: base - (base - topo) * f, valor: Math.round(max * f) }));
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Gráfico de entradas e saídas no tempo" className="w-full">
        {grades.map((g) => (
          <g key={g.y}>
            <line x1={x0} x2={x1} y1={g.y} y2={g.y} stroke="#0A1F2D" strokeOpacity={0.1} />
            <text x={x0 - 4} y={g.y + 4} textAnchor="end" fontSize={10} fill="#0A1F2D" fillOpacity={0.6}>
              {rotuloEixo(g.valor)}
            </text>
          </g>
        ))}
        <line x1={x0} x2={x1} y1={base} y2={base} stroke="#0A1F2D" strokeOpacity={0.3} />
        {pontos.map((p, i) => {
          const cx = x0 + slot * i + slot / 2;
          const hEnt = p.entradas * escala;
          const hSai = p.saidas * escala;
          return (
            <g key={p.rotulo}>
              <rect x={cx - larguraBarra - 2} y={base - hEnt} width={larguraBarra} height={Math.max(hEnt, 0)} rx={2} fill="#28799F">
                <title>{`Entradas ${p.rotulo}: ${formatBRL(p.entradas)}`}</title>
              </rect>
              <rect x={cx + 2} y={base - hSai} width={larguraBarra} height={Math.max(hSai, 0)} rx={2} fill="#F9834E">
                <title>{`Saídas ${p.rotulo}: ${formatBRL(p.saidas)}`}</title>
              </rect>
              <text x={cx} y={base + 16} textAnchor="middle" fontSize={10} fill="#0A1F2D" fillOpacity={0.75}>
                {p.rotulo}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="mt-1 flex flex-wrap gap-4 text-xs font-bold text-tinta">
        <span><span className="mr-1 inline-block h-3 w-3 rounded-sm bg-[#28799F] align-[-1px]" /> Entradas</span>
        <span><span className="mr-1 inline-block h-3 w-3 rounded-sm bg-[#F9834E] align-[-1px]" /> Saídas</span>
      </p>
    </div>
  );
}

function BarrasHorizontais({
  itens,
  cor,
}: {
  itens: { rotulo: string; valorCents: number }[];
  cor: string;
}) {
  const total = itens.reduce((acc, i) => acc + i.valorCents, 0);
  if (!total) return <p className="text-sm text-tinta/65">Nada neste período.</p>;
  const max = Math.max(...itens.map((i) => i.valorCents));
  return (
    <ul className="space-y-3">
      {itens.map((item) => (
        <li key={item.rotulo}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-bold text-tinta">{item.rotulo}</span>
            <span className="font-extrabold text-lago">
              {formatBRL(item.valorCents)} · {((item.valorCents / total) * 100).toFixed(1).replace(".", ",")}%
            </span>
          </div>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-lago/10" role="img" aria-label={`${item.rotulo}: ${formatBRL(item.valorCents)}`}>
            <div className="h-full rounded-full" style={{ width: `${(item.valorCents / max) * 100}%`, backgroundColor: cor }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------- formulário de distribuição */

function DistribuicaoForm({
  totalCents,
  members,
  onSubmit,
  busy,
  submitLabel,
}: {
  totalCents: number;
  members: PublicMember[];
  onSubmit: (distribuicao: DistribuicaoInput) => void;
  busy: boolean;
  submitLabel: string;
}) {
  const [modo, setModo] = useState<"membros" | "grupo" | "valores">("membros");
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [filtroInstrumento, setFiltroInstrumento] = useState("");
  const [filtroAno, setFiltroAno] = useState("");
  const [filtroVinculo, setFiltroVinculo] = useState("");
  const [filtroOficina, setFiltroOficina] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});
  const [erro, setErro] = useState("");

  const instrumentos = useMemo(
    () => [...new Set(members.map((m) => m.instrument).filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [members],
  );
  const anos = useMemo(
    () => [...new Set(members.map((m) => m.joinYear))].sort((a, b) => b - a),
    [members],
  );
  const filtradosBusca = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return members.filter((m) => {
      if (!termo) return true;
      const nome = displayName(m).toLowerCase();
      return nome.includes(termo) || m.memberId.includes(termo) || (m.instrument ?? "").toLowerCase().includes(termo);
    });
  }, [members, busca]);

  const grupoPrevia = useMemo(
    () =>
      members.filter((m) => {
        if (filtroInstrumento && m.instrument !== filtroInstrumento) return false;
        if (filtroAno && m.joinYear !== Number(filtroAno)) return false;
        if (filtroVinculo && m.category !== filtroVinculo) return false;
        if (filtroOficina === "sim" && !m.isOficinaStudent) return false;
        if (filtroOficina === "nao" && m.isOficinaStudent) return false;
        return true;
      }),
    [members, filtroInstrumento, filtroAno, filtroVinculo, filtroOficina],
  );

  const somaValores = useMemo(
    () =>
      selecionados.reduce((acc, id) => {
        const cents = reaisParaCents(valores[id] ?? "");
        return acc + (cents ?? 0);
      }, 0),
    [selecionados, valores],
  );

  function alternar(id: string) {
    setSelecionados((atuais) => (atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id]));
  }

  function enviar() {
    setErro("");
    if (modo === "membros") {
      if (!selecionados.length) return setErro("Escolha ao menos um integrante.");
      onSubmit({ tipo: "membros", memberIds: selecionados });
      return;
    }
    if (modo === "grupo") {
      const filtro: { instrumento?: string; joinYear?: number; category?: string; isOficinaStudent?: boolean } = {};
      if (filtroInstrumento) filtro.instrumento = filtroInstrumento;
      if (filtroAno) filtro.joinYear = Number(filtroAno);
      if (filtroVinculo) filtro.category = filtroVinculo;
      if (filtroOficina === "sim") filtro.isOficinaStudent = true;
      if (filtroOficina === "nao") filtro.isOficinaStudent = false;
      if (!grupoPrevia.length) return setErro("Nenhum integrante corresponde a esse filtro.");
      onSubmit({ tipo: "grupo", filtro });
      return;
    }
    if (!selecionados.length) return setErro("Escolha ao menos um integrante e informe o valor de cada um.");
    const partes = selecionados.map((id) => ({ memberId: id, valorCents: reaisParaCents(valores[id] ?? "") ?? 0 }));
    if (partes.some((p) => p.valorCents <= 0)) return setErro("Informe um valor maior que zero para cada integrante.");
    if (partes.reduce((acc, p) => acc + p.valorCents, 0) !== totalCents)
      return setErro(`A soma das partes (${formatBRL(partes.reduce((acc, p) => acc + p.valorCents, 0))}) não fecha com o valor total (${formatBRL(totalCents)}).`);
    onSubmit({ tipo: "valores", partes });
  }

  const porPessoa = selecionados.length ? Math.floor(totalCents / selecionados.length) : 0;

  return (
    <div className="mt-4 rounded-2xl border border-lago/15 bg-creme p-4">
      <p className="text-xs font-black uppercase tracking-wider text-sol-700">Como dividir {formatBRL(totalCents)}</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Modo de distribuição">
        {(
          [
            ["membros", "Pessoas específicas"],
            ["grupo", "Grupo filtrado"],
            ["valores", "Valores por pessoa"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setModo(key)}
            aria-pressed={modo === key}
            className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${modo === key ? "bg-lago text-creme" : "bg-white text-lago ring-1 ring-lago/20 hover:bg-lago/10"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {modo === "membros" && (
        <div className="mt-4">
          <label className="block">
            <span className="field-label">Buscar integrante</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} className="input" placeholder="Nome, ID ou naipe" />
          </label>
          <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-xl bg-white p-2 ring-1 ring-lago/10">
            {filtradosBusca.map((m) => (
              <li key={m.memberId}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-areia">
                  <input type="checkbox" checked={selecionados.includes(m.memberId)} onChange={() => alternar(m.memberId)} className="h-4 w-4 accent-[#F9834E]" />
                  <span className="font-bold text-tinta">{displayName(m)}</span>
                  <span className="text-xs text-tinta/55">{m.memberId} · {m.instrument ?? "sem naipe"} · {m.joinYear}</span>
                </label>
              </li>
            ))}
            {!filtradosBusca.length && <li className="p-2 text-sm text-tinta/65">Nenhum integrante encontrado.</li>}
          </ul>
          <p className="mt-2 text-sm font-bold text-tinta">
            {selecionados.length ? `${selecionados.length} integrante${selecionados.length === 1 ? "" : "s"} — ${formatBRL(porPessoa)} para cada um (centavos restantes vão para os primeiros).` : "Ninguém selecionado ainda."}
          </p>
        </div>
      )}

      {modo === "grupo" && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="field-label">Naipe</span>
            <select value={filtroInstrumento} onChange={(e) => setFiltroInstrumento(e.target.value)} className="input">
              <option value="">Todos os naipes</option>
              {instrumentos.map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Ano de entrada</span>
            <select value={filtroAno} onChange={(e) => setFiltroAno(e.target.value)} className="input">
              <option value="">Todos os anos</option>
              {anos.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Vínculo</span>
            <select value={filtroVinculo} onChange={(e) => setFiltroVinculo(e.target.value)} className="input">
              <option value="">Todos os vínculos</option>
              {Object.entries(VINCULO_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Aluno da oficina</span>
            <select value={filtroOficina} onChange={(e) => setFiltroOficina(e.target.value)} className="input">
              <option value="">Todos</option>
              <option value="sim">Só alunos da oficina</option>
              <option value="nao">Só quem não é aluno</option>
            </select>
          </label>
          <p className="text-sm font-bold text-tinta sm:col-span-2">
            {grupoPrevia.length
              ? `${grupoPrevia.length} integrante${grupoPrevia.length === 1 ? "" : "s"} nesse grupo — ${formatBRL(Math.floor(totalCents / grupoPrevia.length))} para cada um.`
              : "Nenhum integrante corresponde a esse filtro."}
          </p>
        </div>
      )}

      {modo === "valores" && (
        <div className="mt-4">
          <label className="block">
            <span className="field-label">Buscar integrante</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} className="input" placeholder="Nome, ID ou naipe" />
          </label>
          <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto rounded-xl bg-white p-2 ring-1 ring-lago/10">
            {filtradosBusca.map((m) => {
              const ativo = selecionados.includes(m.memberId);
              return (
                <li key={m.memberId} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-areia">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" checked={ativo} onChange={() => alternar(m.memberId)} className="h-4 w-4 shrink-0 accent-[#F9834E]" />
                    <span className="truncate font-bold text-tinta">{displayName(m)} <span className="font-normal text-tinta/55">· {m.memberId}</span></span>
                  </label>
                  {ativo && (
                    <label className="flex items-center gap-1 text-sm font-bold text-tinta">
                      R$
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        value={valores[m.memberId] ?? ""}
                        onChange={(e) => setValores((v) => ({ ...v, [m.memberId]: e.target.value }))}
                        className="input w-28 px-2 py-1"
                        aria-label={`Valor de ${displayName(m)} em reais`}
                      />
                    </label>
                  )}
                </li>
              );
            })}
            {!filtradosBusca.length && <li className="p-2 text-sm text-tinta/65">Nenhum integrante encontrado.</li>}
          </ul>
          <p className="mt-2 text-sm font-bold text-tinta">
            Soma das partes: {formatBRL(somaValores)} de {formatBRL(totalCents)}
            {somaValores === totalCents && somaValores > 0 ? " — fecha com o total." : somaValores > totalCents ? " — passou do total." : " — falta fechar com o total."}
          </p>
        </div>
      )}

      {erro && <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erro}</p>}
      <button type="button" onClick={enviar} disabled={busy} className="btn btn-sol mt-4">
        {busy ? "Salvando…" : submitLabel}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------- componente */

export default function PortalFinanceiro({ members }: { members: PublicMember[] }) {
  const [aba, setAba] = useState<"resumo" | "compras" | "inadimplentes" | "estatisticas" | "recibos">("resumo");
  const [carregando, setCarregando] = useState(true);
  const [erroGeral, setErroGeral] = useState("");
  const [resumo, setResumo] = useState<ResumoPortal | null>(null);
  const [estatMes, setEstatMes] = useState<EstatisticasPortal | null>(null);
  const [compras, setCompras] = useState<CompraView[]>([]);
  const [portao, setPortao] = useState<{ cobrancaAtiva: boolean; motivo: string } | null>(null);
  const [inadimplentes, setInadimplentes] = useState<InadimplenteView[]>([]);

  // Estatísticas: período selecionado + série no tempo.
  const [preset, setPreset] = useState<"dia" | "semana" | "mes" | "periodo">("mes");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [estat, setEstat] = useState<EstatisticasPortal | null>(null);
  const [granularidade, setGranularidade] = useState<"dia" | "semana" | "mes">("mes");
  const [serie, setSerie] = useState<{ rotulo: string; entradas: number; saidas: number }[]>([]);
  const [carregandoSerie, setCarregandoSerie] = useState(false);
  const [erroEstat, setErroEstat] = useState("");

  // Criar compra.
  const [descricao, setDescricao] = useState("");
  const [valorReais, setValorReais] = useState("");
  const [dataCompra, setDataCompra] = useState(hojeYMD());
  const [categoria, setCategoria] = useState("outro");
  const [comprovante, setComprovante] = useState("");
  const [localCompra, setLocalCompra] = useState("");
  const [motivoCompra, setMotivoCompra] = useState("");
  const [imagemCompra, setImagemCompra] = useState<{ dataUrl: string; nome: string } | null>(null);
  const [imagemAmpliada, setImagemAmpliada] = useState<number | null>(null);
  const [comDistribuicao, setComDistribuicao] = useState(false);
  const [salvandoCompra, setSalvandoCompra] = useState(false);
  const [msgCompra, setMsgCompra] = useState("");
  const [erroCompra, setErroCompra] = useState("");

  // Dar baixa / estornar / distribuir compra existente.
  const [expandirCompra, setExpandirCompra] = useState<number | null>(null);
  const [distribuirCompraId, setDistribuirCompraId] = useState<number | null>(null);
  const [baixaIds, setBaixaIds] = useState<Record<number, string>>({});
  const [acaoId, setAcaoId] = useState<number | null>(null);
  const [erroAcao, setErroAcao] = useState("");

  // Recibos (Fase 2): fila para conferir + confirmação manual.
  const [recibos, setRecibos] = useState<ReciboView[]>([]);
  const [alvos, setAlvos] = useState<{ oficina: AlvoRecibo[]; compras: AlvoRecibo[] }>({ oficina: [], compras: [] });
  const [whatsapp, setWhatsapp] = useState<{ conectado: boolean; configurado: boolean; falta: string[] } | null>(null);
  const [arquivoRecibo, setArquivoRecibo] = useState<{ dataUrl: string; nome: string; tipo: string } | null>(null);
  const [enviandoRecibo, setEnviandoRecibo] = useState(false);
  // OCR da foto do recibo: o texto lido no aparelho vai junto no upload
  // e o servidor extrai os campos dele. Se o OCR falhar, o upload segue
  // com os campos "a preencher" — o OCR nunca trava o envio.
  const [textoOcr, setTextoOcr] = useState<string | null>(null);
  const [ocrEstado, setOcrEstado] = useState<OcrProgresso | null>(null);
  const [ocrFalhou, setOcrFalhou] = useState(false);
  const ocrRun = useRef(0);
  const [msgRecibo, setMsgRecibo] = useState("");
  const [erroRecibo, setErroRecibo] = useState("");
  const [expandirRecibo, setExpandirRecibo] = useState<number | null>(null);
  const [confMemberId, setConfMemberId] = useState("");
  const [confValor, setConfValor] = useState("");
  const [confData, setConfData] = useState("");
  const [confRef, setConfRef] = useState("");
  const [confAlvo, setConfAlvo] = useState("");
  const [confirmandoRecibo, setConfirmandoRecibo] = useState(false);

  // Modal de inadimplente.
  const [relatorioId, setRelatorioId] = useState("");
  const [relatorio, setRelatorio] = useState<RelatorioInadimplente | null>(null);
  const [carregandoRelatorio, setCarregandoRelatorio] = useState(false);
  const [erroRelatorio, setErroRelatorio] = useState("");

  const carregarResumo = useCallback(async () => {
    const data = await apiJson<{ resumo: ResumoPortal; estatisticas: EstatisticasPortal }>("/api/financeiro?preset=mes");
    setResumo(data.resumo);
    setEstatMes(data.estatisticas);
  }, []);

  const carregarCompras = useCallback(async () => {
    const data = await apiJson<{ compras: CompraView[] }>("/api/financeiro/compras");
    setCompras(data.compras);
  }, []);

  const carregarInadimplentes = useCallback(async () => {
    const data = await apiJson<{ portao: { cobrancaAtiva: boolean; motivo: string }; inadimplentes: InadimplenteView[] }>(
      "/api/financeiro/inadimplentes",
    );
    setPortao(data.portao);
    setInadimplentes(data.inadimplentes);
  }, []);

  const carregarRecibos = useCallback(async () => {
    const data = await apiJson<{ recibos: ReciboView[]; alvos: { oficina: AlvoRecibo[]; compras: AlvoRecibo[] } }>(
      "/api/financeiro/recibos",
    );
    setRecibos(data.recibos);
    setAlvos(data.alvos);
  }, []);

  const carregarWhatsapp = useCallback(async () => {
    try {
      const data = await apiJson<{ conectado: boolean; configurado: boolean; falta: string[] }>(
        "/api/whatsapp/financeiro/webhook",
      );
      setWhatsapp(data);
    } catch {
      setWhatsapp(null);
    }
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setCarregando(true);
      setErroGeral("");
      try {
        await Promise.all([carregarResumo(), carregarCompras(), carregarInadimplentes(), carregarRecibos(), carregarWhatsapp()]);
      } catch (e) {
        if (!cancelado) setErroGeral(e instanceof Error ? e.message : "Não foi possível carregar o portal financeiro.");
      } finally {
        if (!cancelado) setCarregando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [carregarResumo, carregarCompras, carregarInadimplentes, carregarRecibos, carregarWhatsapp]);

  const carregarEstatisticas = useCallback(async (p: string, d: string, a: string) => {
    setErroEstat("");
    const params = new URLSearchParams({ preset: p });
    if (p === "periodo") {
      params.set("de", d);
      params.set("ate", a);
    }
    const data = await apiJson<{ estatisticas: EstatisticasPortal }>(`/api/financeiro?${params.toString()}`);
    setEstat(data.estatisticas);
  }, []);

  useEffect(() => {
    if (aba !== "estatisticas") return;
    // Período específico só busca quando as duas datas estão preenchidas:
    // sem isso, trocar para "Período específico" disparava um 400 com
    // datas vazias (e um erro no console) antes de o admin digitar.
    if (preset === "periodo" && (!de || !ate)) {
      setErroEstat("");
      return;
    }
    let cancelado = false;
    (async () => {
      try {
        await carregarEstatisticas(preset, de, ate);
      } catch (e) {
        if (!cancelado) setErroEstat(e instanceof Error ? e.message : "Não foi possível carregar as estatísticas.");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [aba, preset, de, ate, carregarEstatisticas]);

  const carregarSerie = useCallback(async (g: "dia" | "semana" | "mes") => {
    setCarregandoSerie(true);
    try {
      const hoje = hojeYMD();
      const faixas: { rotulo: string; de: string; ate: string }[] = [];
      if (g === "dia") {
        for (let i = 13; i >= 0; i--) {
          const dia = addDaysYMD(hoje, -i);
          faixas.push({ rotulo: dia.slice(5).split("-").reverse().join("/"), de: dia, ate: dia });
        }
      } else if (g === "semana") {
        for (let i = 7; i >= 0; i--) {
          const fim = addDaysYMD(hoje, -i * 7);
          const inicio = addDaysYMD(fim, -6);
          faixas.push({ rotulo: inicio.slice(5).split("-").reverse().join("/"), de: inicio, ate: fim });
        }
      } else {
        for (let i = 5; i >= 0; i--) {
          const ref = addDaysYMD(hoje, -i * 31).slice(0, 7);
          const { de: d0, ate: a0 } = monthRange(`${ref}-01`);
          faixas.push({ rotulo: mesLabel(`${ref}-01`), de: d0, ate: a0 });
        }
      }
      const resultados = await Promise.all(
        faixas.map(async (f) => {
          const data = await apiJson<{ estatisticas: EstatisticasPortal }>(
            `/api/financeiro?preset=periodo&de=${f.de}&ate=${f.ate}`,
          );
          return { rotulo: f.rotulo, entradas: data.estatisticas.entradasCents, saidas: data.estatisticas.saidasCents };
        }),
      );
      setSerie(resultados);
    } catch {
      setSerie([]);
    } finally {
      setCarregandoSerie(false);
    }
  }, []);

  useEffect(() => {
    if (aba !== "estatisticas") return;
    void carregarSerie(granularidade);
  }, [aba, granularidade, carregarSerie]);

  // Modal: fechar com Esc.
  useEffect(() => {
    if (!relatorio) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRelatorio(null);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [relatorio]);

  function escolherImagemCompra(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return setErroCompra("A imagem da compra precisa ser JPEG, PNG ou WebP.");
    if (file.size > 2_000_000)
      return setErroCompra("Imagem grande demais (limite de ~2 MB).");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string")
        setImagemCompra({ dataUrl: reader.result, nome: file.name });
    };
    reader.readAsDataURL(file);
  }

  async function criarCompra(distribuicao: DistribuicaoInput | null) {
    setErroCompra("");
    setMsgCompra("");
    const valorTotalCents = reaisParaCents(valorReais);
    if (!descricao.trim()) return setErroCompra("Descreva a compra.");
    if (valorTotalCents === null) return setErroCompra("Informe um valor maior que zero.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataCompra)) return setErroCompra("Informe a data da compra.");
    setSalvandoCompra(true);
    try {
      const data = await apiJson<{ compra: CompraView }>("/api/financeiro/compras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "criar",
          descricao: descricao.trim(),
          valorTotalCents,
          data: dataCompra,
          categoria,
          comprovante: comprovante.trim() || undefined,
          ...(imagemCompra ? { imagem: imagemCompra.dataUrl } : {}),
          ...(localCompra.trim() ? { local: localCompra.trim() } : {}),
          ...(motivoCompra.trim() ? { motivo: motivoCompra.trim() } : {}),
          ...(distribuicao ? { distribuicao } : {}),
        }),
      });
      setCompras((atuais) => [data.compra, ...atuais]);
      setDescricao("");
      setValorReais("");
      setComprovante("");
      setLocalCompra("");
      setMotivoCompra("");
      setImagemCompra(null);
      setComDistribuicao(false);
      setMsgCompra(`Compra “${data.compra.descricao}” criada (${formatBRL(data.compra.valorTotalCents)}).`);
      await carregarResumo();
    } catch (e) {
      setErroCompra(e instanceof Error ? e.message : "Não foi possível criar a compra.");
    } finally {
      setSalvandoCompra(false);
    }
  }

  async function distribuirExistente(compraId: number, distribuicao: DistribuicaoInput) {
    setErroAcao("");
    setAcaoId(compraId);
    try {
      const data = await apiJson<{ compra: CompraView }>("/api/financeiro/compras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "distribuir", compraId, distribuicao }),
      });
      setCompras((atuais) => atuais.map((c) => (c.id === compraId ? data.compra : c)));
      setDistribuirCompraId(null);
      await carregarResumo();
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : "Não foi possível distribuir.");
    } finally {
      setAcaoId(null);
    }
  }

  async function darBaixa(distribuicaoId: number, compraId: number) {
    setErroAcao("");
    setAcaoId(distribuicaoId);
    try {
      await apiJson("/api/financeiro/compras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "dar-baixa",
          distribuicaoId,
          baixaId: baixaIds[compraId]?.trim() || undefined,
        }),
      });
      await Promise.all([carregarCompras(), carregarResumo()]);
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : "Não foi possível dar baixa.");
    } finally {
      setAcaoId(null);
    }
  }

  async function estornarBaixa(distribuicaoId: number) {
    setErroAcao("");
    setAcaoId(distribuicaoId);
    try {
      await apiJson("/api/financeiro/compras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "estornar-baixa", distribuicaoId }),
      });
      await Promise.all([carregarCompras(), carregarResumo()]);
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : "Não foi possível estornar a baixa.");
    } finally {
      setAcaoId(null);
    }
  }

  async function abrirRelatorio(memberId: string) {
    if (!memberId) return;
    setCarregandoRelatorio(true);
    setErroRelatorio("");
    try {
      const data = await apiJson<RelatorioInadimplente>(`/api/financeiro/inadimplentes/${encodeURIComponent(memberId)}`);
      setRelatorio(data);
    } catch (e) {
      setErroRelatorio(e instanceof Error ? e.message : "Não foi possível abrir o relatório.");
    } finally {
      setCarregandoRelatorio(false);
    }
  }

  function escolherArquivoRecibo(file: File | undefined) {
    setErroRecibo("");
    setMsgRecibo("");
    setTextoOcr(null);
    setOcrEstado(null);
    setOcrFalhou(false);
    ocrRun.current += 1;
    if (!file) {
      setArquivoRecibo(null);
      return;
    }
    if (file.size > 2_000_000) {
      setErroRecibo("Arquivo grande demais (limite de ~2 MB).");
      setArquivoRecibo(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const tipo = file.type;
      setArquivoRecibo({ dataUrl, nome: file.name, tipo });
      // Foto: lê o texto por OCR no aparelho, em segundo plano. Se a
      // leitura falhar, o envio segue com os campos "a preencher".
      if (tipo.startsWith("image/")) {
        const run = ocrRun.current;
        void (async () => {
          const res = await lerTextoRecibo(dataUrl, (p) => {
            if (ocrRun.current === run) setOcrEstado(p);
          });
          if (ocrRun.current !== run) return;
          setOcrEstado(null);
          if (res.texto) setTextoOcr(res.texto);
          else setOcrFalhou(true);
        })();
      }
    };
    reader.onerror = () => setErroRecibo("Não consegui ler o arquivo.");
    reader.readAsDataURL(file);
  }

  async function enviarRecibo() {
    if (!arquivoRecibo) return;
    setEnviandoRecibo(true);
    setErroRecibo("");
    setMsgRecibo("");
    try {
      const data = await apiJson<{ recibo: ReciboView }>("/api/financeiro/recibos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload",
          dataUrl: arquivoRecibo.dataUrl,
          nome: arquivoRecibo.nome,
          textoOcr: textoOcr ?? undefined,
        }),
      });
      setRecibos((atuais) => [data.recibo, ...atuais]);
      setArquivoRecibo(null);
      setTextoOcr(null);
      setOcrEstado(null);
      setOcrFalhou(false);
      setMsgRecibo(`Recibo “${data.recibo.arquivoNome}” entrou na fila para conferir. Nada foi baixado.`);
    } catch (e) {
      setErroRecibo(e instanceof Error ? e.message : "Não foi possível enviar o recibo.");
    } finally {
      setEnviandoRecibo(false);
    }
  }

  function abrirRecibo(r: ReciboView) {
    setExpandirRecibo(r.id);
    setErroRecibo("");
    setMsgRecibo("");
    setConfMemberId(r.memberId ?? "");
    const valor = r.valorCents ?? r.camposExtraidos?.valorCents ?? null;
    setConfValor(valor ? (valor / 100).toFixed(2) : "");
    setConfData(r.data ?? r.camposExtraidos?.data ?? hojeYMD());
    setConfRef(r.referencia ?? r.camposExtraidos?.referencia ?? "");
    const alvo = [...alvos.oficina, ...alvos.compras].find(
      (a) => a.memberId === (r.memberId ?? "") && valor !== null && a.valorCents === valor,
    );
    setConfAlvo(alvo ? `${alvo.tipo}:${alvo.id}` : "");
  }

  async function confirmarRecibo() {
    if (!expandirRecibo) return;
    const valorCents = reaisParaCents(confValor);
    const [alvoTipo, alvoIdRaw] = confAlvo.split(":");
    const alvoId = Number(alvoIdRaw);
    setErroRecibo("");
    setMsgRecibo("");
    if (!confMemberId) return setErroRecibo("Escolha quem pagou.");
    if (valorCents === null) return setErroRecibo("Informe um valor maior que zero.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(confData)) return setErroRecibo("Informe a data do pagamento.");
    if ((alvoTipo !== "oficina" && alvoTipo !== "compra") || !Number.isInteger(alvoId))
      return setErroRecibo("Escolha a cobrança ou parte para dar baixa.");
    setConfirmandoRecibo(true);
    try {
      const data = await apiJson<{ recibo: ReciboView; duplicata: { descricao: string } | null }>(
        "/api/financeiro/recibos",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "confirmar",
            reciboId: expandirRecibo,
            memberId: confMemberId,
            valorCents,
            data: confData,
            referencia: confRef.trim() || undefined,
            alvoTipo,
            alvoId,
          }),
        },
      );
      setRecibos((atuais) => atuais.map((r) => (r.id === data.recibo.id ? data.recibo : r)));
      if (data.duplicata) {
        setMsgRecibo(`Já baixado — ${data.recibo.observacao ?? "esse pagamento já tinha entrado por outra via."} Nenhuma baixa nova foi feita.`);
      } else {
        setMsgRecibo(`Baixa feita: ${formatBRL(valorCents)} de ${data.recibo.nome ?? confMemberId}.`);
      }
      setExpandirRecibo(null);
      await Promise.all([carregarCompras(), carregarResumo(), carregarRecibos()]);
    } catch (e) {
      setErroRecibo(e instanceof Error ? e.message : "Não foi possível confirmar o recibo.");
    } finally {
      setConfirmandoRecibo(false);
    }
  }

  async function descartarRecibo(id: number) {
    setErroRecibo("");
    setMsgRecibo("");
    try {
      const data = await apiJson<{ recibo: ReciboView }>("/api/financeiro/recibos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "descartar", reciboId: id }),
      });
      setRecibos((atuais) => atuais.map((r) => (r.id === data.recibo.id ? data.recibo : r)));
      setExpandirRecibo(null);
      setMsgRecibo("Recibo descartado da fila.");
    } catch (e) {
      setErroRecibo(e instanceof Error ? e.message : "Não foi possível descartar o recibo.");
    }
  }

  const topCategorias = useMemo(() => {
    if (!estatMes) return [];
    return Object.entries(estatMes.saidasPorCategoria)
      .map(([categoria, valorCents]) => ({ rotulo: CATEGORIA_LABELS[categoria] ?? categoria, valorCents }))
      .sort((a, b) => b.valorCents - a.valorCents)
      .slice(0, 5);
  }, [estatMes]);

  const entradasOrigem = useMemo(() => {
    if (!estat) return [];
    return [
      { rotulo: "Mensalidades", valorCents: estat.entradasPorOrigem.mensalidade },
      { rotulo: "Matrículas", valorCents: estat.entradasPorOrigem.matricula },
      { rotulo: "Partes de compras pagas", valorCents: estat.entradasPorOrigem.partesCompras },
      { rotulo: "Outras", valorCents: estat.entradasPorOrigem.outro },
    ].filter((i) => i.valorCents > 0);
  }, [estat]);

  const saidasCategoria = useMemo(() => {
    if (!estat) return [];
    return Object.entries(estat.saidasPorCategoria)
      .map(([categoria, valorCents]) => ({ rotulo: CATEGORIA_LABELS[categoria] ?? categoria, valorCents }))
      .sort((a, b) => b.valorCents - a.valorCents);
  }, [estat]);

  const periodoRotulo = estat ? `${formatDueDate(estat.periodo.de)} a ${formatDueDate(estat.periodo.ate)}` : "";

  if (carregando) {
    return (
      <section className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8" aria-label="Portal financeiro">
        <p className="text-sm font-bold text-tinta/65">Carregando o portal financeiro…</p>
      </section>
    );
  }

  if (erroGeral || !resumo) {
    return (
      <section className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-8" aria-label="Portal financeiro">
        <h2 className="font-display text-3xl text-lago">Portal financeiro</h2>
        <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">
          {erroGeral || "Não foi possível carregar o portal financeiro."}
        </p>
      </section>
    );
  }

  const subAbas = [
    { key: "resumo", label: "Resumo" },
    { key: "compras", label: "Compras do bloco" },
    { key: "inadimplentes", label: "Inadimplentes" },
    { key: "estatisticas", label: "Estatísticas" },
    { key: "recibos", label: "Recibos" },
  ] as const;

  return (
    <section className="space-y-5" aria-labelledby="portal-financeiro-title">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-700">Só para a diretoria</p>
        <h2 id="portal-financeiro-title" className="font-display mt-2 text-3xl text-lago sm:text-4xl">Portal financeiro</h2>
        <p className="mt-2 max-w-2xl text-sm text-tinta/65">
          Compras do bloco, quem pagou e quem falta, inadimplentes e estatísticas — tudo do dinheiro do bloco num só lugar. Recibos recebidos entram na fila para conferir antes de dar baixa.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Seções do portal financeiro">
        {subAbas.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={aba === tab.key}
            onClick={() => setAba(tab.key)}
            className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${aba === tab.key ? "bg-lago text-creme" : "bg-white text-lago ring-1 ring-lago/20 hover:bg-lago/10"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ---------------------------------------------------------- resumo */}
      {aba === "resumo" && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <article className="rounded-[2rem] bg-lago p-5 text-creme">
              <p className="text-xs font-black uppercase tracking-wider text-creme/70">Saldo (lucro)</p>
              <p className="font-display mt-2 text-3xl">{formatBRL(resumo.lucroCents)}</p>
              <p className="mt-1 text-xs font-bold text-creme/70">Entradas menos saídas, de todos os tempos.</p>
            </article>
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10">
              <p className="text-xs font-black uppercase tracking-wider text-sol-700">Entradas</p>
              <p className="font-display mt-2 text-3xl text-lago">{formatBRL(resumo.entradasCents)}</p>
              <p className="mt-1 text-xs font-bold text-tinta/55">Mensalidades pagas + partes de compras pagas.</p>
            </article>
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10">
              <p className="text-xs font-black uppercase tracking-wider text-sol-700">Saídas</p>
              <p className="font-display mt-2 text-3xl text-lago">{formatBRL(resumo.saidasCents)}</p>
              <p className="mt-1 text-xs font-bold text-tinta/55">{resumo.compras} compra{resumo.compras === 1 ? "" : "s"} do bloco.</p>
            </article>
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10">
              <p className="text-xs font-black uppercase tracking-wider text-sol-700">Sobra disponível</p>
              <p className="font-display mt-2 text-3xl text-lago">{formatBRL(resumo.sobraDisponivelCents)}</p>
              <p className="mt-1 text-xs font-bold text-tinta/55">
                {resumo.lucroCents < 0 ? "Déficit no momento — sem sobra para dividir." : "Lucro que pode virar dividendo."}
              </p>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
              <h3 className="font-display text-2xl text-lago">A receber</h3>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-areia p-3"><dt className="text-xs font-black uppercase tracking-wider text-sol-700">Partes pendentes</dt><dd className="font-display mt-1 text-2xl text-lago">{resumo.distribuicoesPendentes}</dd></div>
                <div className="rounded-xl bg-areia p-3"><dt className="text-xs font-black uppercase tracking-wider text-sol-700">Valor pendente</dt><dd className="font-display mt-1 text-2xl text-lago">{formatBRL(resumo.valorPendenteCents)}</dd></div>
                <div className="rounded-xl bg-areia p-3"><dt className="text-xs font-black uppercase tracking-wider text-sol-700">Alunos na oficina</dt><dd className="font-display mt-1 text-2xl text-lago">{resumo.alunos}</dd></div>
                <div className="rounded-xl bg-areia p-3"><dt className="text-xs font-black uppercase tracking-wider text-sol-700">Inadimplentes</dt><dd className="font-display mt-1 text-2xl text-lago">{resumo.inadimplentes.total}</dd></div>
              </dl>
              {!resumo.inadimplentes.portao.cobrancaAtiva && (
                <p className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">{resumo.inadimplentes.portao.motivo}</p>
              )}
            </article>
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
              <h3 className="font-display text-2xl text-lago">Top categorias neste mês</h3>
              {estatMes && topCategorias.length ? (
                <div className="mt-4"><BarrasHorizontais itens={topCategorias} cor="#F9834E" /></div>
              ) : (
                <p className="mt-3 text-sm text-tinta/65">Nenhuma compra neste mês ainda.</p>
              )}
              {estatMes && (
                <p className="mt-4 text-sm font-bold text-tinta">
                  Neste mês: entradas {formatBRL(estatMes.entradasCents)} · saídas {formatBRL(estatMes.saidasCents)} · lucro {formatBRL(estatMes.lucroCents)}
                </p>
              )}
            </article>
          </div>

          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Últimas compras</h3>
            {resumo.ultimasCompras.length ? (
              <ul className="mt-3 divide-y divide-tinta/10">
                {resumo.ultimasCompras.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                    <span className="font-bold text-tinta">{c.descricao} <span className="font-normal text-tinta/55">· {formatDueDate(c.data)} · {CATEGORIA_LABELS[c.categoria] ?? c.categoria}</span>{(c.local || c.motivo) && (<span className="block font-normal text-tinta/55">{c.local ? `Onde: ${c.local}` : ""}{c.local && c.motivo ? " · " : ""}{c.motivo ? `Motivo: ${c.motivo}` : ""}</span>)}</span>
                    <span className="font-extrabold text-lago">{formatBRL(c.valorTotalCents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-tinta/65">Nenhuma compra registrada ainda.</p>
            )}
            <button type="button" onClick={() => setAba("compras")} className="mt-3 font-extrabold text-sol-700 underline underline-offset-4">
              Ver todas as compras
            </button>
          </article>
        </div>
      )}

      {/* ---------------------------------------------------------- compras */}
      {aba === "compras" && (
        <div className="space-y-5">
          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Nova compra do bloco</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="field-label">Descrição</span>
                <input value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={200} className="input" placeholder="Ex.: Caixa de som ativa" />
              </label>
              <label className="block">
                <span className="field-label">Valor total (R$)</span>
                <input type="number" min="0.01" step="0.01" inputMode="decimal" value={valorReais} onChange={(e) => setValorReais(e.target.value)} className="input" placeholder="0,00" />
              </label>
              <label className="block">
                <span className="field-label">Data da compra</span>
                <input type="date" value={dataCompra} onChange={(e) => setDataCompra(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="field-label">Categoria</span>
                <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="input">
                  {CATEGORIAS.map((c) => <option key={c} value={c}>{CATEGORIA_LABELS[c]}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Comprovante (link, opcional)</span>
                <input value={comprovante} onChange={(e) => setComprovante(e.target.value)} maxLength={500} className="input" placeholder="https://…" />
              </label>
              <label className="block">
                <span className="field-label">Onde foi feita (opcional)</span>
                <input value={localCompra} onChange={(e) => setLocalCompra(e.target.value)} maxLength={200} className="input" placeholder="Ex.: Loja do Zé, feira livre" />
              </label>
              <label className="block sm:col-span-2">
                <span className="field-label">Motivo da compra (opcional)</span>
                <textarea value={motivoCompra} onChange={(e) => setMotivoCompra(e.target.value)} maxLength={500} rows={2} className="input" placeholder="Ex.: O surdo antigo rachou e não tem conserto" />
              </label>
              <label className="block sm:col-span-2">
                <span className="field-label">Foto da compra (opcional, até ~2 MB)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => escolherImagemCompra(e.target.files?.[0])} className="input" />
              </label>
            </div>
            {imagemCompra && (
              <div className="mt-3 flex items-start gap-3">
                <img src={imagemCompra.dataUrl} alt={`Foto de ${imagemCompra.nome}`} className="h-24 w-auto rounded-xl ring-1 ring-lago/10" />
                <div>
                  <p className="text-sm font-bold text-tinta">{imagemCompra.nome}</p>
                  <button type="button" onClick={() => setImagemCompra(null)} className="font-extrabold text-sol-700 underline underline-offset-4">Remover foto</button>
                </div>
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-sm font-bold text-tinta">
              <input type="checkbox" checked={comDistribuicao} onChange={(e) => setComDistribuicao(e.target.checked)} className="h-4 w-4 accent-[#F9834E]" />
              Distribuir o valor entre os integrantes já na criação
            </label>
            {comDistribuicao && reaisParaCents(valorReais) !== null && (
              <DistribuicaoForm
                totalCents={reaisParaCents(valorReais) ?? 0}
                members={members}
                onSubmit={(d) => void criarCompra(d)}
                busy={salvandoCompra}
                submitLabel="Criar compra com distribuição"
              />
            )}
            {comDistribuicao && reaisParaCents(valorReais) === null && (
              <p className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">Informe o valor total acima para montar a distribuição.</p>
            )}
            {erroCompra && <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroCompra}</p>}
            {msgCompra && <p role="status" className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">{msgCompra}</p>}
            {!comDistribuicao && (
              <button type="button" onClick={() => void criarCompra(null)} disabled={salvandoCompra} className="btn btn-sol mt-4">
                {salvandoCompra ? "Salvando…" : "Criar compra sem distribuição"}
              </button>
            )}
          </article>

          {erroAcao && <p role="alert" className="rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroAcao}</p>}

          <div className="space-y-4">
            {compras.map((compra) => {
              const expandida = expandirCompra === compra.id;
              const distribuindo = distribuirCompraId === compra.id;
              return (
                <article key={compra.id} className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-2xl text-lago">{compra.descricao}</h3>
                      <p className="mt-1 text-sm font-bold text-tinta/65">
                        {formatDueDate(compra.data)} · {CATEGORIA_LABELS[compra.categoria] ?? compra.categoria}
                        {compra.comprovante && (
                          <> · <a href={compra.comprovante} target="_blank" rel="noreferrer" className="font-extrabold text-sol-700 underline underline-offset-4">Comprovante</a></>
                        )}
                      </p>
                    </div>
                    <p className="font-display text-2xl text-lago">{formatBRL(compra.valorTotalCents)}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-start gap-3 text-sm">
                    {compra.imagem ? (
                      <button type="button" onClick={() => setImagemAmpliada(imagemAmpliada === compra.id ? null : compra.id)} aria-label={imagemAmpliada === compra.id ? "Ver foto menor" : "Ampliar foto da compra"} className="shrink-0">
                        <img src={compra.imagem} alt={`Foto de ${compra.descricao}`} className={imagemAmpliada === compra.id ? "max-h-96 w-auto rounded-xl ring-1 ring-lago/10" : "h-20 w-auto rounded-xl ring-1 ring-lago/10"} />
                      </button>
                    ) : (
                      <span className="shrink-0 rounded-xl bg-areia px-3 py-2 font-bold text-tinta/55">Sem foto</span>
                    )}
                    <dl className="min-w-0 flex-1 space-y-1">
                      <div className="flex gap-2"><dt className="shrink-0 font-black text-sol-700">Onde:</dt><dd className="font-bold text-tinta">{compra.local ?? "não informado"}</dd></div>
                      <div className="flex gap-2"><dt className="shrink-0 font-black text-sol-700">Motivo:</dt><dd className="font-bold text-tinta">{compra.motivo ?? "não informado"}</dd></div>
                      <div className="flex gap-2"><dt className="shrink-0 font-black text-sol-700">Criada por:</dt><dd className="font-bold text-tinta">{compra.criadoPorNome}</dd></div>
                    </dl>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                    <div className="rounded-xl bg-areia p-2"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Distribuído</dt><dd className="font-extrabold text-lago">{formatBRL(compra.totalDistribuidoCents)}</dd></div>
                    <div className="rounded-xl bg-areia p-2"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Pago</dt><dd className="font-extrabold text-lago">{formatBRL(compra.totalPagoCents)}</dd></div>
                    <div className="rounded-xl bg-areia p-2"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Falta</dt><dd className="font-extrabold text-lago">{formatBRL(compra.totalPendenteCents)}</dd></div>
                  </dl>
                  {compra.distribuicoes.length ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setExpandirCompra(expandida ? null : compra.id)}
                        aria-expanded={expandida}
                        className="mt-3 font-extrabold text-sol-700 underline underline-offset-4"
                      >
                        {expandida ? "Ocultar quem pagou e quem falta" : `Ver quem pagou e quem falta (${compra.distribuicoes.length} partes)`}
                      </button>
                      {expandida && (
                        <div className="mt-3 space-y-2">
                          <label className="block max-w-xs">
                            <span className="field-label">Referência da baixa (opcional)</span>
                            <input
                              value={baixaIds[compra.id] ?? ""}
                              onChange={(e) => setBaixaIds((v) => ({ ...v, [compra.id]: e.target.value }))}
                              maxLength={120}
                              className="input px-3 py-2 text-sm"
                              placeholder="Ex.: PIX 123, recibo 45"
                            />
                          </label>
                          <ul className="divide-y divide-tinta/10">
                            {compra.distribuicoes.map((d) => (
                              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                                <span className="font-bold text-tinta">
                                  {d.nome} <span className="font-normal text-tinta/55">· {formatBRL(d.valorCents)}{d.pagoEm ? ` · pago em ${formatDueDate(d.pagoEm.slice(0, 10))}` : ""}{d.baixaId ? ` · ${d.baixaId}` : ""}</span>
                                </span>
                                <span className="flex items-center gap-2">
                                  <span className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${d.status === "pago" ? "bg-lago text-creme" : "bg-sol/15 text-sol-700"}`}>
                                    {d.status === "pago" ? "Pago" : "Pendente"}
                                  </span>
                                  {d.status === "pendente" ? (
                                    <button type="button" onClick={() => void darBaixa(d.id, compra.id)} disabled={acaoId === d.id} className="rounded-full bg-lago px-3 py-1.5 text-xs font-extrabold text-creme disabled:opacity-50">
                                      {acaoId === d.id ? "Salvando…" : "Dar baixa"}
                                    </button>
                                  ) : (
                                    <button type="button" onClick={() => void estornarBaixa(d.id)} disabled={acaoId === d.id} className="rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-lago ring-1 ring-lago/20 disabled:opacity-50">
                                      {acaoId === d.id ? "Salvando…" : "Estornar"}
                                    </button>
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-3">
                      <p className="text-sm font-bold text-tinta/65">Ainda sem distribuição — o valor não foi dividido entre ninguém.</p>
                      {!distribuindo && (
                        <button type="button" onClick={() => setDistribuirCompraId(compra.id)} className="btn btn-lago btn-sm mt-2">
                          Distribuir esta compra
                        </button>
                      )}
                      {distribuindo && (
                        <DistribuicaoForm
                          totalCents={compra.valorTotalCents}
                          members={members}
                          onSubmit={(d) => void distribuirExistente(compra.id, d)}
                          busy={acaoId === compra.id}
                          submitLabel="Distribuir"
                        />
                      )}
                    </div>
                  )}
                </article>
              );
            })}
            {!compras.length && (
              <p className="rounded-[2rem] bg-white p-5 text-sm font-semibold text-tinta/65 shadow-sm ring-1 ring-tinta/10">
                Nenhuma compra registrada ainda. Use o formulário acima para registrar a primeira.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- recibos */}
      {aba === "recibos" && (
        <div className="space-y-5">
          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Enviar recibo</h3>
            <p className="mt-2 text-sm text-tinta/65">
              Foto ou PDF do comprovante (até ~2 MB). O recibo entra na fila abaixo para conferir — nada é baixado
              automaticamente. De PDF com texto legível o site lê valor, data, pagador e referência; de foto, a
              leitura é feita por OCR no seu aparelho — pode errar (foto torta, borrada ou com luz ruim), então
              confira os campos na fila abaixo.
            </p>
            <label className="mt-4 block">
              <span className="field-label">Arquivo do recibo</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
                onChange={(e) => escolherArquivoRecibo(e.target.files?.[0])}
                className="input"
              />
            </label>
            {arquivoRecibo && (
              <div className="mt-4">
                {arquivoRecibo.tipo.startsWith("image/") ? (
                  <img src={arquivoRecibo.dataUrl} alt={`Prévia de ${arquivoRecibo.nome}`} className="max-h-80 w-auto rounded-xl ring-1 ring-lago/10" />
                ) : (
                  <a href={arquivoRecibo.dataUrl} target="_blank" rel="noreferrer" className="font-extrabold text-sol-700 underline underline-offset-4">
                    Abrir a prévia do PDF ({arquivoRecibo.nome})
                  </a>
                )}
                <p className="mt-2 text-sm font-bold text-tinta">{arquivoRecibo.nome}</p>
              </div>
            )}
            {arquivoRecibo?.tipo.startsWith("image/") && ocrEstado && (
              <p role="status" className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">
                {ocrEstado.fase === "baixando"
                  ? "Baixando o leitor de texto… (só na primeira vez, depois fica guardado)"
                  : `Lendo a foto… ${Math.round(ocrEstado.progresso * 100)}%`}
              </p>
            )}
            {arquivoRecibo?.tipo.startsWith("image/") && !ocrEstado && textoOcr && (
              <p role="status" className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">
                Foto lida — os campos vão preenchidos na fila abaixo. Confira antes de dar baixa: a leitura pode errar.
              </p>
            )}
            {arquivoRecibo?.tipo.startsWith("image/") && !ocrEstado && ocrFalhou && (
              <p role="status" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">
                Não consegui ler esta foto — preencha os campos olhando a prévia na fila abaixo.
              </p>
            )}
            {erroRecibo && <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroRecibo}</p>}
            {msgRecibo && <p role="status" className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">{msgRecibo}</p>}
            <button type="button" onClick={() => void enviarRecibo()} disabled={!arquivoRecibo || enviandoRecibo} className="btn btn-sol mt-4 disabled:opacity-50">
              {enviandoRecibo ? "Enviando…" : "Enviar para a fila"}
            </button>
          </article>

          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">WhatsApp do financeiro</h3>
            {whatsapp === null ? (
              <p className="mt-2 text-sm text-tinta/65">Verificando o estado do WhatsApp…</p>
            ) : (
              <>
                <p className="mt-2 text-sm font-bold text-tinta">
                  {whatsapp.conectado
                    ? "WhatsApp conectado."
                    : "WhatsApp não conectado — o endpoint está pronto para receber, mas a conexão ao vivo ainda não foi ligada."}
                </p>
                {whatsapp.falta.length > 0 && (
                  <>
                    <p className="mt-2 text-sm text-tinta/65">Para ligar de verdade, ainda falta:</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-tinta/75">
                      {whatsapp.falta.map((item) => <li key={item}>{item}</li>)}
                      <li>Número de WhatsApp Business do bloco e registro desta URL como webhook na Meta.</li>
                    </ul>
                  </>
                )}
              </>
            )}
          </article>

          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Fila de recibos para conferir</h3>
            {recibos.length ? (
              <ul className="mt-4 space-y-4">
                {recibos.map((r) => {
                  const expandido = expandirRecibo === r.id;
                  const campos = r.camposExtraidos;
                  return (
                    <li key={r.id} className="rounded-2xl bg-areia p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-extrabold text-lago">
                            Recibo #{r.id} · {r.arquivoNome}{" "}
                            <span className="font-normal text-tinta/55">· {r.origem === "whatsapp" ? "WhatsApp" : "Upload"} · {formatDueDate(r.criadoEm.slice(0, 10))}</span>
                          </p>
                          <p className="mt-1 text-sm font-bold text-tinta/75">
                            {r.valorCents ? formatBRL(r.valorCents) : "valor a conferir"}
                            {r.data ? ` · ${formatDueDate(r.data)}` : ""}
                            {r.nome ? ` · ${r.nome}` : r.pagadorNome ? ` · ${r.pagadorNome}` : ""}
                            {r.alvoDescricao ? ` · ${r.alvoDescricao}` : ""}
                          </p>
                          {r.observacao && <p className="mt-1 text-sm font-bold text-lago">{r.observacao}</p>}
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${r.status === "confirmado" ? "bg-lago text-creme" : r.status === "ja-baixado" ? "bg-[#28799F]/15 text-lago" : r.status === "descartado" ? "bg-tinta/10 text-tinta/55" : "bg-sol/15 text-sol-700"}`}>
                          {RECIBO_STATUS_LABELS[r.status] ?? r.status}
                        </span>
                      </div>
                      {r.status === "pendente" && (
                        <button type="button" onClick={() => (expandido ? setExpandirRecibo(null) : abrirRecibo(r))} aria-expanded={expandido} className="mt-3 font-extrabold text-sol-700 underline underline-offset-4">
                          {expandido ? "Fechar conferência" : "Conferir e dar baixa"}
                        </button>
                      )}
                      {expandido && r.status === "pendente" && (
                        <div className="mt-4 grid gap-4 lg:grid-cols-2">
                          <div>
                            {r.arquivoTipo.startsWith("image/") ? (
                              <img src={r.arquivoData} alt={`Recibo #${r.id}`} className="max-h-96 w-auto rounded-xl ring-1 ring-lago/10" />
                            ) : (
                              <a href={r.arquivoData} target="_blank" rel="noreferrer" className="font-extrabold text-sol-700 underline underline-offset-4">
                                Abrir o PDF do recibo
                              </a>
                            )}
                            {campos && (
                              <dl className="mt-3 space-y-1 text-sm">
                                <div className="flex justify-between gap-2"><dt className="font-bold text-tinta/65">Valor lido</dt><dd className="font-extrabold text-lago">{campos.valorCents ? `${formatBRL(campos.valorCents)} · ${rotuloFonteRecibo(campos.fontes.valor)}` : "a preencher"}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-bold text-tinta/65">Data lida</dt><dd className="font-extrabold text-lago">{campos.data ? `${formatDueDate(campos.data)} · ${rotuloFonteRecibo(campos.fontes.data)}` : "a preencher"}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-bold text-tinta/65">Pagador lido</dt><dd className="font-extrabold text-lago">{campos.pagador ? `${campos.pagador} · ${rotuloFonteRecibo(campos.fontes.pagador)}` : "a preencher"}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-bold text-tinta/65">Referência lida</dt><dd className="font-extrabold text-lago">{campos.referencia ? `${campos.referencia} · ${rotuloFonteRecibo(campos.fontes.referencia)}` : "a preencher"}</dd></div>
                              </dl>
                            )}
                            {r.textoExtraido && (
                              <details className="mt-3 text-sm">
                                <summary className="cursor-pointer font-extrabold text-sol-700">
                                  {r.arquivoTipo.startsWith("image/") ? "Texto lido da foto (OCR)" : "Texto lido do PDF"}
                                </summary>
                                <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-xs text-tinta/75">{r.textoExtraido.slice(0, 2000)}</p>
                              </details>
                            )}
                            {!r.textoExtraido && r.arquivoTipo === "application/pdf" && (
                              <p className="mt-3 text-sm text-tinta/65">Este PDF não tem texto legível (pode ser escaneado): preencha os campos à mão.</p>
                            )}
                            {r.arquivoTipo.startsWith("image/") && r.textoExtraido && (
                              <p className="mt-3 text-sm text-tinta/65">Texto lido da foto por OCR no aparelho — confira os campos, a leitura pode errar.</p>
                            )}
                            {r.arquivoTipo.startsWith("image/") && !r.textoExtraido && (
                              <p className="mt-3 text-sm text-tinta/65">Não consegui ler esta foto — preencha os campos olhando a prévia.</p>
                            )}
                          </div>
                          <div className="space-y-3">
                            <label className="block">
                              <span className="field-label">Quem pagou</span>
                              <select value={confMemberId} onChange={(e) => setConfMemberId(e.target.value)} className="input">
                                <option value="">Escolha o integrante…</option>
                                {members.map((m) => (
                                  <option key={m.memberId} value={m.memberId}>{displayName(m)} · {m.memberId}</option>
                                ))}
                              </select>
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                              <label className="block">
                                <span className="field-label">Valor (R$)</span>
                                <input type="number" min="0.01" step="0.01" inputMode="decimal" value={confValor} onChange={(e) => setConfValor(e.target.value)} className="input" placeholder="0,00" />
                              </label>
                              <label className="block">
                                <span className="field-label">Data do pagamento</span>
                                <input type="date" value={confData} onChange={(e) => setConfData(e.target.value)} className="input" />
                              </label>
                            </div>
                            <label className="block">
                              <span className="field-label">Referência (opcional)</span>
                              <input value={confRef} onChange={(e) => setConfRef(e.target.value)} maxLength={120} className="input" placeholder="Ex.: TxId do Pix" />
                            </label>
                            <label className="block">
                              <span className="field-label">Dar baixa em</span>
                              <select value={confAlvo} onChange={(e) => setConfAlvo(e.target.value)} className="input">
                                <option value="">Escolha a cobrança ou parte…</option>
                                <optgroup label="Cobranças da oficina">
                                  {alvos.oficina.map((a) => (
                                    <option key={`oficina-${a.id}`} value={`oficina:${a.id}`}>{a.nome} · {a.descricao} · {formatBRL(a.valorCents)} · vence {formatDueDate(a.vencimento)}</option>
                                  ))}
                                </optgroup>
                                <optgroup label="Partes de compras do bloco">
                                  {alvos.compras.map((a) => (
                                    <option key={`compra-${a.id}`} value={`compra:${a.id}`}>{a.nome} · {a.descricao} · {formatBRL(a.valorCents)} · {formatDueDate(a.vencimento)}</option>
                                  ))}
                                </optgroup>
                              </select>
                            </label>
                            <p className="text-sm text-tinta/65">
                              A baixa só acontece quando você confirma aqui — e uma única vez: se esse pagamento já
                              entrou pelo extrato ou manualmente, o recibo é marcado como “Já baixado” e nada se duplica.
                            </p>
                            {erroRecibo && <p role="alert" className="rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroRecibo}</p>}
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => void confirmarRecibo()} disabled={confirmandoRecibo} className="btn btn-sol disabled:opacity-50">
                                {confirmandoRecibo ? "Confirmando…" : "Confirmar e dar baixa"}
                              </button>
                              <button type="button" onClick={() => void descartarRecibo(r.id)} disabled={confirmandoRecibo} className="btn btn-lago disabled:opacity-50">
                                Descartar recibo
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-tinta/65">Nenhum recibo na fila ainda. Envie o primeiro acima.</p>
            )}
          </article>
        </div>
      )}

      {/* --------------------------------------------------- inadimplentes */}
      {aba === "inadimplentes" && (
        <div className="space-y-5">
          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Inadimplentes</h3>
            {portao && !portao.cobrancaAtiva && (
              <p className="mt-3 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">{portao.motivo}</p>
            )}
            {inadimplentes.length ? (
              <ul className="mt-4 divide-y divide-tinta/10">
                {inadimplentes.map((p) => (
                  <li key={p.memberId} className="py-3">
                    <button type="button" onClick={() => void abrirRelatorio(p.memberId)} className="flex w-full flex-wrap items-baseline justify-between gap-2 text-left">
                      <span className="font-extrabold text-sol-700 underline underline-offset-4">{p.nome}</span>
                      <span className="text-sm font-bold text-tinta">
                        deve {formatBRL(p.valorVencidoCents)} · {p.mesesEmAtraso} {p.mesesEmAtraso === 1 ? "mês" : "meses"} em atraso
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-tinta/70">
                Ninguém está inadimplente no momento — e isso é por desenho: enquanto os pagamentos não estiverem ativos, nenhuma
                cobrança ou parte de compra conta como inadimplência real e ninguém é suspenso. Quando o pagamento for integrado,
                quem estiver com valores vencidos não pagos vai aparecer aqui, com o quanto deve e os meses em atraso. Toque no
                nome de um integrante abaixo para conferir o relatório dele.
              </p>
            )}
          </article>

          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Consultar relatório de um integrante</h3>
            <p className="mt-2 text-sm text-tinta/65">
              O relatório mostra o cálculo real (meses em atraso, valores vencidos e pendentes). Com os pagamentos ainda
              inativos, ele vem marcado com o aviso de que não caracteriza inadimplência real — serve para validar com dados de teste.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className="block min-w-64 flex-1">
                <span className="field-label">Integrante</span>
                <select value={relatorioId} onChange={(e) => setRelatorioId(e.target.value)} className="input">
                  <option value="">Escolha um integrante…</option>
                  {members.map((m) => (
                    <option key={m.memberId} value={m.memberId}>{displayName(m)} · {m.memberId}</option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => void abrirRelatorio(relatorioId)} disabled={!relatorioId || carregandoRelatorio} className="btn btn-sol disabled:opacity-50">
                {carregandoRelatorio ? "Abrindo…" : "Ver relatório"}
              </button>
            </div>
            {erroRelatorio && <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroRelatorio}</p>}
          </article>
        </div>
      )}

      {/* ---------------------------------------------------- estatísticas */}
      {aba === "estatisticas" && (
        <div className="space-y-5">
          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <h3 className="font-display text-2xl text-lago">Período</h3>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Período das estatísticas">
              {(
                [
                  ["dia", "Hoje"],
                  ["semana", "Últimos 7 dias"],
                  ["mes", "Este mês"],
                  ["periodo", "Período específico"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPreset(key)}
                  aria-pressed={preset === key}
                  className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${preset === key ? "bg-lago text-creme" : "bg-white text-lago ring-1 ring-lago/20 hover:bg-lago/10"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {preset === "periodo" && (
              <div className="mt-4 grid max-w-md grid-cols-2 gap-3">
                <label className="block">
                  <span className="field-label">Data inicial</span>
                  <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="input" />
                </label>
                <label className="block">
                  <span className="field-label">Data final</span>
                  <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="input" />
                </label>
              </div>
            )}
            {erroEstat && <p role="alert" className="mt-3 rounded-xl bg-sol/10 p-3 text-sm font-bold text-sol-700">{erroEstat}</p>}
            {estat && (
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl bg-areia p-4"><p className="text-xs font-black uppercase tracking-wider text-sol-700">Entradas · {periodoRotulo}</p><p className="font-display mt-1 text-2xl text-lago">{formatBRL(estat.entradasCents)}</p></div>
                <div className="rounded-2xl bg-areia p-4"><p className="text-xs font-black uppercase tracking-wider text-sol-700">Saídas</p><p className="font-display mt-1 text-2xl text-lago">{formatBRL(estat.saidasCents)}</p></div>
                <div className="rounded-2xl bg-areia p-4"><p className="text-xs font-black uppercase tracking-wider text-sol-700">Lucro</p><p className="font-display mt-1 text-2xl text-lago">{formatBRL(estat.lucroCents)}</p></div>
                <div className="rounded-2xl bg-areia p-4"><p className="text-xs font-black uppercase tracking-wider text-sol-700">Sobra / dividendos</p><p className="font-display mt-1 text-2xl text-lago">{formatBRL(estat.sobraDisponivelCents)}</p><p className="text-xs font-bold text-tinta/55">{estat.contagem.compras} compra{estat.contagem.compras === 1 ? "" : "s"} · {estat.contagem.mensalidadesPagas} mensalidades pagas · {estat.contagem.partesPagas} partes pagas</p></div>
              </div>
            )}
          </article>

          <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-2xl text-lago">Entradas × saídas no tempo</h3>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Granularidade do gráfico">
                {(
                  [
                    ["dia", "Dia a dia"],
                    ["semana", "Semana a semana"],
                    ["mes", "Mês a mês"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setGranularidade(key)}
                    aria-pressed={granularidade === key}
                    className={`rounded-full px-3 py-1.5 text-xs font-extrabold transition ${granularidade === key ? "bg-lago text-creme" : "bg-white text-lago ring-1 ring-lago/20 hover:bg-lago/10"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {carregandoSerie ? (
              <p className="mt-4 text-sm font-bold text-tinta/65">Carregando o gráfico…</p>
            ) : serie.length ? (
              <div className="mt-4"><BarrasTempo pontos={serie} /></div>
            ) : (
              <p className="mt-4 text-sm text-tinta/65">Não foi possível montar o gráfico neste momento.</p>
            )}
          </article>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
              <h3 className="font-display text-2xl text-lago">Saídas por categoria</h3>
              <div className="mt-4"><BarrasHorizontais itens={saidasCategoria} cor="#F9834E" /></div>
            </article>
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
              <h3 className="font-display text-2xl text-lago">Entradas por origem</h3>
              <div className="mt-4"><BarrasHorizontais itens={entradasOrigem} cor="#28799F" /></div>
            </article>
          </div>

          {estat && (
            <article className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-tinta/10 sm:p-6">
              <h3 className="font-display text-2xl text-lago">Taxa de inadimplência</h3>
              <p className="mt-2 text-sm text-tinta/65">
                Fração do valor devido no período que está vencida e não paga. Devido {formatBRL(estat.inadimplencia.valorDevidoCents)} · vencido não pago {formatBRL(estat.inadimplencia.valorVencidoNaoPagoCents)} · pago {formatBRL(estat.inadimplencia.valorPagoCents)}.
              </p>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-4 flex-1 overflow-hidden rounded-full bg-lago/10" role="img" aria-label={`Taxa de inadimplência: ${estat.inadimplencia.taxaPercentual}%`}>
                  <div className="h-full rounded-full bg-sol" style={{ width: `${Math.min(estat.inadimplencia.taxaPercentual, 100)}%` }} />
                </div>
                <span className="font-display text-2xl text-lago">{String(estat.inadimplencia.taxaPercentual).replace(".", ",")}%</span>
              </div>
            </article>
          )}
        </div>
      )}

      {/* --------------------------------------------- modal do relatório */}
      {relatorio && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="relatorio-title">
          <div className="absolute inset-0 bg-[#0E2E3E]/50" onClick={() => setRelatorio(null)} aria-hidden="true" />
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem] sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.16em] text-sol-700">Relatório do integrante</p>
                <h3 id="relatorio-title" className="font-display mt-1 text-3xl text-lago">{relatorio.nome}</h3>
                <p className="mt-1 text-sm font-bold text-tinta/65">ID {relatorio.memberId}</p>
              </div>
              <button type="button" onClick={() => setRelatorio(null)} aria-label="Fechar relatório" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-tinta transition hover:bg-sol-100">
                <span aria-hidden="true" className="text-2xl leading-none">×</span>
              </button>
            </div>
            {relatorio.portao.aviso && (
              <p className="mt-4 rounded-xl bg-lago/10 p-3 text-sm font-bold text-lago">{relatorio.portao.aviso}</p>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div className="rounded-xl bg-areia p-3"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Meses em atraso</dt><dd className="font-display mt-1 text-2xl text-lago">{relatorio.mesesEmAtraso}</dd></div>
              <div className="rounded-xl bg-areia p-3"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Valor vencido</dt><dd className="font-display mt-1 text-2xl text-lago">{formatBRL(relatorio.valorVencidoCents)}</dd></div>
              <div className="rounded-xl bg-areia p-3"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Valor devido</dt><dd className="font-display mt-1 text-2xl text-lago">{formatBRL(relatorio.valorDevidoCents)}</dd></div>
              <div className="rounded-xl bg-areia p-3"><dt className="text-[10px] font-black uppercase tracking-wider text-sol-700">Valor pago</dt><dd className="font-display mt-1 text-2xl text-lago">{formatBRL(relatorio.valorPagoCents)}</dd></div>
            </dl>
            <h4 className="font-display mt-6 text-2xl text-lago">Itens vencidos não pagos</h4>
            {relatorio.itensVencidos.length ? (
              <ul className="mt-2 divide-y divide-tinta/10 text-sm">
                {relatorio.itensVencidos.map((item, i) => (
                  <li key={`${item.origem}-${item.referenciaId}-${i}`} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="font-bold text-tinta">{item.descricao} <span className="font-normal text-tinta/55">· vence {formatDueDate(item.vencimento)} · {item.origem === "oficina" ? "oficina" : "compra do bloco"}</span></span>
                    <span className="font-extrabold text-lago">{formatBRL(item.valorCents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-tinta/65">Nenhum item vencido.</p>
            )}
            <h4 className="font-display mt-6 text-2xl text-lago">Itens pendentes</h4>
            {relatorio.itensPendentes.length ? (
              <ul className="mt-2 divide-y divide-tinta/10 text-sm">
                {relatorio.itensPendentes.map((item, i) => (
                  <li key={`${item.origem}-${item.referenciaId}-${i}`} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="font-bold text-tinta">{item.descricao} <span className="font-normal text-tinta/55">· vence {formatDueDate(item.vencimento)} · {item.origem === "oficina" ? "oficina" : "compra do bloco"}</span></span>
                    <span className="font-extrabold text-lago">{formatBRL(item.valorCents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-tinta/65">Nenhum item pendente.</p>
            )}
            <button type="button" onClick={() => setRelatorio(null)} className="btn btn-lago mt-6">Fechar</button>
          </div>
        </div>
      )}
    </section>
  );
}
