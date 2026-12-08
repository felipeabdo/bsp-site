"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CloseIcon, MicIcon, VideoRecordIcon } from "@/components/BspIcons";
import { videoCallRoomUrl } from "@/lib/chat-video-calls";
import {
  formatDurationMs,
  jitsiRecordingBlockReason,
  supportsJitsiLocalRecording,
  supportsSelfRecording,
  type CallEndedInfo,
  type DominantSpeakerInterval,
} from "@/lib/chat-call-recording";

/**
 * Chamada de vídeo em tela cheia com o Jitsi Meet gratuito (meet.jit.si).
 *
 * O Jitsi entra por `external_api.js` (carregado sob demanda, só quando
 * alguém abre uma chamada) e vive num iframe dentro deste modal: a mídia
 * vai do aparelho de cada participante para os servidores do Jitsi e de lá
 * para os outros — nunca passa pelo servidor do bloco. O modal só orquestra:
 * entra na sala, mostra quem está dentro, liga/desliga microfone e câmera
 * (os mesmos botões existem na barra do próprio Jitsi) e sai da chamada.
 *
 * Aviso honesto: a chamada NÃO é cifrada de ponta a ponta como as mensagens
 * do chat. O Jitsi transporta a mídia com TLS, mas o servidor dele faz o
 * papel de central e tecnicamente recebe os fluxos — quem precisa de sigilo
 * total não deve usar a chamada de vídeo para assuntos sensíveis.
 *
 * Gravação (botão "Gravar", ao lado de microfone e câmera):
 * - No computador com Chrome/Edge, a gravação local do Jitsi grava a
 *   reunião inteira e salva o vídeo (.webm) no computador de quem gravou —
 *   nada passa por servidor nenhum. O Jitsi avisa todos os participantes
 *   quando ela começa, e o modal mostra o selo "● Gravando" para todo mundo.
 * - No celular (ou fora do Chrome/Edge), o Jitsi não grava: o botão grava
 *   só a própria pessoa com o MediaRecorder do navegador — a interface
 *   deixa isso claro, sem fingir que gravou a reunião inteira.
 * - Junto com a gravação do Jitsi, o navegador grava em paralelo só o
 *   microfone de quem gravou (áudio leve, só no aparelho): comparando
 *   quando quem gravou estava falando com os tempos da transcrição, o
 *   painel identifica os nomes de quem falou sem cadastro de voz.
 * - Junto com isso, o navegador grava a linha do tempo de quem estava
 *   falando: o Jitsi avisa pelo evento `dominantSpeakerChanged` quem é
 *   o falante dominante em cada momento, e o modal guarda os intervalos
 *   de cada participante (só nomes e tempos, nada de áudio). É o que
 *   separa quem fala quando a transcrição usa a Groq, que não tem
 *   diarização — gratuito, sem crédito que acaba, porque é informação
 *   que o próprio Jitsi já tem sobre a chamada.
 * - Ao sair, o modal devolve o que foi gravado (ou null) para o painel
 *   pós-reunião, onde dá para baixar ou descartar. Nada fica no servidor.
 */

const JITSI_DOMAIN = "meet.jit.si";
const JITSI_SCRIPT_URL = "https://meet.jit.si/external_api.js";

type JitsiApiOptions = {
  roomName: string;
  parentNode: HTMLElement;
  width: string | number;
  height: string | number;
  userInfo?: { displayName?: string };
  configOverwrite?: Record<string, unknown>;
  interfaceConfigOverwrite?: Record<string, unknown>;
};

type JitsiApi = {
  addListener: (event: string, listener: (...args: never[]) => void) => void;
  executeCommand: (command: string, ...args: unknown[]) => void;
  dispose: () => void;
  getParticipantsInfo: () => { displayName?: string; participantId?: string }[];
};

type DominantSpeakerEvent = {
  id?: string;
};

type ParticipantJoinedEvent = {
  id?: string;
  displayName?: string;
};

type RecordingStatusEvent = {
  on?: boolean;
  mode?: string;
  status?: string;
  error?: string;
};

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (domain: string, options: JitsiApiOptions) => JitsiApi;
  }
}

let jitsiScriptPromise: Promise<void> | null = null;

/** Carrega o `external_api.js` uma só vez (o navegador guarda em cache depois). */
function loadJitsiScript(): Promise<void> {
  if (typeof window !== "undefined" && window.JitsiMeetExternalAPI) {
    return Promise.resolve();
  }
  if (!jitsiScriptPromise) {
    jitsiScriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = JITSI_SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        jitsiScriptPromise = null;
        reject(
          new Error(
            "Não foi possível carregar o Jitsi Meet. Verifique a internet e tente de novo.",
          ),
        );
      };
      document.head.appendChild(script);
    });
  }
  return jitsiScriptPromise;
}

/**
 * Quanto tempo esperar o Jitsi confirmar que entrou na sala antes de
 * desistir e mostrar a tela de erro (com "Tentar de novo" e o link direto).
 * Sem isso, se a entrada travar depois da permissão — câmera ocupada por
 * outro aplicativo, rede lenta com o Jitsi, navegador bloqueando o vídeo
 * dentro do site — o modal ficava para sempre em "Entrando na chamada…".
 */
const JOIN_TIMEOUT_MS = 30_000;

/** Mensagem certa para cada jeito de o navegador recusar câmera/microfone. */
function describeMediaError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  switch (name) {
    case "NotAllowedError":
      return "O navegador não deixou usar a câmera e o microfone. Toque no cadeado ao lado do endereço, libere a câmera e o microfone para este site e tente de novo.";
    case "NotFoundError":
      return "Não achei câmera nem microfone neste aparelho. Veja se estão conectados e tente de novo.";
    case "NotReadableError":
      return "A câmera ou o microfone está sendo usado por outro aplicativo ou aba. Feche o outro aplicativo e tente de novo.";
    case "OverconstrainedError":
      return "A câmera deste aparelho não aceitou as configurações pedidas. Tente de novo.";
    case "SecurityError":
      return "O navegador bloqueou a câmera e o microfone porque a página não é segura. Abra o site pelo endereço https.";
    default:
      return "Não consegui usar a câmera e o microfone. Veja se o navegador permitiu o acesso e tente de novo.";
  }
}

/**
 * Pré-voo de permissão: pede câmera e microfone no documento do site,
 * antes de criar a sala do Jitsi — e logo depois de o usuário tocar em
 * "Vídeo", quando o gesto ainda vale.
 *
 * Por que aqui, e não só dentro do iframe do Jitsi: o pedido dentro do
 * iframe é o que travava. O navegador pedia, a pessoa permitia, e a
 * entrada na sala nunca se confirmava — o modal ficava parado em
 * "Entrando na chamada…" sem erro e sem saída, porque nada distinguia
 * "permissão negada", "câmera ocupada" e "o Jitsi não entrou". Pedindo
 * antes, cada caso vira uma mensagem clara com "Tentar de novo", e o
 * Jitsi só é criado quando já se sabe que os aparelhos funcionam.
 *
 * Se a câmera falhar mas o microfone funcionar (negada, ocupada ou
 * inexistente), entra só com áudio (`audioOnly`): o Jitsi começa com o
 * vídeo desligado em vez de travar pedindo a câmera de novo — a pessoa
 * continua na chamada e pode tentar ligar a câmera pela barra do Jitsi.
 * O stream do pré-voo é parado logo em seguida: o pedido só verifica os
 * aparelhos, não grava nada nem deixa a câmera ligada.
 */
async function requestLocalMedia(): Promise<{ audioOnly: boolean }> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    throw new Error(
      "Este navegador não permite usar a câmera e o microfone aqui dentro. Dá para entrar direto no Jitsi pelo link abaixo.",
    );
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    stream.getTracks().forEach((track) => track.stop());
    return { audioOnly: false };
  } catch (firstError) {
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      audioStream.getTracks().forEach((track) => track.stop());
      return { audioOnly: true };
    } catch {
      throw new Error(describeMediaError(firstError));
    }
  }
}

function pickMimeType(candidates: string[]): string {
  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // Segue para o próximo candidato.
    }
  }
  return "";
}

export default function VideoCallModal({
  room,
  title,
  displayName,
  onLeave,
}: {
  /** Nome da sala (veio do servidor; só participantes da conversa o conhecem). */
  room: string;
  /** Nome da conversa (pessoa ou grupo), para o cabeçalho do modal. */
  title: string;
  /** Nome de quem está entrando, para o Jitsi mostrar na tela. */
  displayName: string;
  /**
   * Chamado ao sair da chamada (botão Sair, fim no Jitsi ou Esc), com o
   * que foi gravado (null quando ninguém gravou). O painel pós-reunião
   * usa isso para oferecer baixar ou descartar.
   */
  onLeave: (recording?: CallEndedInfo | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiApi | null>(null);
  const leftRef = useRef(false);
  const onLeaveRef = useRef(onLeave);
  useEffect(() => {
    onLeaveRef.current = onLeave;
  }, [onLeave]);
  const displayNameRef = useRef(displayName);
  useEffect(() => {
    displayNameRef.current = displayName;
  }, [displayName]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  // Em que parte da entrada o modal está, para a tela de espera dizer o
  // que está acontecendo ("permission" pede câmera e microfone no site;
  // "joining" já está entrando na sala do Jitsi).
  const [joinStep, setJoinStep] = useState<"permission" | "joining">("permission");
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [participantCount, setParticipantCount] = useState(1);

  // Gravação: o estado "de verdade" vive em refs (para o leave não ler
  // valor velho); os estados abaixo só desenham a tela.
  const [jitsiRecording, setJitsiRecording] = useState(false);
  const [selfRecording, setSelfRecording] = useState(false);
  const [recordingStarting, setRecordingStarting] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [consentFor, setConsentFor] = useState<"jitsi" | "self" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  // Suporte do navegador, calculado na montagem (o modal só monta no
  // cliente, depois de o usuário entrar na chamada — nunca no servidor).
  const [canJitsiRecord] = useState(() => supportsJitsiLocalRecording());
  const [canSelfRecord] = useState(() => supportsSelfRecording());
  // Quem entrou na chamada, na ordem de entrada (nomes do Jitsi), para
  // atribuir os nomes na transcrição depois. O nome de quem gravou está
  // incluído (o Jitsi devolve o próprio participante também).
  const participantsRef = useRef<{ id?: string; name: string; joinedAt: number }[]>([]);
  // Id do participante no Jitsi → nome, para resolver o falante dominante
  // (o evento só traz o id) na hora de montar a linha do tempo.
  const participantIdToNameRef = useRef(new Map<string, string>());
  // Linha do tempo do falante dominante durante a gravação do Jitsi:
  // intervalos já em milissegundos desde o começo da gravação. Só é
  // registrada enquanto a gravação do Jitsi está ligada e recomeça do
  // zero a cada gravação (se gravar, parar e gravar de novo, vale a última).
  const dominantTimelineRef = useRef<DominantSpeakerInterval[]>([]);
  const currentDominantRef = useRef<{
    id: string;
    name: string;
    sinceMs: number;
  } | null>(null);
  // Áudio só do microfone de quem gravou, captado em paralelo à gravação
  // do Jitsi (Opus a 16 kbps). Nunca sai do aparelho: serve só para
  // identificar quem falou, comparando quando quem gravou estava falando
  // com os tempos da transcrição.
  const recorderAudioRecorderRef = useRef<MediaRecorder | null>(null);
  const recorderAudioStreamRef = useRef<MediaStream | null>(null);
  const recorderAudioChunksRef = useRef<Blob[]>([]);
  const recorderAudioBlobRef = useRef<Blob | undefined>(undefined);
  const jitsiRecordingRef = useRef(false);
  const selfRecordingRef = useRef(false);
  const everRecordedRef = useRef<{ jitsi: boolean; self: boolean }>({
    jitsi: false,
    self: false,
  });
  const recordingStartedAtRef = useRef<string | null>(null);
  const selfStreamRef = useRef<MediaStream | null>(null);
  const selfVideoRecorderRef = useRef<MediaRecorder | null>(null);
  const selfAudioRecorderRef = useRef<MediaRecorder | null>(null);
  const selfVideoChunksRef = useRef<Blob[]>([]);
  const selfAudioChunksRef = useRef<Blob[]>([]);
  const selfBlobsRef = useRef<{
    videoBlob?: Blob;
    audioBlob?: Blob;
    audioOnly: boolean;
  } | null>(null);

  const isRecording = jitsiRecording || selfRecording;

  function markRecordingStarted() {
    if (!recordingStartedAtRef.current) {
      recordingStartedAtRef.current = new Date().toISOString();
    }
  }

  // Cronômetro da gravação.
  useEffect(() => {
    if (!isRecording || !recordingStartedAtRef.current) return;
    const startedAt = Date.parse(recordingStartedAtRef.current);
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const setJitsiRecordingState = useCallback((value: boolean) => {
    jitsiRecordingRef.current = value;
    setJitsiRecording(value);
    if (value) {
      everRecordedRef.current.jitsi = true;
      if (!recordingStartedAtRef.current) {
        recordingStartedAtRef.current = new Date().toISOString();
      }
      // A linha do tempo recomeça do zero a cada gravação, junto com o vídeo.
      dominantTimelineRef.current = [];
      currentDominantRef.current = null;
    }
  }, []);

  /**
   * Registra uma troca de falante dominante do Jitsi, em milissegundos
   * desde o começo da gravação. Só vale durante a gravação do Jitsi: fora
   * dela não há áudio para transcrever depois. O evento é da API externa
   * do Jitsi (`dominantSpeakerChanged`, `{ id }`) e funciona na
   * instância pública meet.jit.si, que é a usada pelo site.
   */
  function noteDominantSpeaker(id: string | undefined) {
    if (!id || !jitsiRecordingRef.current || !recordingStartedAtRef.current) return;
    const nowMs = Date.now() - Date.parse(recordingStartedAtRef.current);
    if (nowMs < 0) return;
    const current = currentDominantRef.current;
    if (current && current.id === id) return;
    const name = participantIdToNameRef.current.get(id) ?? id;
    if (current) {
      dominantTimelineRef.current.push({
        participantId: current.id,
        name: current.name,
        start: current.sinceMs,
        end: nowMs,
      });
    }
    currentDominantRef.current = { id, name, sinceMs: nowMs };
  }

  /** Fecha o intervalo do falante dominante atual, ao sair da chamada. */
  function closeDominantTimeline(): DominantSpeakerInterval[] {
    if (!recordingStartedAtRef.current) return dominantTimelineRef.current;
    const endMs = Date.now() - Date.parse(recordingStartedAtRef.current);
    const current = currentDominantRef.current;
    currentDominantRef.current = null;
    if (current && endMs > current.sinceMs) {
      dominantTimelineRef.current.push({
        participantId: current.id,
        // O nome pode ter sido resolvido depois (entrou na lista): usa o
        // mapa atual, que é o mais completo.
        name: participantIdToNameRef.current.get(current.id) ?? current.name,
        start: current.sinceMs,
        end: endMs,
      });
    }
    return dominantTimelineRef.current
      .filter((interval) => interval.end > interval.start)
      .map((interval) => ({
        ...interval,
        name: participantIdToNameRef.current.get(interval.participantId ?? "") ?? interval.name,
      }));
  }

  function setSelfRecordingState(value: boolean) {
    selfRecordingRef.current = value;
    setSelfRecording(value);
    if (value) {
      everRecordedRef.current.self = true;
      markRecordingStarted();
    }
  }

  async function stopSelfRecording(): Promise<{
    videoBlob?: Blob;
    audioBlob?: Blob;
    audioOnly: boolean;
  }> {
    const videoRecorder = selfVideoRecorderRef.current;
    const audioRecorder = selfAudioRecorderRef.current;
    const audioOnly = !videoRecorder && !!audioRecorder;
    const stopped = new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 3000);
      let pending = 0;
      const done = () => {
        pending -= 1;
        if (pending <= 0) {
          window.clearTimeout(timer);
          resolve();
        }
      };
      for (const recorder of [videoRecorder, audioRecorder]) {
        if (recorder && recorder.state !== "inactive") {
          pending += 1;
          recorder.onstop = done;
          try {
            recorder.stop();
          } catch {
            done();
          }
        }
      }
      if (pending === 0) {
        window.clearTimeout(timer);
        resolve();
      }
    });
    await stopped;
    selfStreamRef.current?.getTracks().forEach((track) => track.stop());
    selfStreamRef.current = null;
    selfVideoRecorderRef.current = null;
    selfAudioRecorderRef.current = null;
    const videoBlob =
      selfVideoChunksRef.current.length > 0
        ? new Blob(selfVideoChunksRef.current, {
            type: selfVideoChunksRef.current[0]?.type || "video/webm",
          })
        : undefined;
    const audioBlob =
      selfAudioChunksRef.current.length > 0
        ? new Blob(selfAudioChunksRef.current, {
            type: selfAudioChunksRef.current[0]?.type || "audio/webm",
          })
        : undefined;
    selfVideoChunksRef.current = [];
    selfAudioChunksRef.current = [];
    const result = { videoBlob, audioBlob, audioOnly };
    selfBlobsRef.current = result;
    return result;
  }

  // Só usa refs (estáveis): pode ir nas dependências dos efeitos sem
  // recriar a chamada a cada render.
  const leave = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    setLeaving(true);
    void (async () => {
      const startedAt = recordingStartedAtRef.current ?? new Date().toISOString();
      try {
        // Para a gravação do Jitsi antes de fechar: é ao parar que o
        // navegador baixa o vídeo.
        if (jitsiRecordingRef.current) {
          try {
            apiRef.current?.executeCommand("stopRecording", "local");
          } catch {
            // Sair não depende do Jitsi responder.
          }
          await new Promise((resolve) => window.setTimeout(resolve, 1200));
          recorderAudioBlobRef.current = await stopRecorderAudio();
        }
        if (selfRecordingRef.current) {
          await stopSelfRecording();
        }
      } catch {
        // Sair não depende da gravação parar direito.
      }
      const endedAt = new Date().toISOString();
      const source: CallEndedInfo["source"] = everRecordedRef.current.jitsi
        ? "jitsi"
        : everRecordedRef.current.self
          ? "self"
          : null;
      // A linha do tempo só vale para a gravação do Jitsi (a reunião
      // inteira); na gravação só da própria pessoa, tudo é de quem gravou.
      const dominantSpeakerTimeline =
        source === "jitsi" ? closeDominantTimeline() : undefined;
      const info: CallEndedInfo | null =
        source === null
          ? null
          : {
              source,
              startedAt,
              endedAt,
              durationMs: Date.parse(endedAt) - Date.parse(startedAt),
              selfVideoBlob: selfBlobsRef.current?.videoBlob,
              selfAudioBlob: selfBlobsRef.current?.audioBlob,
              selfAudioOnly: selfBlobsRef.current?.audioOnly,
              recorderName: displayNameRef.current,
              participants:
                participantsRef.current.length > 0
                  ? participantsRef.current
                  : [
                      {
                        name: displayNameRef.current,
                        joinedAt: Date.parse(startedAt),
                      },
                    ],
              recorderAudioBlob: recorderAudioBlobRef.current,
              dominantSpeakerTimeline,
            };
      try {
        apiRef.current?.dispose();
      } catch {
        // Sair não depende do Jitsi responder.
      }
      apiRef.current = null;
      onLeaveRef.current(info);
    })();
  }, []);

  useEffect(() => {
    let cancelled = false;
    leftRef.current = false;
    let joinTimer: number | undefined;
    (async () => {
      try {
        // 1. Pré-voo de permissão, no documento do site e logo depois do
        // toque em "Vídeo": pede câmera e microfone antes de criar a sala.
        // Se falhar, a tela de erro já explica o motivo (negada, ocupada,
        // sem aparelho) com "Tentar de novo" — em vez de travar em
        // "Entrando na chamada…" depois de o navegador já ter perguntado.
        setJoinStep("permission");
        const media = await requestLocalMedia();
        if (cancelled) return;
        // 2. Só com os aparelhos confirmados, carrega o Jitsi e entra na
        // sala. Sem câmera (só áudio), começa com o vídeo desligado para
        // o Jitsi não travar pedindo a câmera de novo.
        setJoinStep("joining");
        await loadJitsiScript();
        if (cancelled || !containerRef.current || !window.JitsiMeetExternalAPI) return;
        const api = new window.JitsiMeetExternalAPI(JITSI_DOMAIN, {
          roomName: room,
          parentNode: containerRef.current,
          width: "100%",
          height: "100%",
          userInfo: { displayName },
          configOverwrite: {
            // Entra direto na sala, sem a tela de "entrar" do Jitsi.
            prejoinPageEnabled: false,
            startWithAudioMuted: false,
            startWithVideoMuted: media.audioOnly,
            disableDeepLinking: true,
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
          },
        });
        apiRef.current = api;
        // 3. Se o Jitsi não confirmar a entrada, desiste e mostra a tela
        // de erro (com "Tentar de novo" e o link direto): a espera não
        // pode durar para sempre sem dizer nada.
        joinTimer = window.setTimeout(() => {
          if (cancelled) return;
          try {
            api.dispose();
          } catch {
            // Sair não depende do Jitsi responder.
          }
          if (apiRef.current === api) apiRef.current = null;
          setError(
            "A chamada demorou demais para entrar. Pode ser a câmera ocupada por outro aplicativo, a internet lenta com o Jitsi, ou o navegador bloqueando o vídeo dentro do site. Tente de novo ou entre direto no Jitsi.",
          );
          setStatus("error");
        }, JOIN_TIMEOUT_MS);
        const countParticipants = () => {
          try {
            const info = api.getParticipantsInfo();
            setParticipantCount(Math.max(info.length, 1));
            // Guarda quem entrou, na ordem de entrada, para atribuir os
            // nomes na transcrição depois (quem sai e volta mantém a
            // primeira entrada).
            for (const participant of info) {
              const name = participant.displayName?.trim();
              if (!name) continue;
              if (participant.participantId) {
                participantIdToNameRef.current.set(participant.participantId, name);
              }
              if (!participantsRef.current.some((p) => p.name === name)) {
                participantsRef.current.push({
                  id: participant.participantId,
                  name,
                  joinedAt: Date.now(),
                });
              }
            }
          } catch {
            // A contagem é só informativa; a chamada segue sem ela.
          }
        };
        api.addListener("videoConferenceJoined", () => {
          if (cancelled) return;
          window.clearTimeout(joinTimer);
          setStatus("ready");
          countParticipants();
        });
        api.addListener("participantJoined", countParticipants);
        api.addListener("participantLeft", countParticipants);
        // O Jitsi avisa quando o falante dominante muda; o id chega aqui
        // e o nome vem do mapa id → nome (ou da lista de participantes).
        api.addListener("participantJoined", (event: ParticipantJoinedEvent) => {
          if (event.id && event.displayName?.trim()) {
            participantIdToNameRef.current.set(event.id, event.displayName.trim());
          }
        });
        api.addListener("dominantSpeakerChanged", (event: DominantSpeakerEvent) => {
          if (cancelled) return;
          noteDominantSpeaker(event.id);
        });
        api.addListener("audioMuteStatusChanged", (event: { muted?: boolean }) => {
          setAudioMuted(event.muted === true);
        });
        api.addListener("videoMuteStatusChanged", (event: { muted?: boolean }) => {
          setVideoMuted(event.muted === true);
        });
        // A gravação mudou (começou ou parou) — vale para quem apertou o
        // botão aqui e para quem gravou pela barra do próprio Jitsi: o
        // selo "● Gravando" aparece para todos os participantes.
        api.addListener("recordingStatusChanged", (event: RecordingStatusEvent) => {
          if (cancelled) return;
          if (event.error) {
            setRecordingError(
              "O Jitsi não conseguiu gravar. Tente de novo ou use a gravação só da sua voz e imagem.",
            );
            setRecordingStarting(false);
            return;
          }
          if (event.mode && event.mode !== "local") return;
          setRecordingStarting(false);
          setJitsiRecordingState(event.on === true);
        });
        // Saiu pelo botão de desligar do Jitsi ou a sala fechou.
        api.addListener("videoConferenceLeft", () => leave());
        api.addListener("readyToClose", () => leave());
      } catch (caught) {
        if (cancelled) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "Não foi possível entrar na chamada de vídeo.",
        );
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(joinTimer);
      try {
        apiRef.current?.dispose();
      } catch {
        // Fechar o modal não depende do Jitsi responder.
      }
      apiRef.current = null;
    };
  }, [room, retry, leave, displayName, setJitsiRecordingState]);

  // Esc sai da chamada (o iframe do Jitsi não rouba o Esc do modal).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") leave();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leave]);

  function toggleAudio() {
    try {
      apiRef.current?.executeCommand("toggleAudio");
    } catch {
      // O botão do próprio Jitsi continua valendo.
    }
  }

  function toggleVideo() {
    try {
      apiRef.current?.executeCommand("toggleVideo");
    } catch {
      // O botão do próprio Jitsi continua valendo.
    }
  }

  function askToRecord() {
    setRecordingError(null);
    if (isRecording) {
      void stopRecording();
      return;
    }
    if (canJitsiRecord) {
      setConsentFor("jitsi");
      return;
    }
    if (canSelfRecord) {
      setConsentFor("self");
      return;
    }
    setRecordingError(
      jitsiRecordingBlockReason() ??
        "Este navegador não permite gravar. Tente no Chrome de computador.",
    );
  }

  /** Grava só o microfone de quem gravou, em paralelo à gravação do
   * Jitsi (áudio leve, Opus a 16 kbps). Serve só para identificar quem
   * falou depois (atividade de voz); nunca sai do aparelho. Se falhar,
   * os nomes viram palpite — a gravação segue normal. */
  async function startRecorderAudio() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recorderAudioStreamRef.current = stream;
      recorderAudioChunksRef.current = [];
      const audioMime = pickMimeType(["audio/webm;codecs=opus", "audio/webm"]);
      const recorder = new MediaRecorder(new MediaStream([audioTrack]), {
        ...(audioMime ? { mimeType: audioMime } : {}),
        audioBitsPerSecond: 16000,
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recorderAudioChunksRef.current.push(event.data);
      };
      recorderAudioRecorderRef.current = recorder;
      recorder.start(1000);
    } catch {
      // Sem o áudio paralelo, os nomes viram palpite — a chamada segue.
      recorderAudioRecorderRef.current = null;
      recorderAudioStreamRef.current = null;
    }
  }

  async function stopRecorderAudio(): Promise<Blob | undefined> {
    const recorder = recorderAudioRecorderRef.current;
    recorderAudioRecorderRef.current = null;
    const finish = () => {
      recorderAudioStreamRef.current?.getTracks().forEach((track) => track.stop());
      recorderAudioStreamRef.current = null;
      const chunks = recorderAudioChunksRef.current;
      recorderAudioChunksRef.current = [];
      return chunks.length > 0
        ? new Blob(chunks, { type: chunks[0]?.type || "audio/webm" })
        : undefined;
    };
    if (!recorder || recorder.state === "inactive") return finish();
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 2000);
      recorder.onstop = () => {
        window.clearTimeout(timer);
        resolve();
      };
      try {
        recorder.stop();
      } catch {
        window.clearTimeout(timer);
        resolve();
      }
    });
    return finish();
  }

  async function startSelfRecording() {
    let stream: MediaStream;
    let audioOnly = false;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioOnly = true;
      } catch {
        throw new Error(
          "Não consegui usar a câmera nem o microfone para gravar. Veja se o navegador permitiu o acesso e tente de novo.",
        );
      }
    }
    selfStreamRef.current = stream;
    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error("Não consegui captar o microfone para gravar.");
    }
    selfVideoChunksRef.current = [];
    selfAudioChunksRef.current = [];
    if (!audioOnly) {
      const videoMime = pickMimeType([
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9,opus",
        "video/webm",
      ]);
      const videoRecorder = new MediaRecorder(
        stream,
        videoMime
          ? { mimeType: videoMime, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 64000 }
          : { videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 64000 },
      );
      videoRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) selfVideoChunksRef.current.push(event.data);
      };
      selfVideoRecorderRef.current = videoRecorder;
      videoRecorder.start(1000);
    }
    // Áudio separado, leve (Opus a 16 kbps), para a transcrição depois:
    // o vídeo é grande demais para enviar pela rota gratuita do site.
    const audioMime = pickMimeType(["audio/webm;codecs=opus", "audio/webm"]);
    const audioRecorder = new MediaRecorder(new MediaStream([audioTrack]), {
      ...(audioMime ? { mimeType: audioMime } : {}),
      audioBitsPerSecond: 16000,
    });
    audioRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) selfAudioChunksRef.current.push(event.data);
    };
    selfAudioRecorderRef.current = audioRecorder;
    audioRecorder.start(1000);
    setSelfRecordingState(true);
  }

  async function confirmRecord() {
    const mode = consentFor;
    setConsentFor(null);
    setRecordingError(null);
    if (mode === "jitsi") {
      setRecordingStarting(true);
      try {
        apiRef.current?.executeCommand("startRecording", { mode: "local" });
        // Áudio paralelo do microfone, para identificar quem falou depois.
        // Começa do zero a cada gravação, para alinhar com o vídeo do Jitsi.
        recorderAudioBlobRef.current = undefined;
        void startRecorderAudio();
        // Se o Jitsi não confirmar com o evento, destrava o botão sozinho.
        window.setTimeout(() => setRecordingStarting(false), 10000);
      } catch {
        setRecordingStarting(false);
        setRecordingError(
          "O Jitsi não aceitou começar a gravação. Tente de novo ou use a gravação só da sua voz e imagem.",
        );
      }
      return;
    }
    if (mode === "self") {
      setRecordingStarting(true);
      try {
        await startSelfRecording();
      } catch (caught) {
        setRecordingError(
          caught instanceof Error ? caught.message : "Não foi possível gravar.",
        );
      } finally {
        setRecordingStarting(false);
      }
    }
  }

  async function stopRecording() {
    setRecordingError(null);
    if (jitsiRecordingRef.current) {
      try {
        apiRef.current?.executeCommand("stopRecording", "local");
      } catch {
        // O evento de status confirma a parada; seguir sem ele também vale.
      }
      setJitsiRecordingState(false);
      recorderAudioBlobRef.current = await stopRecorderAudio();
    }
    if (selfRecordingRef.current) {
      await stopSelfRecording();
      setSelfRecordingState(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chamada de vídeo com ${title}`}
      className="fixed inset-0 z-[90] flex flex-col bg-[#0A1F2D] text-[#F2EFE3]"
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-4">
        <VideoRecordIcon className="h-6 w-6 shrink-0 text-[#F9834E]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-extrabold sm:text-base">
            Chamada de vídeo · {title}
          </span>
          <span className="block truncate text-xs font-semibold text-white/60">
            {status === "ready"
              ? `${participantCount} ${participantCount === 1 ? "pessoa" : "pessoas"} na chamada · Jitsi Meet (gratuito)`
              : status === "error"
                ? "Não foi possível entrar na sala"
                : joinStep === "permission"
                  ? "Pedindo acesso à câmera e ao microfone…"
                  : "Entrando na chamada…"}
          </span>
        </span>
        {isRecording && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]">
            <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-[#0A1F2D]" />
            Gravando {formatDurationMs(elapsedMs)}
          </span>
        )}
        <button
          type="button"
          onClick={toggleAudio}
          disabled={status !== "ready" || leaving}
          aria-label={audioMuted ? "Ligar o microfone" : "Desligar o microfone"}
          aria-pressed={audioMuted}
          title={audioMuted ? "Ligar o microfone" : "Desligar o microfone"}
          className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            audioMuted
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <MicIcon className="h-5 w-5" />
          <span className="hidden sm:inline">{audioMuted ? "Mudo" : "Microfone"}</span>
        </button>
        <button
          type="button"
          onClick={toggleVideo}
          disabled={status !== "ready" || leaving}
          aria-label={videoMuted ? "Ligar a câmera" : "Desligar a câmera"}
          aria-pressed={videoMuted}
          title={videoMuted ? "Ligar a câmera" : "Desligar a câmera"}
          className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            videoMuted
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <VideoRecordIcon className="h-5 w-5" />
          <span className="hidden sm:inline">{videoMuted ? "Sem vídeo" : "Câmera"}</span>
        </button>
        <button
          type="button"
          onClick={askToRecord}
          disabled={status !== "ready" || leaving || recordingStarting}
          aria-label={isRecording ? "Parar a gravação" : "Gravar a reunião"}
          aria-pressed={isRecording}
          title={
            isRecording
              ? "Parar a gravação"
              : canJitsiRecord
                ? "Gravar a reunião (o vídeo fica no seu computador)"
                : "Gravar só a minha voz e imagem (o Jitsi não grava no celular)"
          }
          className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            isRecording
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-3 w-3 rounded-full ${isRecording ? "bg-[#0A1F2D]" : "bg-[#F9834E]"}`}
          />
          <span className="hidden sm:inline">
            {recordingStarting ? "Começando…" : isRecording ? "Parar" : "Gravar"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => leave()}
          disabled={leaving}
          aria-label="Sair da chamada de vídeo e voltar para a conversa"
          title="Sair da chamada"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-4 text-sm font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5 disabled:opacity-50"
        >
          <CloseIcon className="h-5 w-5" />
          {leaving ? "Saindo…" : "Sair da chamada"}
        </button>
      </header>

      {isRecording && (
        <p className="shrink-0 border-b border-white/10 bg-[#F9834E]/15 px-3 py-2 text-center text-xs font-extrabold text-[#F2EFE3] sm:px-4">
          ● Esta reunião está sendo gravada — o vídeo fica só no aparelho de
          quem grava. Ao sair, dá para baixar ou descartar.
        </p>
      )}
      {recordingError && (
        <p className="shrink-0 border-b border-white/10 bg-[#F9834E]/15 px-3 py-2 text-center text-xs font-extrabold text-[#F2EFE3] sm:px-4">
          {recordingError}
        </p>
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="h-full w-full" />
        {status === "loading" && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0A1F2D] px-6 text-center text-sm font-bold text-white/70">
            {joinStep === "permission"
              ? "Pedindo acesso à câmera e ao microfone… permita no navegador se ele perguntar."
              : "Entrando na chamada de vídeo…"}
          </p>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A1F2D] px-6 text-center">
            <p className="max-w-md text-sm font-bold text-[#F2EFE3]">{error}</p>
            <p className="max-w-md text-xs font-semibold text-white/60">
              A sala continua valendo para os outros participantes. Se o vídeo embutido não
              abrir (por exemplo, bloqueio do navegador), dá para entrar pelo link direto do
              Jitsi — no celular, se o navegador nem pedir a permissão, o link direto resolve.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatus("loading");
                  setError(null);
                  setRetry((value) => value + 1);
                }}
                className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
              >
                Tentar de novo
              </button>
              <a
                href={videoCallRoomUrl(room)}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
              >
                Abrir no Jitsi
              </a>
              <button
                type="button"
                onClick={() => leave()}
                className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
              >
                Voltar para a conversa
              </button>
            </div>
          </div>
        )}

        {consentFor && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0A1F2D]/90 px-4">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0A1F2D] p-5 text-center shadow-2xl">
              <p className="text-base font-extrabold">
                {consentFor === "jitsi" ? "Gravar a reunião inteira?" : "Gravar só você?"}
              </p>
              {consentFor === "jitsi" ? (
                <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                  O vídeo de todos é gravado no seu computador pelo Jitsi e
                  salvo na sua pasta Downloads quando a gravação parar. Todos
                  na chamada verão o aviso de gravação. Nada vai para o
                  servidor do bloco.
                </p>
              ) : (
                <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                  O Jitsi não grava no celular, então esta gravação tem só
                  você — sua voz e imagem, neste aparelho. Os outros
                  participantes não aparecem no vídeo. Ao sair da chamada,
                  você baixa ou descarta.
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void confirmRecord()}
                  className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                >
                  Sim, gravar
                </button>
                <button
                  type="button"
                  onClick={() => setConsentFor(null)}
                  className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
