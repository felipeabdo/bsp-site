"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CloseIcon, ScreenShareIcon } from "@/components/BspIcons";
import {
  KEY_SETUP,
  attributeSpeakersWithAudio,
  checkAiConfigured,
  checkTranscribeConfigured,
  deleteCallRecord,
  deriveSpeakers,
  downloadText,
  downloadBlob,
  formatDurationMs,
  loadCallRecord,
  recordToText,
  saveCallRecord,
  summarizeTranscript,
  transcribeAudio,
  transcriptToText,
  turnDisplayName,
  type CallEndedInfo,
  type CallRecord,
  type CallSummary,
  type CallTranscript,
  type TranscribeConfigured,
} from "@/lib/chat-call-recording";

/**
 * Painel pós-reunião: o que fazer com a gravação da chamada que acabou.
 *
 * O vídeo nunca passa pelo site: no computador, a gravação local do Jitsi
 * já foi salva pelo navegador no aparelho de quem gravou; no celular, o
 * vídeo (só da própria pessoa) está na memória deste aparelho até ser
 * baixado ou descartado. Aqui dá para baixar, descartar de verdade,
 * transcrever com quem fala e pedir a avaliação da IA (Groq).
 * Transcrição e resumo ficam guardados só neste aparelho (IndexedDB) e
 * podem ser baixados como .txt.
 *
 * Quem falou: os nomes já vêm atribuídos automaticamente — pela linha do
 * tempo da chamada (o Jitsi diz quem estava falando em cada momento),
 * pela atividade de voz de quem gravou (áudio do microfone captado em
 * paralelo) ou, sem elas, por palpite (quem falou primeiro é quem gravou).
 * Quando for palpite, a tela pede para conferir e trocar num toque. A
 * AssemblyAI dá US$ 50 em créditos uma única vez (não renovam); quando
 * acabam, a rota usa sozinha a Groq (reserva gratuita, limite diário que
 * renova) e a tela avisa qual serviço foi usado — e qual método separou
 * quem fala.
 */

function SetupSteps({ kind }: { kind: "assemblyai" | "groq" }) {
  const setup = KEY_SETUP[kind];
  return (
    <div className="rounded-2xl border border-white/15 bg-white/5 p-3 text-left">
      <p className="text-sm font-extrabold">Para ligar: chave gratuita da {setup.name}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs font-semibold leading-relaxed text-white/75">
        {setup.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <a
        href={setup.url}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-block rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]"
      >
        Criar a chave gratuita
      </a>
      <p className="mt-2 text-[11px] font-semibold text-white/50">
        A chave fica só nas variáveis de ambiente do servidor — nunca no
        código nem no GitHub.
      </p>
    </div>
  );
}

export default function CallRecordingPanel({
  callId,
  conversationId,
  title,
  ended,
  participantNames,
  onClose,
}: {
  callId: number;
  conversationId: number;
  title: string;
  ended: CallEndedInfo;
  /** Nomes para sugerir na hora de atribuir os rótulos (ex.: ["Você", "Xéu"]). */
  participantNames: string[];
  onClose: () => void;
}) {
  const [transcribeStatus, setTranscribeStatus] = useState<TranscribeConfigured | null>(null);
  const [summaryConfigured, setSummaryConfigured] = useState<boolean | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState("");
  const [transcript, setTranscript] = useState<CallTranscript | null>(null);
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
  const [partialTranscript, setPartialTranscript] = useState<CallTranscript | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorSetup, setErrorSetup] = useState<string[] | null>(null);
  const [errorSetupKind, setErrorSetupKind] = useState<"assemblyai" | "groq" | null>(null);
  const [discarded, setDiscarded] = useState(false);
  const [savedNote, setSavedNote] = useState("");
  // O vídeo da própria pessoa vive na memória: o link de download é
  // derivado do blob (sem setState dentro de efeito) e revogado ao fechar
  // ou descartar (nada fica no servidor nem no banco).
  const videoUrl = useMemo(
    () => (ended.selfVideoBlob ? URL.createObjectURL(ended.selfVideoBlob) : null),
    [ended.selfVideoBlob],
  );
  const audioUrl = useMemo(
    () => (ended.selfAudioBlob ? URL.createObjectURL(ended.selfAudioBlob) : null),
    [ended.selfAudioBlob],
  );
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [videoUrl, audioUrl]);

  // Chaves configuradas? (Só diz sim/não e qual serviço vai transcrever;
  // a chave nunca vem para o navegador.)
  useEffect(() => {
    let cancelled = false;
    void checkTranscribeConfigured().then((value) => {
      if (!cancelled) setTranscribeStatus(value);
    });
    void checkAiConfigured("summary").then((value) => {
      if (!cancelled) setSummaryConfigured(value);
    });
    // Se esta chamada já foi transcrita antes neste aparelho, mostra de novo.
    void loadCallRecord(callId)
      .then((record) => {
        if (cancelled || !record) return;
        if (record.transcript) setTranscript(record.transcript);
        if (record.summary) setSummary(record.summary);
        if (record.speakerNames) setSpeakerNames(record.speakerNames);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [callId]);

  const persist = useCallback(
    async (patch: Partial<CallRecord>) => {
      const record: CallRecord = {
        callId,
        conversationId,
        title,
        endedAt: ended.endedAt,
        source: ended.source,
        status: "recorded",
        transcript: transcript ?? undefined,
        summary: summary ?? undefined,
        speakerNames,
        ...patch,
      };
      try {
        await saveCallRecord(record);
        setSavedNote("Guardado só neste aparelho.");
      } catch {
        setSavedNote("Não consegui guardar neste aparelho, mas dá para baixar o .txt.");
      }
    },
    [callId, conversationId, title, ended.endedAt, ended.source, transcript, summary, speakerNames],
  );

  // Linhas da transcrição com os marcadores de tela compartilhada no
  // meio, em ordem cronológica (mesmo relógio [min:seg] das falas): quem
  // for ler depois vê quando alguém apresentou algo e o que foi falado
  // durante.
  const transcriptRows = useMemo(() => {
    if (!transcript) return [];
    const rows: (
      | {
          kind: "turn";
          key: string;
          at: number;
          turn: CallTranscript["turns"][number];
        }
      | { kind: "share"; key: string; at: number; text: string }
    )[] = transcript.turns.map((turn, index) => ({
      kind: "turn" as const,
      key: `turn-${turn.start}-${index}`,
      at: turn.start,
      turn,
    }));
    for (const [index, share] of (transcript.screenShareTimeline ?? []).entries()) {
      if (share.end <= share.start) continue;
      rows.push({
        kind: "share",
        key: `share-start-${index}`,
        at: share.start,
        text: `${share.name} começou a compartilhar a tela`,
      });
      rows.push({
        kind: "share",
        key: `share-end-${index}`,
        at: share.end,
        text: `${share.name} parou de compartilhar a tela`,
      });
    }
    rows.sort((a, b) => a.at - b.at);
    return rows;
  }, [transcript]);

  /** Atribui os nomes de quem falou (linha do tempo do Jitsi, voz de quem gravou ou palpite). */
  async function attributeTranscript(result: CallTranscript): Promise<CallTranscript> {
    return attributeSpeakersWithAudio(result, {
      recorderName: ended.recorderName ?? participantNames[0] ?? "Você",
      participants:
        ended.participants && ended.participants.length > 0
          ? ended.participants.map((participant) => participant.name)
          : participantNames,
      source: ended.source,
      recorderAudioBlob: ended.recorderAudioBlob,
      dominantSpeakerTimeline: ended.dominantSpeakerTimeline,
    });
  }

  async function handleTranscribe() {
    // Na gravação do Jitsi e na do gravador de tela do aparelho, o áudio
    // é o vídeo que o usuário escolhe (o que o navegador baixou no
    // computador, ou o da galeria no celular); o áudio paralelo do
    // microfone serve só para identificar quem falou, nunca para
    // transcrever.
    const audio =
      ended.source === "jitsi" || ended.source === "native"
        ? pickedFile
        : (ended.selfAudioBlob ?? pickedFile);
    if (!audio) {
      setError(
        ended.source === "jitsi"
          ? "Escolha o arquivo de vídeo que o navegador baixou para transcrever."
          : ended.source === "native"
            ? "Escolha o vídeo da gravação na galeria para transcrever."
            : "Não há áudio para transcrever.",
      );
      return;
    }
    setError(null);
    setErrorSetup(null);
    setErrorSetupKind(null);
    setPartialTranscript(null);
    setTranscribing(true);
    setTranscribeProgress("Preparando o áudio para enviar…");
    try {
      const result = await transcribeAudio({
        conversationId,
        callId,
        audio,
        onProgress: setTranscribeProgress,
      });
      setTranscribeProgress("Identificando quem falou…");
      const attributed = await attributeTranscript(result);
      // A linha do tempo de telas compartilhadas viaja com a transcrição:
      // vira marcador no texto (e no .txt) e fica guardada com o registro.
      const withShares: CallTranscript = {
        ...attributed,
        screenShareTimeline: ended.screenShareTimeline,
      };
      setTranscript(withShares);
      setTranscribeProgress("");
      await persist({ transcript: withShares });
    } catch (caught) {
      const err = caught instanceof Error ? caught : new Error("Falha na transcrição.");
      setError(err.message);
      const partial = (err as Error & { partial?: CallTranscript }).partial;
      if (partial && partial.turns.length > 0) setPartialTranscript(partial);
      const setup = (err as Error & { setup?: string[] }).setup;
      if (setup) {
        setErrorSetup(setup);
        setErrorSetupKind("assemblyai");
      }
      setTranscribeProgress("");
    } finally {
      setTranscribing(false);
    }
  }

  /** Usa o que já foi transcrito quando um trecho do fim falhou. */
  async function handleUsePartial() {
    if (!partialTranscript) return;
    setTranscribing(true);
    setTranscribeProgress("Identificando quem falou…");
    try {
      const attributed = await attributeTranscript(partialTranscript);
      setTranscript(attributed);
      setPartialTranscript(null);
      setError(null);
      await persist({ transcript: attributed });
    } catch {
      setTranscript(partialTranscript);
      setPartialTranscript(null);
      setError(null);
      await persist({ transcript: partialTranscript });
    } finally {
      setTranscribing(false);
      setTranscribeProgress("");
    }
  }

  async function handleSummarize() {
    if (!transcript) return;
    setError(null);
    setErrorSetup(null);
    setErrorSetupKind(null);
    setSummarizing(true);
    try {
      const result = await summarizeTranscript({ conversationId, transcript, speakerNames });
      setSummary(result);
      await persist({ summary: result });
    } catch (caught) {
      const err = caught instanceof Error ? caught : new Error("Falha na avaliação.");
      setError(err.message);
      const setup = (err as Error & { setup?: string[] }).setup;
      if (setup) {
        setErrorSetup(setup);
        setErrorSetupKind("groq");
      }
    } finally {
      setSummarizing(false);
    }
  }

  /** Renomeia quem fala (corrige um nome identificado ou um rótulo). */
  function handleRenameSpeaker(oldName: string, newName: string) {
    if (!transcript) return;
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const nextTurns = transcript.turns.map((turn) =>
      turn.speaker === oldName ? { ...turn, speaker: trimmed } : turn,
    );
    const next: CallTranscript = {
      ...transcript,
      turns: nextTurns,
      speakers: deriveSpeakers(nextTurns),
    };
    setTranscript(next);
    void persist({ transcript: next });
  }

  /** Troca os dois nomes (quando o palpite inverteu quem é quem). */
  function handleSwapNames() {
    if (!transcript || transcript.speakers.length !== 2) return;
    const [first, second] = transcript.speakers as [string, string];
    const nextTurns = transcript.turns.map((turn) => ({
      ...turn,
      speaker:
        turn.speaker === first ? second : turn.speaker === second ? first : turn.speaker,
    }));
    const next: CallTranscript = {
      ...transcript,
      turns: nextTurns,
      speakers: deriveSpeakers(nextTurns),
      autoAttribution: transcript.autoAttribution
        ? {
            ...transcript.autoAttribution,
            needsConfirm: false,
            note: "Nomes corrigidos por você (troca).",
          }
        : transcript.autoAttribution,
    };
    setTranscript(next);
    void persist({ transcript: next });
  }

  function handleConfirmAttribution() {
    if (!transcript?.autoAttribution) return;
    const next: CallTranscript = {
      ...transcript,
      autoAttribution: { ...transcript.autoAttribution, needsConfirm: false },
    };
    setTranscript(next);
    void persist({ transcript: next });
  }

  async function handleDiscard() {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    try {
      await deleteCallRecord(callId);
    } catch {
      // Descartar não depende do arquivo local responder.
    }
    setDiscarded(true);
  }

  const hasAudioSource = !!ended.selfAudioBlob || !!pickedFile;
  const multiChunkNote =
    transcript &&
    transcript.turns.some((turn) => turn.chunkIndex > 0) &&
    transcript.turns.some((turn) => turn.speaker.startsWith("Participante "));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gravação da reunião"
      className="fixed inset-0 z-[95] flex flex-col bg-[#0A1F2D] text-[#F2EFE3]"
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-4">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-extrabold sm:text-base">
            Gravação da reunião · {title}
          </span>
          <span className="block truncate text-xs font-semibold text-white/60">
            {formatDurationMs(ended.durationMs)} ·{" "}
            {ended.source === "jitsi"
              ? "gravada no computador"
              : ended.source === "native"
                ? "reunião inteira, gravada no aparelho"
                : ended.source === "self"
                  ? "só a sua voz e imagem"
                  : "sem gravação"}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar o painel da gravação"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-4 text-sm font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5"
        >
          <CloseIcon className="h-5 w-5" />
          Fechar
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        <div className="mx-auto flex max-w-2xl flex-col gap-4 pb-8">
          {discarded ? (
            <div className="rounded-2xl border border-white/15 bg-white/5 p-4 text-center">
              <p className="text-base font-extrabold">Gravação descartada.</p>
              <p className="mt-1 text-sm font-semibold text-white/70">
                O vídeo e o áudio foram apagados deste aparelho e não ficou
                nenhuma cópia no site.
                {ended.source === "jitsi" &&
                  " Apague também o arquivo que o navegador baixou (pasta Downloads), pois o site não consegue apagar um arquivo que já está no seu computador."}
                {ended.source === "native" &&
                  " Apague também o vídeo na sua galeria, pois o site não consegue apagar um arquivo que está no seu aparelho."}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-3 rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
              >
                Voltar para a conversa
              </button>
            </div>
          ) : (
            <>
              {/* Baixar ou descartar */}
              <section className="rounded-2xl border border-white/15 bg-white/5 p-4">
                <h2 className="text-base font-extrabold">Baixar ou descartar</h2>
                {ended.source === "jitsi" && (
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    O vídeo da reunião inteira foi salvo pelo navegador no seu
                    computador quando a gravação parou (pasta Downloads,
                    arquivo .webm). O site não guarda nenhuma cópia dele.
                  </p>
                )}
                {ended.source === "native" && (
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    O vídeo da reunião inteira foi gravado pelo gravador de
                    tela do aparelho e está na sua galeria (Galeria ou
                    Fotos). O site não guarda nenhuma cópia dele — para
                    transcrever, escolha o vídeo abaixo. Se descartar,
                    apague o vídeo na galeria, pois o site não consegue
                    apagar um arquivo que está no seu aparelho.
                  </p>
                )}
                {ended.source === "self" && (
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    Esta gravação tem só você (voz e imagem do seu aparelho) —
                    a gravação direta da reunião inteira não funciona no
                    celular, então os outros participantes não aparecem
                    nela. Para gravar todo mundo no celular, use o gravador
                    de tela do aparelho na próxima. Baixe agora ou descarte:
                    se fechar sem baixar, o vídeo some.
                  </p>
                )}
                {ended.source === null && (
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    Ninguém gravou esta reunião, então não há vídeo para baixar
                    nem transcrição para fazer. Se quiser registrar a próxima,
                    aperte Gravar durante a chamada.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {videoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        ended.selfVideoBlob &&
                        downloadBlob(
                          ended.selfVideoBlob,
                          `gravacao-${title.replace(/[^a-zA-Z0-9-_]+/g, "-")}.webm`,
                        )
                      }
                      className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                    >
                      Baixar o meu vídeo (.webm)
                    </button>
                  )}
                  {audioUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        ended.selfAudioBlob &&
                        downloadBlob(
                          ended.selfAudioBlob,
                          `audio-${title.replace(/[^a-zA-Z0-9-_]+/g, "-")}.webm`,
                        )
                      }
                      className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                    >
                      Baixar só o áudio
                    </button>
                  )}
                  {ended.source !== null && (
                    <button
                      type="button"
                      onClick={() => void handleDiscard()}
                      className="rounded-full border border-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#F9834E]"
                    >
                      Descartar a gravação
                    </button>
                  )}
                </div>
                {(ended.source === "jitsi" || ended.source === "native") && (
                  <div className="mt-3">
                    <label className="block text-xs font-extrabold text-white/60">
                      {ended.source === "native"
                        ? "Para transcrever, escolha o vídeo da gravação na galeria:"
                        : "Para transcrever, escolha o arquivo de vídeo que o navegador baixou:"}
                    </label>
                    <input
                      type="file"
                      accept={
                        ended.source === "native"
                          ? "video/*,.mp4,.mov,.webm"
                          : "video/webm,audio/webm,audio/*,.webm"
                      }
                      onChange={(event) => {
                        setPickedFile(event.target.files?.[0] ?? null);
                        setError(null);
                      }}
                      className="mt-1 w-full text-sm font-semibold text-white/80 file:mr-2 file:rounded-full file:border-0 file:bg-[#F9834E] file:px-3 file:py-1.5 file:text-xs file:font-extrabold file:text-[#0A1F2D]"
                    />
                    {pickedFile && (
                      <p className="mt-1 text-xs font-semibold text-white/60">
                        Escolhido: {pickedFile.name} (
                        {(pickedFile.size / 1024 / 1024).toFixed(1)} MB)
                      </p>
                    )}
                  </div>
                )}
              </section>

              {/* Transcrição */}
              {ended.source !== null && (
                <section className="rounded-2xl border border-white/15 bg-white/5 p-4">
                  <h2 className="text-base font-extrabold">Transcrição — quem falou o quê</h2>
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    O áudio vai para a AssemblyAI só para transcrever, com
                    diarização (ela separa quem fala). Os créditos gratuitos
                    dela são US$ 50 uma única vez e não renovam: quando
                    acabarem, o site usa sozinho a Groq (reserva gratuita,
                    com limite diário que renova) e avisa aqui qual serviço
                    foi usado. Sem a AssemblyAI, quem separa as falas é a
                    linha do tempo da chamada — a chamada registra quem
                    estava falando em cada momento — combinada com a voz
                    de quem gravou. Os nomes já vêm atribuídos
                    automaticamente e dá para corrigir tocando no nome.
                  </p>
                  {transcribeStatus?.configured === false && (
                    <div className="mt-3">
                      <SetupSteps kind="assemblyai" />
                    </div>
                  )}
                  {transcribeStatus?.configured &&
                    transcribeStatus.provider === "groq" && (
                      <p className="mt-3 rounded-2xl border border-white/15 bg-white/5 p-3 text-xs font-semibold leading-relaxed text-white/75">
                        A AssemblyAI não está configurada, então a transcrição
                        vai usar a Groq (reserva gratuita, limite diário que
                        renova). A Groq não separa quem fala — os nomes são
                        identificados pela linha do tempo da chamada (quem
                        estava falando em cada momento, segundo a chamada) e
                        pela voz de quem gravou.
                      </p>
                    )}
                  {!transcript && (
                    <button
                      type="button"
                      onClick={() => void handleTranscribe()}
                      disabled={transcribing || !hasAudioSource || transcribeStatus?.configured === false}
                      className="mt-3 rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D] transition disabled:opacity-50"
                    >
                      {transcribing ? "Transcrevendo…" : "Transcrever com IA"}
                    </button>
                  )}
                  {transcribing && transcribeProgress && (
                    <p className="mt-2 text-sm font-bold text-[#8ACBDF]">{transcribeProgress}</p>
                  )}
                  {transcript && (
                    <>
                      {transcript.provider !== "assemblyai" && (
                        <p className="mt-3 rounded-2xl border border-white/15 bg-white/5 p-3 text-xs font-semibold leading-relaxed text-white/75">
                          {transcript.provider === "mixed"
                            ? "Parte da transcrição usou a AssemblyAI e parte usou a Groq (reserva gratuita)."
                            : "Transcrição feita com a Groq (reserva gratuita)."}
                          {transcript.providerNote ? ` ${transcript.providerNote}` : ""}
                          {!transcript.diarization &&
                            (transcript.autoAttribution?.method === "linha-do-tempo"
                              ? " A Groq não separa quem fala — os nomes acima foram identificados pela linha do tempo da chamada (quem estava falando em cada momento, segundo a chamada)."
                              : transcript.autoAttribution?.method === "voz"
                                ? " A Groq não separa quem fala — os nomes acima foram identificados pela voz de quem gravou."
                                : " A Groq não separa quem fala — confira os nomes acima.")}
                        </p>
                      )}
                      {transcript.autoAttribution && (
                        <p className="mt-3 text-xs font-semibold text-white/60">
                          Método de separação de quem fala:{" "}
                          {transcript.diarization
                            ? "AssemblyAI (diarização automática)"
                            : transcript.autoAttribution.method === "linha-do-tempo"
                              ? "linha do tempo da chamada (gratuito e sem limite de créditos)"
                              : transcript.autoAttribution.method === "voz"
                                ? "voz de quem gravou"
                                : transcript.autoAttribution.method === "so-voce"
                                  ? "só uma pessoa na gravação"
                                  : "palpite pela ordem de entrada — confira os nomes"}
                          .
                        </p>
                      )}
                      {transcript.autoAttribution?.needsConfirm && (
                        <div className="mt-3 rounded-2xl border border-[#F9834E]/60 bg-[#F9834E]/10 p-3">
                          <p className="text-xs font-extrabold text-[#F2EFE3]">
                            Confira os nomes antes de guardar
                          </p>
                          <p className="mt-1 text-xs font-semibold leading-relaxed text-white/75">
                            {transcript.autoAttribution.note}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {transcript.speakers.length === 2 && (
                              <button
                                type="button"
                                onClick={handleSwapNames}
                                className="rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]"
                              >
                                Trocar os dois nomes
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleConfirmAttribution}
                              className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                            >
                              Está certo assim
                            </button>
                          </div>
                        </div>
                      )}
                      {transcript.autoAttribution && !transcript.autoAttribution.needsConfirm && (
                        <p className="mt-3 text-xs font-semibold text-white/60">
                          {transcript.autoAttribution.note}
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-white/60">
                          Quem é cada um (toque no nome para corrigir):
                        </span>
                        {transcript.speakers.map((speaker) => (
                          <label
                            key={speaker}
                            className="flex items-center gap-1.5 rounded-full border border-white/25 px-2 py-1 text-xs font-bold"
                          >
                            <input
                              defaultValue={speaker}
                              onBlur={(event) =>
                                handleRenameSpeaker(speaker, event.target.value)
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  (event.target as HTMLInputElement).blur();
                                }
                              }}
                              placeholder={participantNames[0] ?? "Nome"}
                              aria-label={`Nome de ${speaker}`}
                              className="w-24 bg-transparent text-xs font-bold text-[#F2EFE3] outline-none placeholder:text-white/40"
                            />
                          </label>
                        ))}
                      </div>
                      {multiChunkNote && (
                        <p className="mt-2 text-xs font-semibold text-white/60">
                          A gravação foi enviada em mais de um trecho, então os
                          rótulos valem dentro de cada trecho: a mesma pessoa
                          pode aparecer como A num trecho e B noutro — confira
                          os nomes.
                        </p>
                      )}
                      <ol className="mt-3 space-y-2">
                        {transcriptRows.map((row) =>
                          row.kind === "turn" ? (
                            <li key={row.key} className="text-sm leading-relaxed">
                              <span className="font-extrabold text-[#8ACBDF]">
                                [{formatDurationMs(row.turn.start)}]{" "}
                                {turnDisplayName(row.turn, speakerNames)}
                              </span>
                              <span className="font-semibold text-white/85">
                                : {row.turn.text}
                              </span>
                            </li>
                          ) : (
                            <li
                              key={row.key}
                              className="flex items-center gap-2 rounded-xl border border-[#8ACBDF]/40 bg-[#8ACBDF]/10 px-3 py-2 text-sm font-bold text-[#8ACBDF]"
                            >
                              <ScreenShareIcon className="h-4 w-4 shrink-0" />
                              [{formatDurationMs(row.at)}] {row.text}
                            </li>
                          ),
                        )}
                      </ol>
                      {(transcript.screenShareTimeline?.length ?? 0) > 0 && (
                        <p className="mt-2 text-xs font-semibold text-white/60">
                          Teve tela compartilhada nesta reunião — os
                          marcadores acima mostram quem compartilhou e
                          quando. O som do que foi apresentado (por exemplo,
                          um vídeo tocado na tela) só entra na gravação se
                          quem compartilhou incluiu o áudio na hora de
                          compartilhar.
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadText(
                              `transcricao-${title.replace(/[^a-zA-Z0-9-_]+/g, "-")}.txt`,
                              transcriptToText(transcript, speakerNames, `Transcrição — ${title}`),
                            )
                          }
                          className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                        >
                          Baixar transcrição (.txt)
                        </button>
                        {!summary && (
                          <button
                            type="button"
                            onClick={() => void handleSummarize()}
                            disabled={summarizing || summaryConfigured === false}
                            className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D] transition disabled:opacity-50"
                          >
                            {summarizing ? "Avaliando…" : "Avaliação da reunião"}
                          </button>
                        )}
                      </div>
                      {summaryConfigured === false && !summary && (
                        <div className="mt-3">
                          <SetupSteps kind="groq" />
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {/* Avaliação */}
              {summary && (
                <section className="rounded-2xl border border-white/15 bg-white/5 p-4">
                  <h2 className="text-base font-extrabold">Avaliação da reunião</h2>
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    Gerada pela Groq a partir da transcrição. Só o texto foi
                    enviado — nenhum áudio sai do aparelho para a avaliação.
                  </p>
                  <h3 className="mt-3 text-sm font-extrabold text-[#8ACBDF]">Resumo</h3>
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/85">
                    {summary.summary}
                  </p>
                  <h3 className="mt-3 text-sm font-extrabold text-[#8ACBDF]">Pontos principais</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm font-semibold text-white/85">
                    {summary.keyPoints.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                    {summary.keyPoints.length === 0 && <li>—</li>}
                  </ul>
                  <h3 className="mt-3 text-sm font-extrabold text-[#8ACBDF]">Decisões</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm font-semibold text-white/85">
                    {summary.decisions.map((decision) => (
                      <li key={decision}>{decision}</li>
                    ))}
                    {summary.decisions.length === 0 && <li>Nenhuma decisão registrada.</li>}
                  </ul>
                  <h3 className="mt-3 text-sm font-extrabold text-[#8ACBDF]">Avaliação geral</h3>
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/85">
                    {summary.evaluation || "—"}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      downloadText(
                        `reuniao-${title.replace(/[^a-zA-Z0-9-_]+/g, "-")}.txt`,
                        recordToText({
                          callId,
                          conversationId,
                          title,
                          endedAt: ended.endedAt,
                          source: ended.source,
                          status: "recorded",
                          transcript: transcript ?? undefined,
                          summary,
                          speakerNames,
                        }),
                      )
                    }
                    className="mt-3 rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                  >
                    Baixar transcrição + avaliação (.txt)
                  </button>
                </section>
              )}

              {error && (
                <div className="rounded-2xl border border-[#F9834E]/60 bg-[#F9834E]/10 p-4">
                  <p className="text-sm font-extrabold text-[#F2EFE3]">{error}</p>
                  {partialTranscript && (
                    <button
                      type="button"
                      onClick={() => void handleUsePartial()}
                      disabled={transcribing}
                      className="mt-3 rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D] transition disabled:opacity-50"
                    >
                      Usar o que foi transcrito até aqui ({partialTranscript.turns.length}{" "}
                      {partialTranscript.turns.length === 1 ? "fala" : "falas"})
                    </button>
                  )}
                  {errorSetup && errorSetupKind && (
                    <div className="mt-3">
                      <SetupSteps kind={errorSetupKind} />
                    </div>
                  )}
                </div>
              )}

              {savedNote && (
                <p className="text-center text-xs font-semibold text-white/50">{savedNote}</p>
              )}

              <p className="text-center text-xs font-semibold leading-relaxed text-white/50">
                Privacidade: o vídeo fica no aparelho de quem gravou; o áudio
                vai para a AssemblyAI só para transcrever — e para a Groq só
                quando ela é a reserva (créditos da AssemblyAI acabados ou
                falha); o texto vai para a Groq só para resumir. Nada fica no
                servidor do bloco, no banco ou no storage do site. Nada é
                gravado sem aviso visível a todos na chamada.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
