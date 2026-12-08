"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CloseIcon } from "@/components/BspIcons";
import {
  KEY_SETUP,
  checkAiConfigured,
  deleteCallRecord,
  downloadText,
  downloadBlob,
  formatDurationMs,
  loadCallRecord,
  recordToText,
  saveCallRecord,
  speakerDisplayName,
  summarizeTranscript,
  transcribeAudio,
  transcriptToText,
  type CallEndedInfo,
  type CallRecord,
  type CallSummary,
  type CallTranscript,
} from "@/lib/chat-call-recording";

/**
 * Painel pós-reunião: o que fazer com a gravação da chamada que acabou.
 *
 * O vídeo nunca passa pelo site: no computador, a gravação local do Jitsi
 * já foi salva pelo navegador no aparelho de quem gravou; no celular, o
 * vídeo (só da própria pessoa) está na memória deste aparelho até ser
 * baixado ou descartado. Aqui dá para baixar, descartar de verdade,
 * transcrever com quem fala (AssemblyAI) e pedir a avaliação da IA (Groq).
 * Transcrição e resumo ficam guardados só neste aparelho (IndexedDB) e
 * podem ser baixados como .txt.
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
  const [transcribeConfigured, setTranscribeConfigured] = useState<boolean | null>(null);
  const [summaryConfigured, setSummaryConfigured] = useState<boolean | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState("");
  const [transcript, setTranscript] = useState<CallTranscript | null>(null);
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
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

  // Chaves configuradas? (Só diz sim/não; a chave nunca vem para o navegador.)
  useEffect(() => {
    let cancelled = false;
    void checkAiConfigured("transcribe").then((value) => {
      if (!cancelled) setTranscribeConfigured(value);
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

  async function handleTranscribe() {
    const audio = ended.selfAudioBlob ?? pickedFile;
    if (!audio) {
      setError(
        ended.source === "jitsi"
          ? "Escolha o arquivo de vídeo que o navegador baixou para transcrever."
          : "Não há áudio para transcrever.",
      );
      return;
    }
    setError(null);
    setErrorSetup(null);
    setErrorSetupKind(null);
    setTranscribing(true);
    setTranscribeProgress("Preparando o áudio para enviar…");
    try {
      const result = await transcribeAudio({
        conversationId,
        callId,
        audio,
        onProgress: setTranscribeProgress,
      });
      setTranscript(result);
      setTranscribeProgress("");
      await persist({ transcript: result });
    } catch (caught) {
      const err = caught instanceof Error ? caught : new Error("Falha na transcrição.");
      setError(err.message);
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

  function handleSpeakerName(speaker: string, name: string) {
    setSpeakerNames((current) => {
      const next = { ...current, [speaker]: name };
      void persist({ speakerNames: next });
      return next;
    });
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
    transcript && transcript.turns.some((turn) => turn.chunkIndex > 0);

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
              ? "gravada pelo Jitsi no computador"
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
                {ended.source === "self" && (
                  <p className="mt-1 text-sm font-semibold leading-relaxed text-white/75">
                    Esta gravação tem só você (voz e imagem do seu aparelho) —
                    o Jitsi não grava no celular, então os outros participantes
                    não aparecem nela. Baixe agora ou descarte: se fechar sem
                    baixar, o vídeo some.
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
                {ended.source === "jitsi" && (
                  <div className="mt-3">
                    <label className="block text-xs font-extrabold text-white/60">
                      Para transcrever, escolha o arquivo de vídeo que o navegador baixou:
                    </label>
                    <input
                      type="file"
                      accept="video/webm,audio/webm,audio/*,.webm"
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
                    diarização (ela separa quem fala). Os rótulos são
                    genéricos — Participante A, B… — e você atribui cada um a
                    uma pessoa abaixo. O site não reconhece voz por nome.
                  </p>
                  {transcribeConfigured === false && (
                    <div className="mt-3">
                      <SetupSteps kind="assemblyai" />
                    </div>
                  )}
                  {!transcript && (
                    <button
                      type="button"
                      onClick={() => void handleTranscribe()}
                      disabled={transcribing || !hasAudioSource || transcribeConfigured === false}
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
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-white/60">
                          Quem é cada um:
                        </span>
                        {transcript.speakers.map((speaker) => (
                          <label
                            key={speaker}
                            className="flex items-center gap-1.5 rounded-full border border-white/25 px-2 py-1 text-xs font-bold"
                          >
                            {speaker}
                            <span aria-hidden="true">→</span>
                            <input
                              value={speakerNames[speaker] ?? ""}
                              onChange={(event) => handleSpeakerName(speaker, event.target.value)}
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
                          pode aparecer como A num trecho e B noutro.
                        </p>
                      )}
                      <ol className="mt-3 space-y-2">
                        {transcript.turns.map((turn, index) => (
                          <li key={`${turn.start}-${index}`} className="text-sm leading-relaxed">
                            <span className="font-extrabold text-[#8ACBDF]">
                              [{formatDurationMs(turn.start)}]{" "}
                              {speakerDisplayName(turn.speaker, speakerNames)}
                            </span>
                            <span className="font-semibold text-white/85">: {turn.text}</span>
                          </li>
                        ))}
                      </ol>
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
                vai para a AssemblyAI só para transcrever; o texto vai para a
                Groq só para resumir. Nada fica no servidor do bloco, no banco
                ou no storage do site. Nada é gravado sem aviso visível a
                todos na chamada.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
