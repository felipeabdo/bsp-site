"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrandStarburst, LogoMark, Spiral } from "@/components/art";
import { CloseIcon, MicIcon, VideoRecordIcon } from "@/components/BspIcons";
import {
  JITSI_DOMAIN,
  JITSI_SCRIPT_URL,
  videoCallRoomUrl,
} from "@/lib/chat-video-calls";
import {
  formatDurationMs,
  jitsiRecordingBlockReason,
  supportsJitsiLocalRecording,
  supportsSelfRecording,
  type CallEndedInfo,
  type DominantSpeakerInterval,
} from "@/lib/chat-call-recording";

/**
 * Chamada de vídeo em tela cheia com o Jitsi Meet gratuito (o servidor é o
 * fairmeeting.net, da fundação Fairkom — Jitsi aberto, sem conta e sem
 * login: o meet.jit.si passou a exigir que um moderador entre com Google ou
 * GitHub para criar a sala, então a chamada anônima embutida não entrava
 * lá de jeito nenhum e ficava parada na tela de pré-entrada do Jitsi).
 *
 * O Jitsi entra por `external_api.js` (carregado sob demanda, só quando
 * alguém abre uma chamada) e vive num iframe dentro deste modal: a mídia
 * vai do aparelho de cada participante para os servidores do Jitsi e de lá
 * para os outros — nunca passa pelo servidor do bloco. O modal só orquestra:
 * entra na sala, mostra quem está dentro, liga/desliga microfone e câmera
 * e sai da chamada. A interface do Jitsi fica escondida por configuração
 * (sem barra de ferramentas, sem marcas d'água, sem tela de "entrar pelo
 * aplicativo", sem avisos em inglês): o que a pessoa vê é só a barra do
 * site, no topo, e os vídeos dos participantes. Por baixo continua sendo
 * o Jitsi — só a cara é do bloco.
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
 *
 * Visual (revisão de 2026-12-08, a partir dos prints do Felipe): nada do
 * Jitsi aparece na tela — sem o aviso "You're now a moderator", sem o
 * rótulo "Abdo (me)". Os nomes aparecem na barra do site, acima do vídeo,
 * com a fonte e as cores do bloco; o aviso de moderador vira o toast
 * "Agora você é um moderador", também do site. A barra única acima do
 * vídeo reúne selo, estado e nomes — nenhuma pílula solta por cima da
 * imagem. A prévia da câmera liga uma vez só (callback ref, sem efeito a
 * cada render) para não piscar.
 *
 * A marca do servidor ("fairmeeting" + círculo verde "fair use") NÃO some
 * por configuração: ela vive na tela de conexão do Jitsi e some sozinha
 * alguns segundos depois de entrar — medido em teste real de navegador
 * (2026-12-08, celular e computador): o círculo está opaco ao entrar e
 * já é só um fantasma ~4 s depois (no computador, ~1 s); o logo some mais
 * devagar e ainda estava visível 30 s depois. Por isso a sala entra
 * escondida atrás do loading do bloco ("Preparando a chamada…") e só
 * aparece 6 s depois de entrar, com um fade — ninguém vê a tela de
 * conexão do servidor. E o logo, que demora mais para sumir, fica coberto
 * pelo selo do bloco no canto do vídeo (o selo é permanente, como a marca
 * de canal de TV). O comando `avatarUrl` da API não funciona nesta versão
 * do Jitsi (provado no mesmo teste: com a câmera desligada, o mosaico
 * continua mostrando a inicial "A" vermelha, não o emblema do bloco),
 * então ele não é usado — o disfarce é o loading + o selo, não o avatar.
 */



type JitsiApiOptions = {
  roomName: string;
  parentNode: HTMLElement;
  width: string | number;
  height: string | number;
  userInfo?: { displayName?: string };
  /** Aparelhos iniciais, pelos rótulos (como o Jitsi documenta). */
  devices?: {
    audioInput?: string;
    audioOutput?: string;
    videoInput?: string;
  };
  configOverwrite?: Record<string, unknown>;
  interfaceConfigOverwrite?: Record<string, unknown>;
};

type JitsiApi = {
  addListener: (event: string, listener: (...args: never[]) => void) => void;
  executeCommand: (command: string, ...args: unknown[]) => void;
  dispose: () => void;
  getParticipantsInfo: () => { displayName?: string; participantId?: string }[];
  /** Troca o aparelho de entrada (rótulo e id, como o Jitsi documenta). */
  setAudioInputDevice: (deviceLabel: string, deviceId?: string) => void;
  setVideoInputDevice: (deviceLabel: string, deviceId?: string) => void;
  setAudioOutputDevice: (deviceLabel: string, deviceId?: string) => void;
};

type DominantSpeakerEvent = {
  id?: string;
};

type ParticipantJoinedEvent = {
  id?: string;
  displayName?: string;
};

type ParticipantRoleChangedEvent = {
  id?: string;
  role?: string;
};

type VideoConferenceJoinedEvent = {
  id?: string;
  roomName?: string;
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
            "Não foi possível carregar a chamada de vídeo. Verifique a internet e tente de novo.",
          ),
        );
      };
      document.head.appendChild(script);
    });
  }
  return jitsiScriptPromise;
}

/**
 * Quanto tempo esperar o Jitsi confirmar que entrou na sala antes de avisar
 * que está demorando — sem desistir nem fechar a chamada. A espera pode ser
 * longa por motivo legítimo (a sala pedindo um moderador, a outra pessoa
 * demorando para aceitar o convite), então o aviso é só um aviso: mostra
 * "Tentar de novo" e o link direto, mas a chamada continua viva por baixo
 * e entra sozinha se o Jitsi liberar. O erro fatal de antes (desistir aos
 * 30 s e fechar a sala) é o que escondia a causa real e matava a entrada.
 */
const JOIN_SLOW_NOTICE_MS = 90_000;

/** Erro que o Jitsi emite pelo evento `errorOccurred` (`{ error: {...} }`). */
type JitsiErrorOccurredEvent = {
  error?: {
    name?: string;
    type?: string;
    isFatal?: boolean;
    recoverable?: boolean;
  };
};

/** A sala pediu um moderador (`membersOnly`): ninguém entra sem ele. */
function isMembersOnlyError(event: JitsiErrorOccurredEvent): boolean {
  return (event.error?.name ?? "").includes("membersOnly");
}

/** Mensagem certa para um erro fatal que o Jitsi reportou. */
function describeJitsiError(event: JitsiErrorOccurredEvent): string {
  const name = event.error?.name ?? "";
  if (name.includes("membersOnly")) {
    return "Esta sala precisa de um moderador para começar. Peça para a outra pessoa abrir a chamada também — quando alguém com a sala aberta entrar, você entra junto.";
  }
  if ((event.error?.type ?? "") === "CONNECTION") {
    return "Não consegui falar com o servidor da chamada. Veja se a internet está funcionando e tente de novo.";
  }
  return "A chamada não conseguiu entrar na sala. Tente de novo ou entre pelo link direto.";
}

/** Aparelho de mídia listado para os seletores da prévia. */
type MediaDeviceChoice = {
  deviceId: string;
  label: string;
};

/** Para todos os trilhos de um stream (a câmera apaga de verdade). */
function stopStreamTracks(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((track) => track.stop());
}

/** "Você e Jéssica", "Você, Jéssica e Rafael": nomes da barra da chamada. */
function formatCallNames(list: { name: string; isSelf: boolean }[]): string {
  const labels = list.map((participant) =>
    participant.isSelf ? "Você" : participant.name,
  );
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} e ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
}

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
 * Lista câmeras e microfones com rótulo (só há rótulo depois da permissão,
 * por isso a prévia pede a mídia primeiro). Devolve listas separadas para
 * os seletores; sem rótulo, mostra "Câmera 1", "Microfone 1".
 */
async function listMediaDevices(): Promise<{
  videoInputs: MediaDeviceChoice[];
  audioInputs: MediaDeviceChoice[];
}> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const videoInputs: MediaDeviceChoice[] = [];
  const audioInputs: MediaDeviceChoice[] = [];
  for (const device of devices) {
    if (device.kind === "videoinput") {
      videoInputs.push({
        deviceId: device.deviceId,
        label: device.label || `Câmera ${videoInputs.length + 1}`,
      });
    }
    if (device.kind === "audioinput") {
      audioInputs.push({
        deviceId: device.deviceId,
        label: device.label || `Microfone ${audioInputs.length + 1}`,
      });
    }
  }
  return { videoInputs, audioInputs };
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
  // Em que parte o modal está: "lobby" é a prévia da própria câmera com as
  // configurações (antes de entrar); "joining" já está entrando na sala do
  // Jitsi; "ready" entrou; "error" não conseguiu entrar de jeito nenhum.
  const [stage, setStage] = useState<"lobby" | "joining" | "ready" | "error">("lobby");
  const stageRef = useRef(stage);
  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);
  const [error, setError] = useState<string | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [participantCount, setParticipantCount] = useState(1);
  // Quem está na chamada, para a barra acima do vídeo (nomes com a fonte
  // e as cores do bloco — o rótulo do Jitsi fica desligado, ver o
  // `hideDisplayName` na criação da sala).
  const [callParticipants, setCallParticipants] = useState<
    { id?: string; name: string; isSelf: boolean }[]
  >([]);
  // Toast "Agora você é um moderador", com a cara do bloco (o aviso do
  // Jitsi fica desligado por configuração).
  const [moderatorToast, setModeratorToast] = useState(false);
  // A sala entra escondida: o espaço da reunião só aparece quando a
  // marca do servidor já sumiu (ver `scheduleMeetingReveal`, abaixo).
  // `meetingRevealing` é o fade de saída do loading (700 ms) antes de o
  // espaço aparecer de fato.
  const [meetingVisible, setMeetingVisible] = useState(false);
  const [meetingRevealing, setMeetingRevealing] = useState(false);
  const revealTimerRef = useRef<number | undefined>(undefined);
  const revealFadeTimerRef = useRef<number | undefined>(undefined);
  // A entrada está demorando (aviso, não desistência) e a sala pediu um
  // moderador (aviso do Jitsi, a chamada continua viva por baixo).
  const [joinSlow, setJoinSlow] = useState(false);
  const [lobbyNotice, setLobbyNotice] = useState<string | null>(null);
  // Aviso não fatal do Jitsi (câmera ou microfone falhou lá dentro): a
  // chamada continua, sem vídeo ou sem áudio.
  const [joinWarning, setJoinWarning] = useState<string | null>(null);

  // Prévia da própria câmera (o stream só existe enquanto a prévia está
  // na tela; ao entrar na chamada ele é parado antes de o Jitsi adquirir
  // a câmera — nunca os dois ao mesmo tempo).
  const previewStreamRef = useRef<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewRunRef = useRef(0);
  const [previewStarting, setPreviewStarting] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAudioOnly, setPreviewAudioOnly] = useState(false);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceChoice[]>([]);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceChoice[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [selectedAudioId, setSelectedAudioId] = useState<string>("");
  const [previewVideoOff, setPreviewVideoOff] = useState(false);
  const [previewAudioOff, setPreviewAudioOff] = useState(false);
  // Medidor do microfone: a barra é mexida direto no DOM (ref), sem
  // estado do React a cada quadro, para não renderizar sem parar.
  const meterBarRef = useRef<HTMLDivElement | null>(null);
  const meterRafRef = useRef(0);
  const meterAudioContextRef = useRef<AudioContext | null>(null);
  // O que a pessoa escolheu na prévia (rótulos para o Jitsi, mudo inicial
  // e só-áudio), guardado em ref para o "Tentar de novo" reutilizar sem
  // precisar abrir a prévia outra vez.
  const chosenDevicesRef = useRef<{
    audioLabel?: string;
    videoLabel?: string;
    audioMuted: boolean;
    videoMuted: boolean;
    audioOnly: boolean;
  }>({ audioMuted: false, videoMuted: false, audioOnly: false });
  const joiningRef = useRef(false);
  const joinTimerRef = useRef<number | undefined>(undefined);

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
  // Id do participante local no Jitsi (vem do `videoConferenceJoined`),
  // para marcar "Você" na lista da barra da chamada.
  const localParticipantIdRef = useRef<string | undefined>(undefined);
  // O toast "Agora você é um moderador" aparece uma só vez por entrada.
  const moderatorToastShownRef = useRef(false);
  const moderatorToastTimerRef = useRef<number | undefined>(undefined);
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
   * instância pública fairmeeting.net, que é a usada pelo site.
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

  /**
   * Toast "Agora você é um moderador", com a cara do bloco: aparece uma
   * só vez por entrada e some sozinho depois de 6 s (ou no X). O aviso
   * do Jitsi ("You're now a moderator") fica desligado por configuração.
   */
  function showModeratorToast() {
    if (moderatorToastShownRef.current) return;
    moderatorToastShownRef.current = true;
    setModeratorToast(true);
    window.clearTimeout(moderatorToastTimerRef.current);
    moderatorToastTimerRef.current = window.setTimeout(() => {
      setModeratorToast(false);
    }, 6000);
  }

  /** Esconde o toast de moderador e libera para aparecer na próxima entrada. */
  function resetModeratorToast() {
    window.clearTimeout(moderatorToastTimerRef.current);
    moderatorToastTimerRef.current = undefined;
    moderatorToastShownRef.current = false;
    setModeratorToast(false);
  }

  /** Limpa os temporizadores da revelação do espaço da reunião. */
  function clearRevealTimers() {
    window.clearTimeout(revealTimerRef.current);
    window.clearTimeout(revealFadeTimerRef.current);
    revealTimerRef.current = undefined;
    revealFadeTimerRef.current = undefined;
  }

  /**
   * Agenda a revelação do espaço da reunião: 6 s depois de entrar, o
   * loading do bloco some com um fade e o vídeo aparece. O tempo é o
   * medido em teste real de navegador (2026-12-08): a marca do servidor
   * ("fair use") está opaca ao entrar e já é só um fantasma ~4 s depois
   * no celular (~1 s no computador) — 6 s deixa margem para rede lenta
   * e câmera real demorando a ligar. O logo do servidor, que some mais
   * devagar, fica coberto pelo selo do bloco no canto do vídeo.
   */
  function scheduleMeetingReveal() {
    clearRevealTimers();
    setMeetingRevealing(false);
    setMeetingVisible(false);
    revealTimerRef.current = window.setTimeout(() => {
      setMeetingRevealing(true);
      revealFadeTimerRef.current = window.setTimeout(() => {
        setMeetingVisible(true);
        setMeetingRevealing(false);
      }, 700);
    }, 6000);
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

  // Para o stream da prévia e o medidor: ficam aqui em cima (estáveis, via
  // useCallback) porque o `leave` usa eles e é definido antes do resto.
  /** Para o medidor do microfone da prévia. */
  const stopMeter = useCallback(() => {
    window.cancelAnimationFrame(meterRafRef.current);
    meterRafRef.current = 0;
    if (meterAudioContextRef.current) {
      void meterAudioContextRef.current.close().catch(() => undefined);
      meterAudioContextRef.current = null;
    }
    if (meterBarRef.current) meterBarRef.current.style.width = "0%";
  }, []);

  /** Para o stream da prévia (a câmera apaga) e o medidor. */
  const stopPreview = useCallback(() => {
    stopMeter();
    stopStreamTracks(previewStreamRef.current);
    previewStreamRef.current = null;
  }, [stopMeter]);

  // Só usa refs (estáveis): pode ir nas dependências dos efeitos sem
  // recriar a chamada a cada render.
  const leave = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    setLeaving(true);
    // A prévia apaga junto (a câmera não fica ligada ao sair).
    stopPreview();
    window.clearTimeout(moderatorToastTimerRef.current);
    window.clearTimeout(joinTimerRef.current);
    clearRevealTimers();
    joiningRef.current = false;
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
  }, [stopPreview]);

  /** Liga o medidor do microfone da prévia (barra mexida direto no DOM). */
  function startMeter(stream: MediaStream) {
    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) return;
    try {
      const AudioContextClass =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextClass) return;
      const context = new AudioContextClass();
      const source = context.createMediaStreamSource(new MediaStream([audioTrack]));
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      meterAudioContextRef.current = context;
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const value = (data[i] - 128) / 128;
          sum += value * value;
        }
        const level = Math.min(1, Math.sqrt(sum / data.length) * 3);
        if (meterBarRef.current) {
          meterBarRef.current.style.width = `${Math.round(level * 100)}%`;
        }
        meterRafRef.current = window.requestAnimationFrame(tick);
      };
      meterRafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Sem medidor, a prévia segue normal.
    }
  }

  const previewVideoOffRef = useRef(false);
  const previewAudioOffRef = useRef(false);

  /**
   * Monta a prévia: pede câmera e microfone (é a prévia que pede, não um
   * pré-voo escondido — a pessoa vê a própria imagem e ajusta tudo ali),
   * lista os aparelhos e liga o medidor. Se a câmera falhar mas o
   * microfone funcionar, a prévia fica só com áudio e a chamada entra com
   * o vídeo desligado. `runId` descarta corridas velhas (troca de aparelho
   * rápida ou fechar o modal no meio do pedido).
   */
  async function startPreview(videoDeviceId?: string, audioDeviceId?: string) {
    const runId = ++previewRunRef.current;
    setPreviewStarting(true);
    setPreviewError(null);
    stopPreview();
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setPreviewError(
        "Este navegador não permite usar a câmera e o microfone aqui dentro. Dá para entrar direto pelo link abaixo.",
      );
      setPreviewStarting(false);
      return;
    }
    let stream: MediaStream;
    let audioOnly = false;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: videoDeviceId ? { deviceId: { exact: videoDeviceId } } : true,
        audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
      });
    } catch (firstError) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
        });
        audioOnly = true;
      } catch {
        if (previewRunRef.current !== runId) return;
        setPreviewError(describeMediaError(firstError));
        setPreviewStarting(false);
        return;
      }
    }
    if (previewRunRef.current !== runId) {
      stopStreamTracks(stream);
      return;
    }
    previewStreamRef.current = stream;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = stream;
    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    if (videoTrack) videoTrack.enabled = !previewVideoOffRef.current;
    if (audioTrack) audioTrack.enabled = !previewAudioOffRef.current;
    setPreviewAudioOnly(audioOnly);
    try {
      const listed = await listMediaDevices();
      if (previewRunRef.current !== runId) {
        stopStreamTracks(stream);
        return;
      }
      setVideoInputs(listed.videoInputs);
      setAudioInputs(listed.audioInputs);
      const videoChoice =
        listed.videoInputs.find((device) => device.deviceId === videoDeviceId) ??
        listed.videoInputs[0];
      const audioChoice =
        listed.audioInputs.find((device) => device.deviceId === audioDeviceId) ??
        listed.audioInputs[0];
      if (videoChoice) setSelectedVideoId(videoChoice.deviceId);
      if (audioChoice) setSelectedAudioId(audioChoice.deviceId);
      chosenDevicesRef.current = {
        audioLabel: audioChoice?.label,
        videoLabel: audioOnly ? undefined : videoChoice?.label,
        audioMuted: previewAudioOffRef.current,
        videoMuted: previewVideoOffRef.current,
        audioOnly,
      };
    } catch {
      // Sem a lista, a prévia segue com o aparelho padrão.
    }
    if (!audioOnly) startMeter(stream);
    setPreviewStarting(false);
  }

  /** Troca a câmera ou o microfone da prévia (reabre só a prévia). */
  async function switchPreviewDevice(kind: "video" | "audio", deviceId: string) {
    if (kind === "video") {
      setSelectedVideoId(deviceId);
      await startPreview(deviceId, selectedAudioId || undefined);
    } else {
      setSelectedAudioId(deviceId);
      await startPreview(selectedVideoId || undefined, deviceId);
    }
  }

  function togglePreviewVideo() {
    const next = !previewVideoOff;
    setPreviewVideoOff(next);
    previewVideoOffRef.current = next;
    const track = previewStreamRef.current?.getVideoTracks()[0];
    if (track) track.enabled = !next;
    chosenDevicesRef.current.videoMuted = next;
  }

  function togglePreviewAudio() {
    const next = !previewAudioOff;
    setPreviewAudioOff(next);
    previewAudioOffRef.current = next;
    const track = previewStreamRef.current?.getAudioTracks()[0];
    if (track) track.enabled = !next;
    chosenDevicesRef.current.audioMuted = next;
  }

  /**
   * Entra na chamada: libera a prévia e cria a sala do Jitsi.
   *
   * A ordem importa: a prévia é parada ANTES de o Jitsi adquirir a
   * câmera, com uma pausa para o sistema liberar o aparelho — se os dois
   * tentassem ao mesmo tempo, no celular a câmera podia continuar ocupada
   * e o Jitsi falhava. A prova está no teste: depois de parar, todo trilho
   * da prévia está `ended`.
   */
  async function joinCall() {
    if (joiningRef.current || stageRef.current === "ready" || leftRef.current) return;
    joiningRef.current = true;
    setError(null);
    setJoinSlow(false);
    setLobbyNotice(null);
    setJoinWarning(null);
    resetModeratorToast();
    // A sala entra escondida atrás do loading do bloco (a marca do
    // servidor só some alguns segundos depois de entrar).
    clearRevealTimers();
    setMeetingRevealing(false);
    setMeetingVisible(false);
    localParticipantIdRef.current = undefined;
    setStage("joining");
    const preview = previewStreamRef.current;
    previewStreamRef.current = null;
    stopMeter();
    stopStreamTracks(preview);
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    if (leftRef.current) {
      joiningRef.current = false;
      return;
    }
    try {
      // Só com a prévia liberada, carrega o Jitsi e entra na sala, já com
      // os aparelhos que a pessoa escolheu na prévia (rótulos) e o mudo
      // inicial dela. Sem câmera (só áudio), começa com o vídeo desligado
      // para o Jitsi não travar pedindo a câmera de novo.
      await loadJitsiScript();
      if (leftRef.current || !containerRef.current || !window.JitsiMeetExternalAPI) {
        joiningRef.current = false;
        return;
      }
      const chosen = chosenDevicesRef.current;
      const devices: { audioInput?: string; videoInput?: string } = {};
      if (chosen.audioLabel) devices.audioInput = chosen.audioLabel;
      if (chosen.videoLabel) devices.videoInput = chosen.videoLabel;
      const api = new window.JitsiMeetExternalAPI(JITSI_DOMAIN, {
        roomName: room,
        parentNode: containerRef.current,
        width: "100%",
        height: "100%",
        userInfo: { displayName: displayNameRef.current },
        ...(Object.keys(devices).length > 0 ? { devices } : {}),
        configOverwrite: {
          // Entra direto na sala, sem a tela de "entrar" do Jitsi.
          // A chave antiga (`prejoinPageEnabled`) não existe mais no
          // Jitsi atual e era ignorada: o app mostrava a pré-entrada e
          // ficava esperando um clique em "Entrar" que nunca vinha — e o
          // modal cobria essa tela com o overlay opaco e desistia aos 30 s.
          prejoinConfig: { enabled: false },
          startWithAudioMuted: chosen.audioMuted || chosen.audioOnly,
          startWithVideoMuted: chosen.videoMuted || chosen.audioOnly,
          // Entrar sempre direto no navegador, sem a tela "Join in app /
          // Join in browser": a chave antiga `disableDeepLinking` está
          // DEPRECADA no Jitsi atual (o próprio código-fonte diz "Use
          // deeplinking.disabled instead") e o servidor a ignora — por
          // isso a tela aparecia mesmo com ela ligada. A chave certa é
          // `deeplinking.disabled`. A antiga fica também, por
          // compatibilidade com versões mais velhas.
          disableDeepLinking: true,
          deeplinking: { disabled: true },
          // Sem a barra de ferramentas do Jitsi: microfone, câmera,
          // gravar e sair ficam na barra do site, no topo do modal.
          // A lista vazia é a forma documentada de esconder a barra.
          toolbarButtons: [],
          // Sem convites, assunto da sala, cronômetro, perfil nem bate-papo
          // do Jitsi (o bate-papo é a própria conversa do site) e sem o
          // menu de clique com o botão direito nos vídeos.
          disableInviteFunctions: true,
          hideConferenceSubject: true,
          hideConferenceTimer: true,
          disableProfile: true,
          disableChat: true,
          remoteVideoMenu: { disabled: true },
          // Sem o rótulo de nome do Jitsi nos vídeos ("Abdo (me)"): o
          // nome de cada participante aparece na barra do site, acima
          // do vídeo, com a fonte e as cores do bloco. O "(me)" é do
          // Jitsi e não some de outro jeito — a chave é a documentada
          // no `config.js` ("Hides the display name from the
          // participant thumbnail").
          hideDisplayName: true,
          // Sem o selo "M" de moderador do Jitsi ao lado do nome.
          disableModeratorIndicator: true,
          // Sem os avisos do Jitsi — "You're now a moderator" e
          // qualquer outro: o aviso de moderador vira o nosso toast,
          // em português e com a cara do bloco. A lista vazia é a forma
          // documentada de não mostrar nenhuma notificação (um valor
          // falso ligaria todas). Os avisos que importam já têm aviso
          // próprio no modal (o selo "● Gravando", os erros de entrada).
          notifications: [],
          disabledNotifications: ["notify.moderator", "notify.grantedTo"],
        },
        interfaceConfigOverwrite: {
          // Sem marcas d'água: nem o logo do Jitsi nem a marca do
          // servidor (o logo "fairmeeting" que aparecia no canto do vídeo).
          SHOW_JITSI_WATERMARK: false,
          SHOW_WATERMARK_FOR_GUESTS: false,
          SHOW_BRAND_WATERMARK: false,
          // Sem a promoção do aplicativo no celular nem o cabeçalho
          // "convide mais pessoas" quando se está sozinho na sala.
          MOBILE_APP_PROMO: false,
          HIDE_INVITE_MORE_HEADER: true,
          SHOW_CHROME_EXTENSION_BANNER: false,
          // Sem avisos de "fulano entrou/saiu", status de presença, selo
          // de qualidade do vídeo nem "Powered by" do Jitsi.
          DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
          DISABLE_PRESENCE_STATUS: true,
          VIDEO_QUALITY_LABEL_DISABLED: true,
          SHOW_POWERED_BY: false,
          // Legado (a barra hoje é `toolbarButtons` no config): sem
          // botões do Jitsi, por compatibilidade com versões mais velhas.
          TOOLBAR_BUTTONS: [],
        },
      });
      apiRef.current = api;
      // Se demorar, avisa sem desistir: a espera pode ser a rede lenta ou
      // a sala pedindo um moderador — a chamada continua viva por baixo e
      // entra sozinha se o Jitsi liberar. Nada de fechar a sala aos 30 s.
      joinTimerRef.current = window.setTimeout(() => {
        if (stageRef.current === "joining") setJoinSlow(true);
      }, JOIN_SLOW_NOTICE_MS);
      const countParticipants = () => {
        try {
          const info = api.getParticipantsInfo();
          setParticipantCount(Math.max(info.length, 1));
          // Nomes para a barra acima do vídeo (quem está na chamada,
          // com a fonte e as cores do bloco). "Você" é quem está
          // entrando; os outros aparecem com o nome do Jitsi.
          const seen = new Map<
            string,
            { id?: string; name: string; isSelf: boolean }
          >();
          // Guarda quem entrou, na ordem de entrada, para atribuir os
          // nomes na transcrição depois (quem sai e volta mantém a
          // primeira entrada).
          for (const participant of info) {
            const name = participant.displayName?.trim();
            if (!name) continue;
            if (participant.participantId) {
              participantIdToNameRef.current.set(participant.participantId, name);
            }
            const key = participant.participantId ?? `nome:${name}`;
            if (!seen.has(key)) {
              seen.set(key, {
                id: participant.participantId,
                name,
                isSelf: localParticipantIdRef.current
                  ? participant.participantId === localParticipantIdRef.current
                  : name === displayNameRef.current,
              });
            }
            if (!participantsRef.current.some((p) => p.name === name)) {
              participantsRef.current.push({
                id: participant.participantId,
                name,
                joinedAt: Date.now(),
              });
            }
          }
          setCallParticipants([...seen.values()]);
        } catch {
          // A contagem é só informativa; a chamada segue sem ela.
        }
      };
      api.addListener("videoConferenceJoined", (event: VideoConferenceJoinedEvent) => {
        if (event.id) localParticipantIdRef.current = event.id;
        window.clearTimeout(joinTimerRef.current);
        joiningRef.current = false;
        setJoinSlow(false);
        setLobbyNotice(null);
        setStage("ready");
        // Entrou: agenda a revelação do espaço da reunião (o loading do
        // bloco cobre a tela de conexão do servidor até a marca dele
        // sumir — ver `scheduleMeetingReveal`).
        scheduleMeetingReveal();
        countParticipants();
        // Aplica os aparelhos escolhidos na prévia (se o `devices` da
        // criação não pegou, este é o plano B — sem erro se falhar).
        try {
          if (chosen.audioLabel) api.setAudioInputDevice(chosen.audioLabel);
        } catch {
          // O Jitsi já usa o aparelho padrão.
        }
        try {
          if (chosen.videoLabel) api.setVideoInputDevice(chosen.videoLabel);
        } catch {
          // O Jitsi já usa o aparelho padrão.
        }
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
        noteDominantSpeaker(event.id);
      });
      // Virou moderador: o aviso do Jitsi fica desligado por
      // configuração e vira o nosso toast, em português e com a cara do
      // bloco. Pela documentação da API, este evento dispara quando o
      // papel do usuário LOCAL muda (none, moderator, participant) — é
      // o mesmo momento em que o Jitsi mostraria o aviso em inglês.
      api.addListener("participantRoleChanged", (event: ParticipantRoleChangedEvent) => {
        if (event.role === "moderator") showModeratorToast();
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
        if (event.error) {
          setRecordingError(
            "Não foi possível gravar. Tente de novo ou use a gravação só da sua voz e imagem.",
          );
          setRecordingStarting(false);
          return;
        }
        if (event.mode && event.mode !== "local") return;
        setRecordingStarting(false);
        setJitsiRecordingState(event.on === true);
      });
      // Erros que o Jitsi reporta de verdade (antes o modal era surdo a
      // eles e só sabia desistir aos 30 s). A sala pedindo um moderador
      // não é fatal: a chamada fica "batendo na porta" e entra sozinha se
      // alguém começar a reunião; erro fatal vira tela de erro.
      api.addListener("errorOccurred", (event: JitsiErrorOccurredEvent) => {
        if (isMembersOnlyError(event)) {
          setLobbyNotice(
            "Esta sala precisa de um moderador para começar. Se a outra pessoa também abrir a chamada, vocês entram juntos quando a reunião começar.",
          );
          return;
        }
        if (event.error?.isFatal) {
          window.clearTimeout(joinTimerRef.current);
          clearRevealTimers();
          joiningRef.current = false;
          try {
            api.dispose();
          } catch {
            // Sair não depende do Jitsi responder.
          }
          if (apiRef.current === api) apiRef.current = null;
          setError(describeJitsiError(event));
          setStage("error");
        }
      });
      // Câmera ou microfone falhou lá dentro do Jitsi: a chamada continua,
      // sem vídeo ou sem áudio — vira aviso, não tela de erro.
      api.addListener("cameraError", () => {
        setJoinWarning(
          "A chamada não conseguiu usar a câmera neste aparelho — você continua na chamada sem vídeo. Dá para tentar ligar a câmera pelo botão Câmera acima.",
        );
      });
      api.addListener("micError", () => {
        setJoinWarning(
          "A chamada não conseguiu usar o microfone neste aparelho — os outros não vão te ouvir. Veja se o navegador permitiu o microfone.",
        );
      });
      // Saiu pelo botão de desligar do Jitsi ou a sala fechou.
      api.addListener("videoConferenceLeft", () => leave());
      api.addListener("readyToClose", () => leave());
    } catch (caught) {
      joiningRef.current = false;
      window.clearTimeout(joinTimerRef.current);
      setError(
        caught instanceof Error
          ? caught.message
          : "Não foi possível entrar na chamada de vídeo.",
      );
      setStage("error");
    }
  }

  /** Desiste da tentativa atual e entra de novo (a sala continua valendo). */
  async function retryJoin() {
    joiningRef.current = false;
    window.clearTimeout(joinTimerRef.current);
    clearRevealTimers();
    try {
      apiRef.current?.dispose();
    } catch {
      // Tentar de novo não depende do Jitsi responder.
    }
    apiRef.current = null;
    await joinCall();
  }

  /** Volta para a prévia (desfaz a entrada e reabre câmera e som). */
  async function backToLobby() {
    joiningRef.current = false;
    window.clearTimeout(joinTimerRef.current);
    clearRevealTimers();
    setMeetingRevealing(false);
    setMeetingVisible(false);
    try {
      apiRef.current?.dispose();
    } catch {
      // Voltar não depende do Jitsi responder.
    }
    apiRef.current = null;
    setJoinSlow(false);
    setLobbyNotice(null);
    setJoinWarning(null);
    resetModeratorToast();
    setError(null);
    setStage("lobby");
    await startPreview(selectedVideoId || undefined, selectedAudioId || undefined);
  }

  // Ao abrir, monta a prévia; ao fechar, para a prévia e fecha o Jitsi.
  useEffect(() => {
    leftRef.current = false;
    // A prévia é assíncrona (getUserMedia): agenda fora do efeito para
    // não encadear renders na montagem.
    const timer = window.setTimeout(() => void startPreview(), 0);
    return () => {
      window.clearTimeout(timer);
      previewRunRef.current += 1;
      stopPreview();
      window.clearTimeout(moderatorToastTimerRef.current);
      window.clearTimeout(joinTimerRef.current);
      clearRevealTimers();
      try {
        apiRef.current?.dispose();
      } catch {
        // Fechar o modal não depende do Jitsi responder.
      }
      apiRef.current = null;
    };
    // A prévia só monta uma vez; trocar de aparelho chama startPreview direto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A prévia liga a câmera uma vez e fica estável: o <video> recebe o
   * stream só quando monta (callback ref, abaixo) e quando o stream é
   * criado (no `startPreview`). Antes, um efeito sem lista de
   * dependências reatribuía `srcObject` a cada render do modal — e
   * qualquer atualização de estado (inclusive do pai) renderiza aqui —
   * e no celular isso fazia a imagem piscar. O <video> desmonta quando
   * a câmera desliga e remonta quando liga; a callback ref religa o
   * stream na remontagem, que era o único caso que o efeito cobria.
   */
  const setPreviewVideoElement = useCallback((element: HTMLVideoElement | null) => {
    previewVideoRef.current = element;
    if (element && previewStreamRef.current) {
      element.srcObject = previewStreamRef.current;
    }
  }, []);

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
          "Não foi possível começar a gravação. Tente de novo ou use a gravação só da sua voz e imagem.",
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
            {stage === "ready"
              ? `${participantCount} ${participantCount === 1 ? "pessoa" : "pessoas"} na chamada`
              : stage === "error"
                ? "Não foi possível entrar na sala"
                : stage === "lobby"
                  ? "Confira sua câmera e som antes de entrar"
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
          disabled={stage !== "ready" || leaving}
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
          disabled={stage !== "ready" || leaving}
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
          disabled={stage !== "ready" || leaving || recordingStarting}
          aria-label={isRecording ? "Parar a gravação" : "Gravar a reunião"}
          aria-pressed={isRecording}
          title={
            isRecording
              ? "Parar a gravação"
              : canJitsiRecord
                ? "Gravar a reunião (o vídeo fica no seu computador)"
                : "Gravar só a minha voz e imagem (a gravação da reunião inteira não funciona no celular)"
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

      {/* Barra única da chamada, acima do vídeo: selo do bloco (tridente
          oficial), o estado da chamada e os nomes de quem está dentro.
          Antes eram três pílulas soltas por cima do vídeo (selo,
          "Entrando…", "Voltar e ajustar…", "Você está na sala…") — nada
          mais fica solto por cima da imagem. O selo da barra é a
          identidade da chamada; o canto do vídeo tem o seu próprio selo
          (abaixo), que cobre a marca do servidor enquanto ela não some. */}
      <div className="flex min-h-0 flex-1 flex-col">
        {(stage === "joining" || stage === "ready") && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 bg-[#0F2C3E] px-3 py-2">
            <span className="flex items-center gap-2">
              <LogoMark className="h-7 w-9 text-[#F9834E]" />
              <span className="leading-tight">
                <span className="block font-display text-sm font-normal tracking-wide text-[#F2EFE3]">
                  Bloco Santo Pecado
                </span>
                <span className="block text-[10px] font-semibold text-white/60">
                  desde 2013
                </span>
              </span>
            </span>
            <span className="min-w-0 flex-1 text-center text-sm font-bold text-[#F2EFE3]">
              {stage === "joining"
                ? "Entrando na chamada de vídeo…"
                : participantCount <= 1
                  ? "Você está na sala — esperando a outra pessoa entrar…"
                  : callParticipants.length > 0
                    ? `Na chamada: ${formatCallNames(callParticipants)}`
                    : `${participantCount} pessoas na chamada`}
            </span>
            {stage === "joining" && (
              <button
                type="button"
                onClick={() => void backToLobby()}
                className="shrink-0 rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3] transition hover:bg-white/10"
              >
                Voltar e ajustar câmera e som
              </button>
            )}
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <div ref={containerRef} className="h-full w-full" />
          {/* Selo do bloco no canto do vídeo: cobre a marca do servidor
              ("fairmeeting"), que fica no canto superior esquerdo do
              vídeo e demora para sumir — medido em teste real: ainda
              visível 30 s depois de entrar. É permanente, como a marca de
              canal de TV: não rouba clique (pointer-events-none) e o vídeo
              dos participantes passa por baixo. Sem ele, a marca do
              servidor apareceria no canto mesmo com as marcas d'água
              desligadas por configuração. */}
          {(stage === "joining" || stage === "ready") && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-2 z-10 flex h-[4.5rem] items-center gap-2 rounded-2xl border border-white/10 bg-[#0A1F2D] px-3 shadow-lg"
            >
              <LogoMark className="h-6 w-8 shrink-0 text-[#F9834E]" />
              <span className="leading-tight">
                <span className="block font-display text-sm font-normal tracking-wide text-[#F2EFE3]">
                  Bloco Santo Pecado
                </span>
                <span className="block text-[10px] font-semibold text-white/60">
                  desde 2013
                </span>
              </span>
            </div>
          )}
          {/* A sala entra escondida: enquanto o Jitsi conecta e a marca
              do servidor ("fair use") ainda está na tela, o espaço da
              reunião fica atrás deste loading do bloco — a entrada
              acontece por baixo dos panos e a imagem só é liberada
              quando a marca já sumiu (6 s depois de entrar, com fade).
              O botão "Voltar e ajustar câmera e som" fica na barra
              acima, fora daqui, então dá para voltar no meio do loading.
              Nada de texto em inglês nem de tela do Jitsi neste meio-tempo. */}
          {(stage === "joining" || (stage === "ready" && !meetingVisible)) && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Preparando a chamada"
              className={`absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[#0A1F2D] px-6 py-10 text-center transition-opacity duration-700 ${
                meetingRevealing ? "pointer-events-none opacity-0" : "opacity-100"
              }`}
            >
              <div
                className="relative flex items-center justify-center"
                aria-hidden="true"
              >
                <Spiral className="h-28 w-28 animate-bsp-spin text-[#28799F]/40" />
                <span className="absolute inset-0 flex items-center justify-center">
                  <LogoMark className="h-14 w-14 animate-bsp-breathe text-[#F9834E]" />
                </span>
                <BrandStarburst className="absolute -right-1 -top-1 h-7 w-7 text-[#F9834E]" />
                <BrandStarburst className="absolute -bottom-1 -left-1 h-5 w-5 text-[#F9834E] opacity-70" />
              </div>
              <div>
                <p className="font-display text-2xl text-[#F2EFE3]">
                  Preparando a chamada…
                </p>
                <p className="mt-2 text-sm font-semibold text-white/60">
                  Só um instante — ajeitando a imagem e o som.
                </p>
              </div>
            </div>
          )}
        {stage === "lobby" && (
          <div className="absolute inset-0 overflow-y-auto bg-[#0A1F2D] px-4 py-6">
            <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
              <div className="text-center">
                <p className="text-base font-extrabold text-[#F2EFE3]">
                  Antes de entrar · {title}
                </p>
                <p className="mt-1 text-sm font-semibold text-white/70">
                  É você na tela — ajuste câmera e som aqui, antes da outra
                  pessoa entrar. Nada disso vai para o servidor.
                </p>
              </div>
              {previewStarting && !previewError && (
                <p className="text-center text-sm font-bold text-white/70">
                  Ligando sua câmera e microfone… permita no navegador se ele
                  perguntar.
                </p>
              )}
              {previewError && (
                <div className="rounded-2xl border border-[#F9834E]/40 bg-[#F9834E]/10 p-4 text-center">
                  <p className="text-sm font-bold text-[#F2EFE3]">{previewError}</p>
                  <button
                    type="button"
                    onClick={() => void startPreview()}
                    className="mt-3 rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                  >
                    Tentar de novo
                  </button>
                </div>
              )}
              {!previewError && (
                <>
                  <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                    {previewAudioOnly || previewVideoOff ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
                        <VideoRecordIcon className="h-10 w-10 text-white/40" />
                        <p className="text-sm font-bold text-white/70">
                          {previewAudioOnly
                            ? "Sem câmera neste aparelho — você entra só com áudio."
                            : "Câmera desligada — ligue abaixo para se ver."}
                        </p>
                      </div>
                    ) : (
                      <video
                        ref={setPreviewVideoElement}
                        autoPlay
                        muted
                        playsInline
                        aria-label="Prévia da sua câmera"
                        className="h-full w-full -scale-x-100 object-cover"
                      />
                    )}
                  </div>
                  {!previewAudioOnly && (
                    <div>
                      <p className="mb-1 flex items-center justify-between text-xs font-extrabold text-[#F2EFE3]">
                        <span>Microfone — fale para testar</span>
                        <span className="font-semibold text-white/60">
                          {previewAudioOff ? "desligado" : "ouvindo…"}
                        </span>
                      </p>
                      <div
                        aria-hidden="true"
                        className="h-2 w-full overflow-hidden rounded-full bg-white/15"
                      >
                        <div
                          ref={meterBarRef}
                          className="h-full rounded-full bg-[#F9834E] transition-[width] duration-75"
                          style={{ width: "0%" }}
                        />
                      </div>
                      <p className="mt-1 text-xs font-semibold text-white/60">
                        A barra laranja deve se mexer com a sua voz. Se não
                        mexer, troque o microfone abaixo.
                      </p>
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-extrabold text-[#F2EFE3]">
                        Câmera
                      </span>
                      <select
                        value={selectedVideoId}
                        disabled={previewAudioOnly || videoInputs.length === 0}
                        onChange={(event) =>
                          void switchPreviewDevice("video", event.target.value)
                        }
                        aria-label="Escolher a câmera"
                        className="w-full rounded-full border border-white/25 bg-[#0F2C3E] px-3 py-2.5 text-sm font-bold text-[#F2EFE3] disabled:opacity-50"
                      >
                        {videoInputs.map((device) => (
                          <option key={device.deviceId} value={device.deviceId}>
                            {device.label}
                          </option>
                        ))}
                        {videoInputs.length === 0 && (
                          <option value="">Nenhuma câmera encontrada</option>
                        )}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-extrabold text-[#F2EFE3]">
                        Microfone
                      </span>
                      <select
                        value={selectedAudioId}
                        disabled={audioInputs.length === 0}
                        onChange={(event) =>
                          void switchPreviewDevice("audio", event.target.value)
                        }
                        aria-label="Escolher o microfone"
                        className="w-full rounded-full border border-white/25 bg-[#0F2C3E] px-3 py-2.5 text-sm font-bold text-[#F2EFE3] disabled:opacity-50"
                      >
                        {audioInputs.map((device) => (
                          <option key={device.deviceId} value={device.deviceId}>
                            {device.label}
                          </option>
                        ))}
                        {audioInputs.length === 0 && (
                          <option value="">Nenhum microfone encontrado</option>
                        )}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={togglePreviewAudio}
                      disabled={previewStarting}
                      aria-pressed={previewAudioOff}
                      className={`flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-extrabold transition disabled:opacity-50 ${
                        previewAudioOff
                          ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
                          : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
                      }`}
                    >
                      <MicIcon className="h-5 w-5" />
                      {previewAudioOff ? "Microfone desligado" : "Microfone ligado"}
                    </button>
                    <button
                      type="button"
                      onClick={togglePreviewVideo}
                      disabled={previewStarting || previewAudioOnly}
                      aria-pressed={previewVideoOff}
                      className={`flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-extrabold transition disabled:opacity-50 ${
                        previewVideoOff
                          ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
                          : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
                      }`}
                    >
                      <VideoRecordIcon className="h-5 w-5" />
                      {previewVideoOff ? "Câmera desligada" : "Câmera ligada"}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void joinCall()}
                    disabled={previewStarting}
                    className="w-full rounded-full bg-[#F9834E] px-4 py-3 text-base font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5 disabled:opacity-50"
                  >
                    Entrar na chamada
                  </button>
                  <p className="text-center text-xs font-semibold text-white/60">
                    Ao entrar, sua câmera e microfone passam para a chamada — a
                    prévia apaga. Enquanto espera a outra pessoa, você se vê na
                    tela da chamada.
                  </p>
                </>
              )}
            </div>
          </div>
        )}
        {(joinSlow || lobbyNotice || joinWarning) && stage === "joining" && (
          <div className="absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 px-3 pb-3">
            {lobbyNotice && (
              <p className="w-full max-w-lg rounded-2xl bg-[#0A1F2D]/90 px-4 py-3 text-center text-sm font-bold text-[#F2EFE3] shadow-lg">
                {lobbyNotice}
              </p>
            )}
            {joinWarning && (
              <p className="w-full max-w-lg rounded-2xl bg-[#0A1F2D]/90 px-4 py-3 text-center text-sm font-bold text-[#F2EFE3] shadow-lg">
                {joinWarning}
              </p>
            )}
            {joinSlow && (
              <div className="flex w-full max-w-lg flex-wrap items-center justify-center gap-2 rounded-2xl bg-[#0A1F2D]/90 px-4 py-3 shadow-lg">
                <p className="w-full text-center text-sm font-bold text-[#F2EFE3]">
                  Ainda entrando… a chamada continua tentando por baixo.
                </p>
                <button
                  type="button"
                  onClick={() => void retryJoin()}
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
                  Abrir em outra aba
                </a>
              </div>
            )}
          </div>
        )}
        {moderatorToast && stage === "ready" && (
          <div
            role="status"
            className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3"
          >
            <p className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#F9834E]/40 bg-[#0F2C3E] px-4 py-2 text-sm font-extrabold text-[#F2EFE3] shadow-lg">
              <LogoMark className="h-4 w-5 text-[#F9834E]" />
              Agora você é um moderador
              <button
                type="button"
                onClick={() => setModeratorToast(false)}
                aria-label="Fechar aviso"
                className="flex h-6 w-6 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-[#F2EFE3]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </p>
          </div>
        )}
        {stage === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A1F2D] px-6 text-center">
            <p className="max-w-md text-sm font-bold text-[#F2EFE3]">{error}</p>
            <p className="max-w-md text-xs font-semibold text-white/60">
              A sala continua valendo para os outros participantes. Se o vídeo embutido não
              abrir (por exemplo, bloqueio do navegador), dá para entrar pelo link direto —
              no celular, se o navegador nem pedir a permissão, o link direto resolve.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void retryJoin()}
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
                Abrir em outra aba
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
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0A1F2D]/90 px-4">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0A1F2D] p-5 text-center shadow-2xl">
              <p className="text-base font-extrabold">
                {consentFor === "jitsi" ? "Gravar a reunião inteira?" : "Gravar só você?"}
              </p>
              {consentFor === "jitsi" ? (
                <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                  O vídeo de todos é gravado no seu computador e
                  salvo na sua pasta Downloads quando a gravação parar. Todos
                  na chamada verão o aviso de gravação. Nada vai para o
                  servidor do bloco.
                </p>
              ) : (
                <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                  A gravação da reunião inteira não funciona no celular,
                  então esta gravação tem só você — sua voz e imagem, neste
                  aparelho. Os outros participantes não aparecem no vídeo.
                  Ao sair da chamada, você baixa ou descarta.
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
    </div>
  );
}
