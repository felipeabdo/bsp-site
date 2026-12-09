"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrandStarburst, LogoMark, Spiral } from "@/components/art";
import {
  CloseIcon,
  GroupIcon,
  HandIcon,
  MicIcon,
  ScreenShareIcon,
  VideoRecordIcon,
} from "@/components/BspIcons";
import {
  JITSI_DOMAIN,
  JITSI_SCRIPT_URL,
  videoCallRoomUrl,
} from "@/lib/chat-video-calls";
import {
  formatDurationMs,
  jitsiRecordingBlockReason,
  nativeRecorderGuide,
  supportsJitsiLocalRecording,
  supportsNativeScreenRecording,
  supportsSelfRecording,
  type CallEndedInfo,
  type DominantSpeakerInterval,
  type ScreenShareInterval,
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
 * - No celular (ou fora do Chrome/Edge), o Jitsi não grava a reunião
 *   inteira: o botão oferece gravar só a própria pessoa com o
 *   MediaRecorder do navegador, ou gravar a reunião inteira com o
 *   gravador de tela do aparelho (o site guia os passos e, ao sair, o
 *   painel pede o vídeo da galeria para transcrever) — a interface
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
 * por configuração: ela vive na tela de conexão do Jitsi — provado com 5
 * variantes de watermark em teste real de navegador (2026-12-08), o
 * fairmeeting ignora todas. O círculo vira um fantasma poucos segundos
 * depois de entrar e o logo some sozinho em menos de 1 minuto — medido
 * em teste real (celular e computador): aos ~20 s o logo ainda está
 * legível, aos ~35 s já é fantasma, aos ~60 s os dois já são só fantasmas
 * bem apagados.
 *
 * NÃO há tampa nenhuma sobre o vídeo — e não pode haver: qualquer
 * retângulo opaco por cima do vídeo ao vivo aparece como um quadrado
 * preto sobre a imagem da câmera. Foi o bug de 2026-12-08 (print do
 * Felipe no A56, sozinho esperando): as duas tampas antigas, na cor de
 * fundo da área do vídeo (#2F2F2F), se sobrepunham no celular (numa tela
 * de 390 px, a tampa do logo ia de x=8 a x=232 e a do "fair use" de x=130
 * a x=250 — 102 px de sobreposição) e formavam um retângulo preto enorme
 * no topo do vídeo dele. A correção (2026-12-08) é a prévia ao vivo
 * cobrir o palco até o logo sumir sozinho (~45 s): ao entrar, a câmera
 * da pessoa continua aparecendo em tela cheia — é a própria imagem dela,
 * não um retângulo — e o palco do Jitsi só é revelado depois, com fade.
 * A câmera passa para o Jitsi na revelação (a prévia é parada, espera a
 * liberação do aparelho como no bug A56 e o vídeo é ligado lá dentro).
 * Sem câmera (só áudio), o loading do bloco fica no lugar da prévia
 * até os 45 s. Sozinho, a prévia continua mostrando a própria câmera
 * enquanto espera; com 2+ pessoas e 45 s desde a entrada, o palco é
 * revelado. Se alguém começar a compartilhar a tela, o palco é revelado
 * na hora (a tela compartilhada importa mais que o logo). O selo do
 * bloco aparece uma única vez, só na barra acima da chamada. O comando
 * `avatarUrl` da API não funciona nesta versão do Jitsi (provado no
 * mesmo teste: com a câmera desligada, o mosaico continua mostrando a
 * inicial "A" vermelha, não o emblema do bloco), então ele não é usado.
 *
 * Quando alguém está sem câmera, o outro lado vê só o avatar dele (inicial
 * colorida) — e não é bug: é o Jitsi mostrando quem entrou sem vídeo.
 * Por isso o lobby avisa com destaque quando a câmera não ligou e o botão
 * de entrar vira "Entrar só com áudio", e durante a chamada aparece a
 * pílula "Fulano está sem câmera — você vê só o avatar dele" (o estado vem
 * do `getRoomsInfo` ao entrar, do evento `participantMuted` depois — o
 * servidor manda o id no campo `id`, não `participantId` — e de uma foto
 * nova a cada 5 s, porque a foto da entrada pode pegar o remoto antes das
 * trilhas dele chegarem).
 * Bug de 2026-12-08: o Felipe testou com o Johnny e cada um só via a
 * própria câmera — o Johnny tinha entrado com a câmera desligada (a prévia
 * dele caiu para só-áudio sem ele perceber) e o retângulo preto no celular
 * dele era o tile da própria câmera desligada na tira lateral do Jitsi,
 * não a nossa tampa. A correção é essa: deixar impossível entrar sem vídeo
 * sem perceber, e explicar na tela quando o outro está sem câmera.
 *
 * Bug de 2026-12-08 (A56 do Felipe): a câmera funcionava no lobby e
 * desligava ao entrar, com o aviso "Sua câmera foi desligada." — e o
 * aviso aparecia mesmo quando a câmera voltava sozinha. Reproduzido em
 * teste com câmera falsa e emulação de celular: ao entrar, o Jitsi
 * desliga o vídeo por ~1-2 s (troca de trilho na entrada) e liga de
 * novo — e o aviso disparava nesse desligamento transitório. No A56
 * de verdade a câmera não voltava: a pausa de 350 ms depois de parar
 * a prévia é curta demais para o Android liberar a câmera, então o
 * Jitsi falhava ao adquirir e ficava sem vídeo. A correção é tripla:
 * pausa maior no celular (1500 ms), aviso só se a câmera continuar
 * desligada 3 s depois, e uma tentativa única de ligar a câmera 2 s
 * após entrar. O plano B de trocar o aparelho depois de entrar
 * (`setVideoInputDevice`/`setAudioInputDevice`) foi removido: o teste
 * A/B provou que ele não é o culpado nem necessário — a escolha da
 * prévia já vai no `devices` da criação.
 *
 * Moderação e fala (só com 3+ pessoas; com 2, ninguém é moderador):
 * quem criou a chamada é o moderador Master (@); ele promove moderadores
 * (+) e passa o Master; se sair, o primeiro promovido vira Master. O
 * moderador libera o microfone de quem está na vez da fila de mãos
 * levantadas e liga/desliga câmera e microfone de qualquer participante;
 * o Master pode encerrar a chamada para todos. Tudo pelo canal de texto
 * do Jitsi (gratuito, fora do servidor do bloco) e pelos comandos do
 * próprio Jitsi — sem serviço pago.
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
  /** Estado real do microfone/câmera local (para sincronizar depois de entrar). */
  isAudioMuted?: () => boolean;
  isVideoMuted?: () => boolean;
  /** Quem está compartilhando a tela agora (ids dos participantes). */
  getContentSharingParticipants?: () => { sharingParticipantIds?: string[] };
  /** Salas e participantes com papel e mudo (para o painel do moderador). */
  getRoomsInfo?: () => unknown;
  /** Mensagem direta para um participante (o canal dos controles do site). */
  sendEndpointTextMessage?: (participantId: string, text: string) => void;
  /** Silencia o microfone ou a câmera de outro participante (só moderador do Jitsi). */
  muteRemoteParticipant?: (participantId: string, mediaType: "audio" | "video") => void;
  /** Dá o papel de moderador do Jitsi a um participante (não há como tirar). */
  grantModerator?: (participantId: string) => void;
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

/**
 * Papéis do site na chamada (só existem com 3+ pessoas; com 2, ninguém
 * é moderador e cada um controla só a própria câmera e o próprio áudio).
 * O Master é quem criou a chamada; o moderador normal é promovido por
 * ele. O Jitsi tem o seu próprio papel de moderador (que dá o
 * `muteRemoteParticipant`); o site promove o Jitsi junto quando promove
 * alguém, mas não há comando para tirar o papel do Jitsi — rebaixar tira
 * os poderes no site, que é por onde os controles passam.
 */
type SiteRole = "master" | "moderator" | "participant";

/** Mapa de papéis do site: quem é Master e quem foi promovido, em ordem. */
type SiteRoles = {
  masterId: string | null;
  masterName: string;
  moderators: { id: string; name: string }[];
};

/**
 * Mensagens do site entre os participantes, pelo canal de texto do Jitsi
 * (`sendEndpointTextMessage` / `endpointTextMessageReceived`): é por aqui
 * que viajam os papéis, a fila de mãos levantadas, o pedido para abrir o
 * microfone de alguém e o "encerrar para todos". O Jitsi só transporta o
 * texto; nada passa pelo servidor do bloco e nada é pago. Dois detalhes
 * desta versão do Jitsi do fairmeeting, provados em sonda crua: o método
 * direto `api.sendEndpointTextMessage(...)` não existe — vai por
 * `executeCommand('sendEndpointTextMessage', id, texto)` — e o evento
 * recebido chega embrulhado em `data` (`{"data":{"senderInfo":...,
 * "eventData":{"text":...}}}`), então o handler desembrulha primeiro.
 */
type BspMessage =
  | {
      type: "bsp-roles";
      masterId: string | null;
      masterName: string;
      moderators: { id: string; name: string }[];
    }
  | {
      type: "bsp-state";
      hands: { id: string; name: string; raisedAt: number }[];
      shares: { id: string; name: string; since: number }[];
    }
  | { type: "bsp-liberar-audio" }
  | { type: "bsp-mute-media"; mediaType: "audio" | "video" }
  | { type: "bsp-enable-media"; mediaType: "audio" | "video" }
  | { type: "bsp-end-call" };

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
// Tempo para a marca do servidor sumir sozinha depois de entrar (medido
// em teste real de navegador, 2026-12-08): aos ~20 s o logo ainda está
// legível, aos ~35 s já é fantasma, aos ~60 s os dois já são só fantasmas.
const LOGO_FADE_MS = 45_000;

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
  creatorDisplayName,
  onLeave,
}: {
  /** Nome da sala (veio do servidor; só participantes da conversa o conhecem). */
  room: string;
  /** Nome da conversa (pessoa ou grupo), para o cabeçalho do modal. */
  title: string;
  /** Nome de quem está entrando, para o Jitsi mostrar na tela. */
  displayName: string;
  /**
   * Nome de quem criou a chamada (vem do servidor): é o moderador Master
   * dela. Sem ele (página de teste), o Master é quem está entrando.
   */
  creatorDisplayName?: string;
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
  // marca do servidor já sumiu (ver `maybeRevealStage`, abaixo).
  // `meetingRevealing` é o fade de saída da cobertura/loading (700 ms)
  // antes de o espaço aparecer de fato.
  const [meetingVisible, setMeetingVisible] = useState(false);
  const [meetingRevealing, setMeetingRevealing] = useState(false);
  const revealTimerRef = useRef<number | undefined>(undefined);
  const revealFadeTimerRef = useRef<number | undefined>(undefined);
  // A prévia ao vivo cobre o palco até a revelação (ver o comentário do
  // cabeçalho): `coverActive` é o estado que desenha a cobertura, e os
  // refs abaixo são a verdade para os temporizadores e ouvintes. O
  // `joinedAtRef` marca a entrada (o logo some ~45 s depois dele) e o
  // `participantCountRef` espelha a contagem para a regra de revelação.
  const [coverActive, setCoverActive] = useState(false);
  const coverActiveRef = useRef(false);
  const coverPlannedRef = useRef(false);
  const joinedAtRef = useRef<number | undefined>(undefined);
  const revealStartedRef = useRef(false);
  const participantCountRef = useRef(1);
  const coverVideoRef = useRef<HTMLVideoElement | null>(null);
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
  const [nativeRecording, setNativeRecording] = useState(false);
  const [recordingStarting, setRecordingStarting] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [consentFor, setConsentFor] = useState<
    "jitsi" | "self" | "native" | "choose" | null
  >(null);
  const [leaving, setLeaving] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  // Suporte do navegador, calculado na montagem (o modal só monta no
  // cliente, depois de o usuário entrar na chamada — nunca no servidor).
  const [canJitsiRecord] = useState(() => supportsJitsiLocalRecording());
  const [canSelfRecord] = useState(() => supportsSelfRecording());
  const [canNativeRecord] = useState(() => supportsNativeScreenRecording());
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
  // Quem criou a chamada (nome do servidor; sem ele, quem está entrando).
  const creatorName = (creatorDisplayName?.trim() || displayName).trim();
  const creatorNameRef = useRef(creatorName);
  useEffect(() => {
    creatorNameRef.current = creatorName;
  }, [creatorName]);
  // Id local no Jitsi também em estado (para o papel do site redesenhar).
  const [localId, setLocalId] = useState<string | undefined>(undefined);
  // Compartilhar a tela: quem está compartilhando agora (local + remotos).
  const [screenSharers, setScreenSharers] = useState<
    { id?: string; name: string; isSelf: boolean }[]
  >([]);
  const [isSharingLocal, setIsSharingLocal] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  // Espelho do compartilhamento local e o timer que explica o paywall:
  // o fairmeeting cobra €10/30 dias para compartilhar a tela e não avisa
  // o site quando bloqueia — se o compartilhamento não começar em 12 s,
  // o botão mostra o motivo em vez de falhar em silêncio.
  const isSharingLocalRef = useRef(false);
  const shareStartTimerRef = useRef<number | undefined>(undefined);
  function clearShareStartTimer() {
    window.clearTimeout(shareStartTimerRef.current);
    shareStartTimerRef.current = undefined;
  }
  // Intervalos de tela compartilhada abertos (relógio do aparelho; vira
  // milissegundos desde o começo da gravação ao sair).
  const openSharesRef = useRef<
    { participantId?: string; name: string; sinceWall: number }[]
  >([]);
  const screenSharesRef = useRef<
    { participantId?: string; name: string; startWall: number; endWall: number }[]
  >([]);
  // Mão levantada e fila para falar (ordem de quem levantou primeiro).
  const [raisedHands, setRaisedHands] = useState<
    { id: string; name: string; raisedAt: number }[]
  >([]);
  const [handRaised, setHandRaised] = useState(false);
  // Papéis do site (Master @, moderador +, participante): o estado
  // desenha a tela e o ref serve aos ouvintes do Jitsi (que não se
  // recriam a cada render). `applyRoles` mantém os dois juntos.
  const [siteRoles, setSiteRoles] = useState<SiteRoles>({
    masterId: null,
    masterName: creatorName,
    moderators: [],
  });
  const siteRolesRef = useRef<SiteRoles>(siteRoles);
  function applyRoles(next: SiteRoles) {
    siteRolesRef.current = next;
    setSiteRoles(next);
  }
  // Sou moderador no servidor da chamada (Jitsi)? Só ele pode silenciar
  // alguém direto pelo Jitsi; o resto vai por mensagem do site.
  const [isJitsiModerator, setIsJitsiModerator] = useState(false);
  // Microfone e câmera de cada participante (para o painel do moderador).
  const [remoteMedia, setRemoteMedia] = useState<
    Record<string, { audioMuted: boolean; videoMuted: boolean }>
  >({});
  // Lista de participantes (fila, papéis e controles do moderador).
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Confirmar o "encerrar para todos" (dois toques, para não encerrar sem querer).
  const [confirmEndCall, setConfirmEndCall] = useState(false);
  // Câmera ou microfone falhou lá dentro do Jitsi: aviso que fica na
  // tela durante a chamada (não some ao entrar, como o aviso de entrada).
  const [cameraFailed, setCameraFailed] = useState(false);
  const [micFailed, setMicFailed] = useState(false);
  // Aviso curto no rodapé (ex.: "O moderador desligou seu microfone").
  const [infoToast, setInfoToast] = useState<string | null>(null);
  const infoToastTimerRef = useRef<number | undefined>(undefined);
  // Aviso "câmera/microfone desligado" só depois de confirmar que
  // continuou desligado (o Jitsi desliga por ~1-2 s ao entrar e o
  // aviso não pode disparar nesse desligamento transitório).
  const videoMuteToastTimerRef = useRef<number | undefined>(undefined);
  const audioMuteToastTimerRef = useRef<number | undefined>(undefined);
  // Tentativa única de religar a câmera se ela ficar desligada ao entrar.
  const cameraRecoverTimerRef = useRef<number | undefined>(undefined);
  // O moderador encerrou a chamada para todos (aviso antes de sair).
  const [endCallNotice, setEndCallNotice] = useState<string | null>(null);
  // De onde veio o último toque no microfone/câmera: o próprio botão
  // (não avisa nada) ou de fora — moderador ou Jitsi (avisa no rodapé).
  const userToggleAudioRef = useRef(false);
  const userToggleVideoRef = useRef(false);
  const masterHeartbeatRef = useRef<number | undefined>(undefined);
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
  const nativeRecordingRef = useRef(false);
  const everRecordedRef = useRef<{ jitsi: boolean; self: boolean; native: boolean }>({
    jitsi: false,
    self: false,
    native: false,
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

  const isRecording = jitsiRecording || selfRecording || nativeRecording;

  // Moderação só existe com 3+ pessoas na chamada; com 2, ninguém é
  // moderador e cada um controla só a própria câmera e o próprio áudio.
  const moderationActive = participantCount >= 3;
  // Meu papel no site (dorme com 2 pessoas). Sem Master definido ainda,
  // quem criou a chamada já é o Master.
  const mySiteRole: SiteRole = !moderationActive
    ? "participant"
    : (localId && siteRoles.masterId === localId) ||
        (!siteRoles.masterId && creatorName === displayName)
      ? "master"
      : localId && siteRoles.moderators.some((m) => m.id === localId)
        ? "moderator"
        : "participant";

  /** Aviso curto no rodapé, que some sozinho depois de 6 s. */
  function showInfoToast(text: string) {
    setInfoToast(text);
    window.clearTimeout(infoToastTimerRef.current);
    infoToastTimerRef.current = window.setTimeout(() => {
      setInfoToast(null);
    }, 6000);
  }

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
   * Liga/desliga a gravação com o gravador de tela do aparelho (celular):
   * o vídeo é do aparelho, o site só marca o tempo e quem falou. A linha
   * do tempo recomeça do zero a cada gravação, junto com o vídeo.
   */
  const setNativeRecordingState = useCallback((value: boolean) => {
    nativeRecordingRef.current = value;
    setNativeRecording(value);
    if (value) {
      everRecordedRef.current.native = true;
      markRecordingStarted();
      dominantTimelineRef.current = [];
      currentDominantRef.current = null;
    }
  }, []);

  /**
   * Registra uma troca de falante dominante do Jitsi, em milissegundos
   * desde o começo da gravação. Só vale durante a gravação da reunião
   * inteira (Jitsi no computador ou gravador de tela no celular): fora
   * dela não há áudio para transcrever depois. O evento é da API externa
   * do Jitsi (`dominantSpeakerChanged`, `{ id }`) e funciona na
   * instância pública fairmeeting.net, que é a usada pelo site.
   */
  function noteDominantSpeaker(id: string | undefined) {
    if (
      !id ||
      (!jitsiRecordingRef.current && !nativeRecordingRef.current) ||
      !recordingStartedAtRef.current
    )
      return;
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

  // Espelhos em ref da fila e da mão local (para os ouvintes do Jitsi).
  const raisedHandsRef = useRef(raisedHands);
  useEffect(() => {
    raisedHandsRef.current = raisedHands;
  }, [raisedHands]);
  const handRaisedRef = useRef(false);
  // Quem o servidor fez moderador (só para a sucessão do Master).
  const jitsiModeratorIdRef = useRef<string | undefined>(undefined);

  /** Nome de um participante pelo id do Jitsi (ou o id, sem nome). */
  function nameOfParticipant(id: string | undefined): string {
    if (!id) return "Alguém";
    if (id === localParticipantIdRef.current) return displayNameRef.current;
    return participantIdToNameRef.current.get(id) ?? id;
  }

  /** Manda uma mensagem do site para um participante (canal do Jitsi). */
  function sendBsp(participantId: string, message: BspMessage) {
    // O canal do site viaja pelo Jitsi: o método direto
    // `api.sendEndpointTextMessage(...)` NÃO existe na versão do Jitsi do
    // fairmeeting (provado em sonda crua: `is not a function`) — o certo é
    // o comando `executeCommand('sendEndpointTextMessage', id, texto)`,
    // provado que chega no outro lado. Sem isso, papéis, Master, liberação
    // de áudio e "encerrar para todos" não chegavam a ninguém, em silêncio.
    const api = apiRef.current;
    if (!api) return;
    const text = JSON.stringify(message);
    try {
      if (typeof api.sendEndpointTextMessage === "function") {
        api.sendEndpointTextMessage(participantId, text);
      } else {
        api.executeCommand("sendEndpointTextMessage", participantId, text);
      }
    } catch {
      // Sem o canal, o controle não chega — a chamada segue normal.
    }
  }

  /** Manda uma mensagem do site para todos os outros participantes. */
  function broadcastBsp(message: BspMessage) {
    const api = apiRef.current;
    if (!api) return;
    let ids: string[] = [];
    try {
      ids = api
        .getParticipantsInfo()
        .map((p) => p.participantId)
        .filter(
          (id): id is string => !!id && id !== localParticipantIdRef.current,
        );
    } catch {
      return;
    }
    for (const id of ids) sendBsp(id, message);
  }

  /** Espalha os papéis do site (Master e moderadores) para todos. */
  function broadcastRoles() {
    const roles = siteRolesRef.current;
    broadcastBsp({
      type: "bsp-roles",
      masterId: roles.masterId,
      masterName: roles.masterName,
      moderators: roles.moderators,
    });
  }

  /** Manda a fila e as telas abertas para quem acabou de entrar (só ele). */
  function broadcastStateTo(participantId: string) {
    sendBsp(participantId, {
      type: "bsp-state",
      hands: raisedHandsRef.current,
      shares: openSharesRef.current.map((s) => ({
        id: s.participantId ?? "",
        name: s.name,
        since: s.sinceWall,
      })),
    });
  }

  /** Abre um intervalo de tela compartilhada (o instante vem de quem chama). */
  function noteShareStart(participantId: string, name: string, sinceWall: number) {
    if (openSharesRef.current.some((s) => s.participantId === participantId)) return;
    openSharesRef.current.push({ participantId, name, sinceWall });
  }

  /** Fecha o intervalo de tela compartilhada de alguém (se estava aberto). */
  function noteShareEnd(participantId: string, endWall: number) {
    const open = openSharesRef.current.find(
      (s) => s.participantId === participantId,
    );
    if (!open) return;
    openSharesRef.current = openSharesRef.current.filter(
      (s) => s.participantId !== participantId,
    );
    screenSharesRef.current.push({
      participantId: open.participantId,
      name: open.name,
      startWall: open.sinceWall,
      endWall,
    });
  }

  /**
   * Linha do tempo de telas compartilhadas para a transcrição: intervalos
   * em milissegundos desde o começo da gravação (só vale na gravação do
   * Jitsi). Quem começou a compartilhar antes de a gravação começar entra
   * no 0:00; quem parou antes dela começar não aparece.
   */
  function closeScreenShareTimeline(nowWall: number): ScreenShareInterval[] {
    const recStart = recordingStartedAtRef.current
      ? Date.parse(recordingStartedAtRef.current)
      : null;
    if (recStart === null) return [];
    const now = nowWall;
    const closed = screenSharesRef.current.map((s) => ({ ...s }));
    for (const open of openSharesRef.current) {
      closed.push({
        participantId: open.participantId,
        name: open.name,
        startWall: open.sinceWall,
        endWall: now,
      });
    }
    openSharesRef.current = [];
    return closed
      .filter((s) => s.endWall > recStart)
      .map((s) => ({
        participantId: s.participantId,
        name:
          participantIdToNameRef.current.get(s.participantId ?? "") ?? s.name,
        start: Math.max(0, s.startWall - recStart),
        end: s.endWall - recStart,
      }))
      .filter((s) => s.end > s.start)
      .sort((a, b) => a.start - b.start);
  }

  /** Lê quem é moderador no Jitsi e o mudo de cada um (foto do momento). */
  async function refreshRoomsInfo() {
    const api = apiRef.current;
    if (!api?.getRoomsInfo) return;
    try {
      const raw = api.getRoomsInfo() as unknown;
      const info =
        raw && typeof (raw as { then?: unknown }).then === "function"
          ? await (raw as Promise<unknown>)
          : raw;
      const rooms = Array.isArray(info)
        ? info
        : ((info as { rooms?: unknown[] } | null)?.rooms ?? []);
      const next: Record<string, { audioMuted: boolean; videoMuted: boolean }> = {};
      let jitsiModeratorId: string | undefined;
      for (const room of rooms as { participants?: unknown[] }[]) {
        for (const p of room.participants ?? []) {
          const part = p as {
            participantId?: string;
            id?: string;
            displayName?: string;
            role?: string;
            audioMuted?: boolean;
            videoMuted?: boolean;
          };
          const id = part.participantId ?? part.id;
          if (!id) continue;
          if (part.displayName?.trim()) {
            participantIdToNameRef.current.set(id, part.displayName.trim());
          }
          next[id] = {
            audioMuted: part.audioMuted === true,
            videoMuted: part.videoMuted === true,
          };
          if (part.role === "moderator") {
            if (!jitsiModeratorId) jitsiModeratorId = id;
            if (id === localParticipantIdRef.current) setIsJitsiModerator(true);
          }
        }
      }
      setRemoteMedia(next);
      if (jitsiModeratorId) jitsiModeratorIdRef.current = jitsiModeratorId;
    } catch {
      // Sem a foto, os estados chegam pelos eventos — a chamada segue.
    }
  }

  /**
   * Define quem é o Master (só quando não há um, ou quando ele saiu):
   * primeiro quem o Master promoveu, senão quem criou a chamada, senão
   * quem o servidor fez moderador, senão quem entrou primeiro. Quando
   * sou eu o novo Master, espalho os papéis e aviso.
   */
  function refreshRoles() {
    const api = apiRef.current;
    if (!api || leftRef.current) return;
    let info: { displayName?: string; participantId?: string }[] = [];
    try {
      info = api.getParticipantsInfo();
    } catch {
      return;
    }
    const present = info
      .filter((p) => p.participantId)
      .map((p) => ({
        id: p.participantId as string,
        name: (p.displayName ?? "").trim(),
      }));
    if (present.length === 0) return;
    const roles = siteRolesRef.current;
    const masterPresent = roles.masterId
      ? present.some((p) => p.id === roles.masterId)
      : false;
    if (roles.masterId && masterPresent) return;
    const firstModerator = roles.moderators.find((m) =>
      present.some((p) => p.id === m.id),
    );
    const creator = present.find((p) => p.name === creatorNameRef.current);
    const jitsiMod = jitsiModeratorIdRef.current
      ? present.find((p) => p.id === jitsiModeratorIdRef.current)
      : undefined;
    const earliest = [...present].sort((a, b) => {
      const ja =
        participantsRef.current.find((p) => p.id === a.id)?.joinedAt ?? 0;
      const jb =
        participantsRef.current.find((p) => p.id === b.id)?.joinedAt ?? 0;
      return ja - jb;
    })[0];
    const nextMaster = firstModerator ?? creator ?? jitsiMod ?? earliest;
    if (!nextMaster) return;
    const hadMaster = !!roles.masterId;
    const wasMaster = roles.masterId === localParticipantIdRef.current;
    applyRoles({
      masterId: nextMaster.id,
      masterName: nextMaster.name,
      moderators: roles.moderators.filter((m) => m.id !== nextMaster.id),
    });
    // Sucessão de verdade (o Master anterior saiu): o novo Master avisa
    // e espalha os papéis. Na definição inicial não há o que avisar.
    if (hadMaster && nextMaster.id === localParticipantIdRef.current && !wasMaster) {
      showInfoToast("Você agora é o moderador Master da chamada.");
      broadcastRoles();
    }
  }

  /** Aplica uma mensagem do site que chegou de outro participante. */
  function handleEndpointTextMessage(senderId: string | undefined, text: string) {
    if (!senderId || senderId === localParticipantIdRef.current) return;
    let msg: BspMessage | null = null;
    try {
      const parsed = JSON.parse(text) as BspMessage;
      if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
        msg = parsed;
      }
    } catch {
      return;
    }
    if (!msg) return;
    const roles = siteRolesRef.current;
    const senderIsModerator =
      roles.masterId === senderId ||
      roles.moderators.some((m) => m.id === senderId);
    switch (msg.type) {
      case "bsp-roles": {
        // Só o Master escreve os papéis; aceita também de quem o servidor
        // fez moderador, caso o Master ainda não tenha espalhado.
        const fromMaster = roles.masterId === senderId;
        const fromJitsiMod = jitsiModeratorIdRef.current === senderId;
        if (!fromMaster && !fromJitsiMod && roles.masterId) return;
        const wasMaster = roles.masterId === localParticipantIdRef.current;
        applyRoles({
          masterId: msg.masterId,
          masterName: msg.masterName,
          moderators: msg.moderators,
        });
        if (msg.masterId === localParticipantIdRef.current && !wasMaster) {
          showInfoToast("Você agora é o moderador Master da chamada.");
        }
        return;
      }
      case "bsp-state": {
        // Quem entrou tarde recebe a fila e as telas que já estavam abertas.
        setRaisedHands((prev) => {
          const merged = [...prev];
          for (const hand of msg.hands) {
            if (!merged.some((h) => h.id === hand.id)) {
              merged.push({
                ...hand,
                name:
                  participantIdToNameRef.current.get(hand.id) ?? hand.name,
              });
            }
          }
          merged.sort((a, b) => a.raisedAt - b.raisedAt);
          return merged;
        });
        for (const share of msg.shares) {
          if (!share.id) continue;
          if (
            !openSharesRef.current.some((s) => s.participantId === share.id)
          ) {
            openSharesRef.current.push({
              participantId: share.id,
              name:
                participantIdToNameRef.current.get(share.id) ?? share.name,
              sinceWall: share.since,
            });
          }
          setScreenSharers((prev) =>
            prev.some((s) => s.id === share.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: share.id,
                    name:
                      participantIdToNameRef.current.get(share.id) ??
                      share.name,
                    isSelf: false,
                  },
                ],
          );
        }
        return;
      }
      case "bsp-liberar-audio": {
        if (!senderIsModerator) return;
        showInfoToast("O moderador liberou seu microfone — pode falar.");
        try {
          if (apiRef.current?.isAudioMuted?.() === true) toggleAudio();
        } catch {
          // O botão Microfone continua valendo.
        }
        if (handRaisedRef.current) {
          try {
            apiRef.current?.executeCommand("toggleRaiseHand");
          } catch {
            // A fila atualiza pelo evento do Jitsi.
          }
        }
        return;
      }
      case "bsp-mute-media":
      case "bsp-enable-media": {
        if (!senderIsModerator) return;
        const enable = msg.type === "bsp-enable-media";
        const mediaType = msg.mediaType;
        let isMuted = false;
        try {
          isMuted =
            mediaType === "audio"
              ? apiRef.current?.isAudioMuted?.() === true
              : apiRef.current?.isVideoMuted?.() === true;
        } catch {
          isMuted = false;
        }
        if (enable && isMuted) {
          if (mediaType === "audio") toggleAudio();
          else toggleVideo();
          showInfoToast(
            mediaType === "audio"
              ? "O moderador ligou seu microfone."
              : "O moderador ligou sua câmera.",
          );
        } else if (!enable && !isMuted) {
          if (mediaType === "audio") toggleAudio();
          else toggleVideo();
          showInfoToast(
            mediaType === "audio"
              ? "O moderador desligou seu microfone."
              : "O moderador desligou sua câmera.",
          );
        }
        return;
      }
      case "bsp-end-call": {
        if (leftRef.current) return;
        setEndCallNotice("O moderador encerrou a chamada para todos.");
        window.setTimeout(() => leave(), 1800);
        return;
      }
      default:
        return;
    }
  }

  /** Abre o microfone de quem está na vez da fila (só moderador, 3+ pessoas). */
  function liberateAudio(participantId: string) {
    if (!moderationActive || mySiteRole === "participant") return;
    sendBsp(participantId, { type: "bsp-liberar-audio" });
  }

  /**
   * Liga ou desliga o microfone/câmera de alguém (só moderador, 3+ pessoas).
   * Desligar usa o silêncio do Jitsi quando sou moderador lá (vale na hora,
   * mesmo se o outro aparelho demorar); ligar — e desligar sem ser moderador
   * do Jitsi — vai por mensagem do site e o aparelho da pessoa aplica
   * (o Jitsi não tem comando para ligar o microfone de outra pessoa).
   */
  function setParticipantMedia(
    participantId: string,
    mediaType: "audio" | "video",
    enable: boolean,
  ) {
    if (!moderationActive || mySiteRole === "participant") return;
    if (!enable && isJitsiModerator) {
      const api = apiRef.current;
      try {
        if (typeof api?.muteRemoteParticipant === "function") {
          api.muteRemoteParticipant(participantId, mediaType);
          return;
        }
      } catch {
        // Cai para a mensagem do site.
      }
    }
    sendBsp(participantId, {
      type: enable ? "bsp-enable-media" : "bsp-mute-media",
      mediaType,
    });
  }

  /** Promove alguém a moderador (só o Master, 3+ pessoas). */
  function promoteModerator(participantId: string) {
    if (!moderationActive || mySiteRole !== "master") return;
    const name = nameOfParticipant(participantId);
    try {
      const api = apiRef.current;
      if (typeof api?.grantModerator === "function") {
        api.grantModerator(participantId);
      } else {
        api?.executeCommand("grantModerator", participantId);
      }
    } catch {
      // O papel no site já vale; o do Jitsi é reforço.
    }
    const roles = siteRolesRef.current;
    if (roles.moderators.some((m) => m.id === participantId)) return;
    applyRoles({
      ...roles,
      moderators: [...roles.moderators, { id: participantId, name }],
    });
    broadcastRoles();
  }

  /** Rebaixa um moderador (só o Master). No Jitsi não há como tirar o
   *  papel — mas os controles passam pelo site, então ele perde os poderes. */
  function demoteModerator(participantId: string) {
    if (!moderationActive || mySiteRole !== "master") return;
    const roles = siteRolesRef.current;
    applyRoles({
      ...roles,
      moderators: roles.moderators.filter((m) => m.id !== participantId),
    });
    broadcastRoles();
  }

  /**
   * Passa o Master para um moderador (só o Master): quem passa vira
   * moderador normal (no fim da fila) e perde o cargo na hora.
   */
  function passMaster(participantId: string) {
    if (!moderationActive || mySiteRole !== "master") return;
    const roles = siteRolesRef.current;
    const target = roles.moderators.find((m) => m.id === participantId);
    if (!target) return;
    const myId = localParticipantIdRef.current;
    const myName = displayNameRef.current;
    applyRoles({
      masterId: target.id,
      masterName: target.name,
      moderators: [
        ...roles.moderators.filter((m) => m.id !== participantId),
        ...(myId ? [{ id: myId, name: myName }] : []),
      ],
    });
    broadcastRoles();
    showInfoToast(`${target.name} agora é o moderador Master da chamada.`);
  }

  /** Encerra a chamada para todos (só o Master): avisa e sai junto. */
  function endCallForEveryone() {
    if (!moderationActive || mySiteRole !== "master") return;
    broadcastBsp({ type: "bsp-end-call" });
    leave();
  }

  /** Limpa os temporizadores da revelação do espaço da reunião. */
  function clearRevealTimers() {
    window.clearTimeout(revealTimerRef.current);
    window.clearTimeout(revealFadeTimerRef.current);
    revealTimerRef.current = undefined;
    revealFadeTimerRef.current = undefined;
  }

  /** Zera o estado da cobertura do palco (entrada, saída, erro, retry). */
  function resetCoverState() {
    clearRevealTimers();
    setCoverActive(false);
    coverActiveRef.current = false;
    coverPlannedRef.current = false;
    joinedAtRef.current = undefined;
    revealStartedRef.current = false;
  }

  /**
   * Decide se o palco já pode ser revelado. A regra é: 45 s desde a
   * entrada (o logo do servidor some sozinho até lá) E, quando a
   * prévia está cobrindo, 2+ pessoas na chamada — sozinho, a prévia
   * continua mostrando a própria câmera enquanto espera, que é o que
   * a pessoa quer ver. Sem câmera (só áudio), o loading fica no lugar
   * da prévia e o palco é revelado aos 45 s de qualquer jeito. Com
   * `force` (alguém começou a compartilhar a tela), revela na hora:
   * a tela compartilhada importa mais que o logo.
   */
  function maybeRevealStage(force = false) {
    if (revealStartedRef.current || leftRef.current) return;
    if (stageRef.current !== "ready") return;
    const joinedAt = joinedAtRef.current;
    if (!joinedAt) return;
    if (!force) {
      const elapsed = Date.now() - joinedAt;
      if (elapsed < LOGO_FADE_MS) {
        // Agenda para quando completar os 45 s (se ainda não agendado).
        if (revealTimerRef.current === undefined) {
          revealTimerRef.current = window.setTimeout(
            () => void maybeRevealStage(),
            LOGO_FADE_MS - elapsed,
          );
        }
        return;
      }
      if (coverActiveRef.current && participantCountRef.current < 2) return;
    }
    void revealStage();
  }

  /**
   * Revela o palco: devolve a câmera ao Jitsi e tira a cobertura com
   * fade. A ordem importa: a prévia é parada e o aparelho precisa ser
   * liberado antes de o Jitsi adquirir a câmera — a mesma pausa do bug
   * A56 (1500 ms no celular, 350 ms no computador). Só depois o vídeo
   * é ligado lá dentro e, com ele aparecendo no palco, a cobertura sai
   * com fade de 700 ms (a prévia congelada no último quadro é o que se
   * vê nesse meio-tempo — a própria imagem da pessoa, sem retângulo).
   */
  async function revealStage() {
    if (revealStartedRef.current || leftRef.current) return;
    revealStartedRef.current = true;
    const api = apiRef.current;
    // O que a pessoa queria ao entrar (a prévia pode ter mudado isso
    // com o botão Câmera enquanto cobria o palco).
    const wantedVideoOn =
      !chosenDevicesRef.current.videoMuted &&
      !chosenDevicesRef.current.audioOnly;
    const preview = previewStreamRef.current;
    const previewVideoTrack = preview?.getVideoTracks()[0];
    const hasLivePreviewVideo =
      !!previewVideoTrack &&
      previewVideoTrack.readyState === "live" &&
      !previewVideoOffRef.current;
    if (hasLivePreviewVideo) {
      previewVideoTrack.stop();
      const releaseWaitMs =
        typeof window !== "undefined" &&
        window.matchMedia?.("(pointer: coarse)").matches
          ? 1500
          : 350;
      await new Promise((resolve) => window.setTimeout(resolve, releaseWaitMs));
      if (leftRef.current || apiRef.current !== api || !api) return;
      try {
        api.executeCommand("toggleVideo");
      } catch {
        // O botão Câmera continua valendo.
      }
      // Espera o vídeo aparecer no palco antes de revelar.
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (leftRef.current || apiRef.current !== api) return;
    } else if (wantedVideoOn) {
      // Sem prévia com vídeo (entrou só com áudio, ou a prévia falhou):
      // o Jitsi adquire a câmera agora, direto.
      try {
        api?.executeCommand("toggleVideo");
      } catch {
        // O botão Câmera continua valendo.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (leftRef.current || apiRef.current !== api) return;
    }
    // Recuperação da câmera (bug A56, 2026-12-08): se entrei com a
    // câmera ligada mas o Jitsi ficou com ela desligada, tento ligar uma
    // única vez — antes essa tentativa era 2 s depois de entrar; agora
    // ela é na revelação, porque o vídeo começa mudo de propósito até lá.
    if (wantedVideoOn) {
      try {
        if (apiRef.current === api && api?.isVideoMuted?.() === true) {
          api.executeCommand("toggleVideo");
        }
      } catch {
        // O botão Câmera continua valendo.
      }
    }
    // Fade de saída da cobertura/loading e revela o palco.
    setMeetingRevealing(true);
    revealFadeTimerRef.current = window.setTimeout(() => {
      setMeetingVisible(true);
      setMeetingRevealing(false);
      setCoverActive(false);
      coverActiveRef.current = false;
    }, 700);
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
    window.clearTimeout(infoToastTimerRef.current);
    window.clearTimeout(videoMuteToastTimerRef.current);
    window.clearTimeout(audioMuteToastTimerRef.current);
    window.clearTimeout(cameraRecoverTimerRef.current);
    window.clearInterval(masterHeartbeatRef.current);
    masterHeartbeatRef.current = undefined;
    clearShareStartTimer();
    window.clearTimeout(joinTimerRef.current);
    resetCoverState();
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
        if (nativeRecordingRef.current) {
          // O vídeo fica na galeria; só o áudio paralelo do microfone
          // precisa parar aqui (serve para identificar quem falou).
          recorderAudioBlobRef.current = await stopRecorderAudio();
          setNativeRecordingState(false);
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
        : everRecordedRef.current.native
          ? "native"
          : everRecordedRef.current.self
            ? "self"
            : null;
      // A linha do tempo só vale para a gravação da reunião inteira
      // (Jitsi no computador ou gravador de tela no celular); na gravação
      // só da própria pessoa, tudo é de quem gravou.
      const dominantSpeakerTimeline =
        source === "jitsi" || source === "native"
          ? closeDominantTimeline()
          : undefined;
      // Telas compartilhadas, no mesmo relógio da gravação (vira marcador
      // na transcrição). Relativo à primeira gravação da chamada.
      const screenShareTimeline =
        source === "jitsi" || source === "native"
          ? closeScreenShareTimeline(Date.now())
          : undefined;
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
              screenShareTimeline,
            };
      try {
        apiRef.current?.dispose();
      } catch {
        // Sair não depende do Jitsi responder.
      }
      apiRef.current = null;
      onLeaveRef.current(info);
    })();
  }, [stopPreview, setNativeRecordingState]);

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
    // A sala entra escondida (a marca do servidor só some alguns
    // segundos depois de entrar — ver o comentário do cabeçalho).
    resetCoverState();
    setMeetingRevealing(false);
    setMeetingVisible(false);
    localParticipantIdRef.current = undefined;
    setLocalId(undefined);
    // Zera o estado da chamada anterior (fila, telas, papéis e avisos).
    openSharesRef.current = [];
    screenSharesRef.current = [];
    setScreenSharers([]);
    setIsSharingLocal(false);
    setShareError(null);
    setRaisedHands([]);
    handRaisedRef.current = false;
    setHandRaised(false);
    applyRoles({
      masterId: null,
      masterName: creatorNameRef.current,
      moderators: [],
    });
    setIsJitsiModerator(false);
    jitsiModeratorIdRef.current = undefined;
    setRemoteMedia({});
    setDrawerOpen(false);
    setCameraFailed(false);
    setMicFailed(false);
    setInfoToast(null);
    setEndCallNotice(null);
    setStage("joining");
    // A prévia NÃO é parada ao entrar: o vídeo dela cobre o palco até o
    // logo do servidor sumir sozinho (~45 s) — ver o comentário do
    // cabeçalho. Só o microfone da prévia é parado (o medidor vai junto);
    // a câmera fica com a prévia e o Jitsi entra com o vídeo mudo de
    // propósito (`startWithVideoMuted: true`, abaixo), sem adquirir a
    // câmera — no celular, os dois ao mesmo tempo fariam o Jitsi falhar
    // (bug A56, 2026-12-08). A câmera passa para o Jitsi na revelação.
    const preview = previewStreamRef.current;
    preview?.getAudioTracks().forEach((track) => track.stop());
    stopMeter();
    const previewVideoTrack = preview?.getVideoTracks()[0];
    coverPlannedRef.current =
      !chosenDevicesRef.current.audioOnly &&
      !chosenDevicesRef.current.videoMuted &&
      !!previewVideoTrack &&
      previewVideoTrack.readyState === "live";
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
          // O vídeo começa mudo de propósito: a prévia ao vivo cobre o
          // palco até o logo do servidor sumir (~45 s) e só na revelação
          // a câmera passa para o Jitsi (ver `revealStage`). Sem isso, o
          // Jitsi adquiriria a câmera ao entrar, enquanto a prévia ainda
          // está com ela — no celular, ele falhava (bug A56).
          startWithVideoMuted: true,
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
          participantCountRef.current = Math.max(info.length, 1);
          setParticipantCount(participantCountRef.current);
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
          // O Master é definido (ou sucedido) a cada mudança de quem está
          // dentro — ver `refreshRoles`.
          refreshRoles();
        } catch {
          // A contagem é só informativa; a chamada segue sem ela.
        }
      };
      api.addListener("videoConferenceJoined", (event: VideoConferenceJoinedEvent) => {
        if (event.id) {
          localParticipantIdRef.current = event.id;
          setLocalId(event.id);
        }
        window.clearTimeout(joinTimerRef.current);
        joiningRef.current = false;
        setJoinSlow(false);
        setLobbyNotice(null);
        setStage("ready");
        // Entrou: a prévia ao vivo cobre o palco até o logo do servidor
        // sumir sozinho (~45 s) — ver `maybeRevealStage`. Sem câmera, o
        // loading do bloco fica no lugar da prévia até lá.
        joinedAtRef.current = Date.now();
        revealStartedRef.current = false;
        setCoverActive(coverPlannedRef.current);
        coverActiveRef.current = coverPlannedRef.current;
        clearRevealTimers();
        revealTimerRef.current = window.setTimeout(
          () => void maybeRevealStage(),
          LOGO_FADE_MS,
        );
        countParticipants();
        // Sincroniza o estado real do microfone e da câmera (se o Jitsi
        // entrou com um deles desligado, o botão mostra o estado certo —
        // antes, o botão podia dizer "Câmera" com ela desligada lá dentro).
        // Com a prévia cobrindo o palco, o vídeo do Jitsi está mudo de
        // propósito até a revelação: o botão Câmera mostra o estado da
        // prévia, não o do Jitsi — e a recuperação da câmera (bug A56)
        // agora é na revelação, ver `revealStage`.
        try {
          const audioMutedNow = api.isAudioMuted?.();
          if (typeof audioMutedNow === "boolean") setAudioMuted(audioMutedNow);
          if (coverActiveRef.current) {
            setVideoMuted(previewVideoOffRef.current);
          } else {
            const videoMutedNow = api.isVideoMuted?.();
            if (typeof videoMutedNow === "boolean") setVideoMuted(videoMutedNow);
          }
        } catch {
          // O estado inicial da prévia continua valendo.
        }
        // Foto do momento (papéis e mudos) e quem é o Master da chamada.
        void refreshRoomsInfo();
        refreshRoles();
        // Se alguém já está compartilhando quando entro, mostro o aviso.
        try {
          const sharing =
            api.getContentSharingParticipants?.().sharingParticipantIds ?? [];
          for (const id of sharing) {
            if (!id || id === localParticipantIdRef.current) continue;
            noteShareStart(id, nameOfParticipant(id), Date.now());
            setScreenSharers((prev) =>
              prev.some((s) => s.id === id)
                ? prev
                : [...prev, { id, name: nameOfParticipant(id), isSelf: false }],
            );
          }
        } catch {
          // O evento de partilha avisa quando mudar.
        }
        // Sem plano B de trocar o aparelho depois de entrar: a escolha
        // da prévia já vai no `devices` da criação, e trocar aqui
        // (`setVideoInputDevice`/`setAudioInputDevice`) recria o trilho
        // no meio da entrada — risco à toa no celular. O teste A/B de
        // 2026-12-08 provou que a câmera entra normalmente sem ele.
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
      // Quem entra tarde recebe a fila, as telas abertas e os papéis.
      api.addListener("participantJoined", (event: ParticipantJoinedEvent) => {
        if (!event.id) return;
        broadcastStateTo(event.id);
        const roles = siteRolesRef.current;
        if (roles.masterId === localParticipantIdRef.current) {
          sendBsp(event.id, {
            type: "bsp-roles",
            masterId: roles.masterId,
            masterName: roles.masterName,
            moderators: roles.moderators,
          });
        }
        void refreshRoomsInfo();
      });
      // Quem sai leva a mão e a tela junto; se era o Master, a sucessão
      // acontece no `countParticipants` (que roda antes, pelo ouvinte acima).
      api.addListener("participantLeft", (event: { id?: string }) => {
        const id = event.id;
        if (!id) return;
        noteShareEnd(id, Date.now());
        setScreenSharers((prev) => prev.filter((s) => s.id !== id));
        setRaisedHands((prev) => prev.filter((h) => h.id !== id));
        setRemoteMedia((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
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
        // Virei moderador no servidor: posso silenciar alguém direto.
        if (
          event.role === "moderator" &&
          (!event.id || event.id === localParticipantIdRef.current)
        ) {
          setIsJitsiModerator(true);
          if (event.id) jitsiModeratorIdRef.current = event.id;
        }
      });
      api.addListener("audioMuteStatusChanged", (event: { muted?: boolean }) => {
        setAudioMuted(event.muted === true);
        if (event.muted === true) {
          if (userToggleAudioRef.current) {
            userToggleAudioRef.current = false;
          } else {
            // Só avisa se continuar desligado 3 s depois: ao entrar, o
            // Jitsi desliga por ~1-2 s e volta sozinho (bug A56).
            window.clearTimeout(audioMuteToastTimerRef.current);
            audioMuteToastTimerRef.current = window.setTimeout(() => {
              try {
                if (!leftRef.current && api.isAudioMuted?.() === true) {
                  showInfoToast("Seu microfone foi desligado.");
                }
              } catch {
                // O botão Microfone continua valendo.
              }
            }, 3000);
          }
        } else {
          window.clearTimeout(audioMuteToastTimerRef.current);
          userToggleAudioRef.current = false;
          setMicFailed(false);
        }
      });
      api.addListener("videoMuteStatusChanged", (event: { muted?: boolean }) => {
        // Enquanto a prévia cobre o palco, o estado da câmera é o da
        // prévia (o vídeo do Jitsi está mudo de propósito até a
        // revelação) — o evento do Jitsi não manda aqui, nem o aviso
        // "Sua câmera foi desligada." (o mudo é intencional, não falha).
        if (coverActiveRef.current) return;
        setVideoMuted(event.muted === true);
        if (event.muted === true) {
          if (userToggleVideoRef.current) {
            userToggleVideoRef.current = false;
          } else {
            // Só avisa se continuar desligada 3 s depois: ao entrar, o
            // Jitsi desliga o vídeo por ~1-2 s e liga de novo — e o
            // aviso disparava nesse desligamento transitório (bug A56,
            // provado em teste com câmera falsa e celular emulado).
            window.clearTimeout(videoMuteToastTimerRef.current);
            videoMuteToastTimerRef.current = window.setTimeout(() => {
              try {
                if (!leftRef.current && api.isVideoMuted?.() === true) {
                  showInfoToast("Sua câmera foi desligada.");
                }
              } catch {
                // O botão Câmera continua valendo.
              }
            }, 3000);
          }
        } else {
          window.clearTimeout(videoMuteToastTimerRef.current);
          userToggleVideoRef.current = false;
          setCameraFailed(false);
        }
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
        if (event.on === true) setRecordingError(null);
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
          // A câmera não fica ligada sem ninguém vendo: a prévia é
          // parada junto (o "Tentar de novo" liga o vídeo na revelação).
          stopPreview();
          resetCoverState();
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
      // sem vídeo ou sem áudio — vira aviso, não tela de erro. O aviso
      // fica na tela durante a chamada (não some ao entrar) com o botão
      // para tentar ligar a câmera de novo.
      api.addListener("cameraError", () => {
        setCameraFailed(true);
        setJoinWarning(
          "A chamada não conseguiu usar a câmera neste aparelho — você continua na chamada sem vídeo. Dá para tentar ligar a câmera pelo botão Câmera acima.",
        );
      });
      api.addListener("micError", () => {
        setMicFailed(true);
        setJoinWarning(
          "A chamada não conseguiu usar o microfone neste aparelho — os outros não vão te ouvir. Veja se o navegador permitiu o microfone.",
        );
      });
      // Alguém silenciou ou voltou o microfone/câmera de outra pessoa.
      // O servidor manda o id no campo `id` (a documentação do Jitsi diz
      // `participantId`, mas o fairmeeting manda `id` — aceitar os dois,
      // senão o evento é ignorado e o estado do remoto fica preso na foto
      // da entrada, que pode dizer "desligado" antes das trilhas chegarem).
      api.addListener(
        "participantMuted",
        (event: {
          id?: string;
          participantId?: string;
          isMuted?: boolean;
          mediaType?: string;
        }) => {
          const id = event.id ?? event.participantId;
          if (!id) return;
          const key =
            event.mediaType === "video" ? "videoMuted" : "audioMuted";
          setRemoteMedia((prev) => ({
            ...prev,
            [id]: {
              ...(prev[id] ?? { audioMuted: false, videoMuted: false }),
              [key]: event.isMuted === true,
            },
          }));
        },
      );
      // Mão levantada (ou abaixada): o valor é 0 ao abaixar e o instante
      // em que levantou ao levantar — é o que ordena a fila, igual para
      // todos. Sem ele, cada um veria uma ordem diferente.
      api.addListener(
        "raiseHandUpdated",
        (event: { id?: string; handRaised?: number }) => {
          const id = event.id;
          if (!id) return;
          const raisedAt = event.handRaised ?? 0;
          if (id === localParticipantIdRef.current) {
            const raised = raisedAt !== 0;
            handRaisedRef.current = raised;
            setHandRaised(raised);
          }
          setRaisedHands((prev) => {
            if (raisedAt === 0) return prev.filter((h) => h.id !== id);
            const at =
              raisedAt > 1_000_000_000_000 ? raisedAt : Date.now();
            const next = prev.filter((h) => h.id !== id);
            next.push({ id, name: nameOfParticipant(id), raisedAt: at });
            next.sort((a, b) => a.raisedAt - b.raisedAt);
            return next;
          });
        },
      );
      // Eu comecei ou parei de compartilhar a tela (só o local).
      api.addListener(
        "screenSharingStatusChanged",
        (event: { on?: boolean }) => {
          const on = event.on === true;
          setIsSharingLocal(on);
          isSharingLocalRef.current = on;
          clearShareStartTimer();
          if (on) setShareError(null);
          const myId = localParticipantIdRef.current ?? "";
          const myName = displayNameRef.current;
          if (on) {
            if (myId) noteShareStart(myId, myName, Date.now());
            setScreenSharers((prev) =>
              prev.some((s) => s.isSelf)
                ? prev
                : [...prev, { id: myId || undefined, name: myName, isSelf: true }],
            );
          } else {
            if (myId) noteShareEnd(myId, Date.now());
            setScreenSharers((prev) => prev.filter((s) => !s.isSelf));
          }
        },
      );
      // Alguém (remoto) começou ou parou de compartilhar a tela.
      api.addListener(
        "contentSharingParticipantsChanged",
        (event: { data?: string[]; sharingParticipantIds?: string[] }) => {
          const myId = localParticipantIdRef.current;
          const remoteIds = (event.data ?? event.sharingParticipantIds ?? []).filter(
            (id): id is string => !!id && id !== myId,
          );
          const wasSharingRemote = new Set(
            openSharesRef.current
              .map((s) => s.participantId)
              .filter((id): id is string => !!id && id !== myId),
          );
          for (const id of remoteIds) {
            if (!wasSharingRemote.has(id))
              noteShareStart(id, nameOfParticipant(id), Date.now());
          }
          for (const id of wasSharingRemote) {
            if (!remoteIds.includes(id)) noteShareEnd(id, Date.now());
          }
          setScreenSharers((prev) => {
            const next = prev.filter(
              (s) => s.isSelf || remoteIds.includes(s.id ?? ""),
            );
            for (const id of remoteIds) {
              if (!next.some((s) => s.id === id)) {
                next.push({ id, name: nameOfParticipant(id), isSelf: false });
              }
            }
            return next;
          });
        },
      );
      // Mensagem do site de outro participante (papéis, fila, controles).
      // O evento chega embrulhado — `{"data":{"senderInfo":{...},
      // "eventData":{"text":"..."}}}` (provado em sonda crua em
      // 2026-12-08) — por isso desembrulha `event.data` primeiro; sem
      // isso, `senderId` ficava vazio e a mensagem era descartada em
      // silêncio, então nada do canal do site chegava (papéis, Master,
      // fila, controles). Aceita os dois formatos por segurança.
      api.addListener(
        "endpointTextMessageReceived",
        (event: {
          data?: {
            senderInfo?: { id?: string; jid?: string };
            eventData?: { name?: string; text?: string };
            senderId?: string;
            text?: string;
          };
          senderInfo?: { id?: string; jid?: string };
          eventData?: { name?: string; text?: string };
          senderId?: string;
          text?: string;
        }) => {
          const payload = event.data ?? event;
          const senderId =
            payload.senderInfo?.id ??
            payload.senderInfo?.jid ??
            payload.senderId;
          const text = payload.eventData?.text ?? payload.text ?? "";
          if (senderId && text) handleEndpointTextMessage(senderId, text);
        },
      );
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
    window.clearInterval(masterHeartbeatRef.current);
    masterHeartbeatRef.current = undefined;
    window.clearTimeout(infoToastTimerRef.current);
    setInfoToast(null);
    setDrawerOpen(false);
    clearShareStartTimer();
    resetCoverState();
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
    window.clearInterval(masterHeartbeatRef.current);
    masterHeartbeatRef.current = undefined;
    window.clearTimeout(infoToastTimerRef.current);
    setInfoToast(null);
    setDrawerOpen(false);
    clearShareStartTimer();
    resetCoverState();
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
      window.clearTimeout(infoToastTimerRef.current);
      window.clearTimeout(videoMuteToastTimerRef.current);
      window.clearTimeout(audioMuteToastTimerRef.current);
      window.clearTimeout(cameraRecoverTimerRef.current);
      window.clearInterval(masterHeartbeatRef.current);
      masterHeartbeatRef.current = undefined;
      clearShareStartTimer();
      window.clearTimeout(joinTimerRef.current);
      resetCoverState();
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

  // O Master espalha os papéis a cada 30 s (quem entrou tarde ou perdeu
  // uma mensagem aprende os papéis sem precisar pedir).
  useEffect(() => {
    window.clearInterval(masterHeartbeatRef.current);
    masterHeartbeatRef.current = undefined;
    if (stage !== "ready" || mySiteRole !== "master" || leftRef.current) return;
    broadcastRoles();
    masterHeartbeatRef.current = window.setInterval(() => {
      broadcastRoles();
    }, 30_000);
    return () => {
      window.clearInterval(masterHeartbeatRef.current);
      masterHeartbeatRef.current = undefined;
    };
    // broadcastRoles só usa refs e o apiRef: não precisa estar nas deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, mySiteRole]);

  // Reconcilia o mudo de cada participante com o servidor a cada 5 s
  // enquanto a chamada está ativa. Sem isso, o estado do remoto fica preso
  // na foto do `getRoomsInfo` tirada na entrada, que pode pegar o remoto
  // antes das trilhas dele chegarem (microfone e câmera "desligados" mesmo
  // com tudo ligado — bug visto em 2026-12-08: a lista dizia "câmera
  // desligada" e a pílula "está sem câmera" com o vídeo dele na tela). O
  // evento `participantMuted` nem sempre chega nesta versão do Jitsi do
  // servidor, então a foto periódica é o plano B. É só uma leitura local
  // no iframe, sem rede e sem custo para o servidor do bloco.
  useEffect(() => {
    if (stage !== "ready" || leftRef.current) return;
    const timer = window.setInterval(() => {
      void refreshRoomsInfo();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [stage]);

  // Reavalia a revelação do palco quando alguém entra ou sai (a regra
  // é 2+ pessoas e 45 s — ver `maybeRevealStage`).
  useEffect(() => {
    if (stage === "ready") maybeRevealStage();
    // maybeRevealStage só usa refs e estado estável.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantCount, stage]);

  // Alguém começou a compartilhar a tela: o palco é revelado na hora,
  // mesmo antes dos 45 s — a tela compartilhada importa mais que o logo.
  useEffect(() => {
    if (stage === "ready" && screenSharers.length > 0) maybeRevealStage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenSharers, stage]);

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

  /**
   * O vídeo da cobertura do palco: a mesma prévia ao vivo, em tela
   * cheia, enquanto o logo do servidor não sumiu (ver o comentário do
   * cabeçalho). O elemento do lobby desmonta ao entrar; este monta no
   * lugar e religa o mesmo stream — sem reabrir a câmera.
   */
  const setCoverVideoElement = useCallback((element: HTMLVideoElement | null) => {
    coverVideoRef.current = element;
    if (element && previewStreamRef.current) {
      element.srcObject = previewStreamRef.current;
    }
  }, []);

  // Esc sai da chamada (o iframe do Jitsi não rouba o Esc do modal).
  // Com a lista de participantes aberta, o Esc fecha só a lista.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (drawerOpen) {
        setDrawerOpen(false);
        return;
      }
      leave();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leave, drawerOpen]);

  function toggleAudio() {
    // Marca que fui eu (o ouvinte de mudo só avisa quando o mudo veio de fora).
    userToggleAudioRef.current = true;
    try {
      apiRef.current?.executeCommand("toggleAudio");
    } catch {
      // O botão do próprio Jitsi continua valendo.
    }
  }

  function toggleVideo() {
    userToggleVideoRef.current = true;
    // Enquanto a prévia cobre o palco, o botão mexe na prévia: o vídeo
    // do Jitsi está mudo de propósito até a revelação, e é a prévia que
    // a pessoa está vendo. Depois de revelado, o botão volta a mexer no
    // Jitsi, como antes.
    if (coverActiveRef.current && previewStreamRef.current) {
      togglePreviewVideo();
      setVideoMuted(previewVideoOffRef.current);
      return;
    }
    try {
      apiRef.current?.executeCommand("toggleVideo");
    } catch {
      // O botão do próprio Jitsi continua valendo.
    }
  }

  /** Levanta ou abaixa a mão (pedir para falar): a fila atualiza pelo evento do Jitsi. */
  function toggleHand() {
    try {
      apiRef.current?.executeCommand("toggleRaiseHand");
    } catch {
      // O botão do próprio Jitsi continua valendo.
    }
  }

  /**
   * Compartilha ou para de compartilhar a tela (Jitsi). No celular, o
   * navegador quase nunca permite — aí o botão avisa em vez de falhar
   * em silêncio. A gravação (computador) continua durante o
   * compartilhamento: ela grava a aba, que já tem a tela.
   */
  function toggleShareScreen() {
    setShareError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getDisplayMedia
    ) {
      setShareError(
        "Este navegador não permite compartilhar a tela — no celular, a maioria não permite. Dá para compartilhar do computador.",
      );
      return;
    }
    // Parando: o Jitsi desliga sozinho; não há o que esperar.
    if (isSharingLocalRef.current) {
      clearShareStartTimer();
      try {
        apiRef.current?.executeCommand("toggleShareScreen");
      } catch {
        setShareError("Não consegui parar o compartilhamento. Tente de novo.");
      }
      return;
    }
    try {
      apiRef.current?.executeCommand("toggleShareScreen");
    } catch {
      setShareError("Não consegui compartilhar a tela. Tente de novo.");
      return;
    }
    // Começando: o fairmeeting não avisa o site quando bloqueia o
    // compartilhamento atrás do paywall (€10/30 dias). Se nada começar
    // em 12 s, o botão explica o motivo em vez de falhar em silêncio.
    clearShareStartTimer();
    shareStartTimerRef.current = window.setTimeout(() => {
      if (!isSharingLocalRef.current) {
        setShareError(
          "O compartilhamento não começou. O fairmeeting cobra €10 por 30 dias para compartilhar a tela — sem a atualização, o botão só abre o aviso dele. Toque em “Não compartilho nada” no aviso para voltar à chamada.",
        );
      }
    }, 12000);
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
    // No celular, a reunião inteira é gravada com o gravador de tela do
    // aparelho: abre a escolha entre ela e gravar só a própria pessoa.
    if (canNativeRecord) {
      setConsentFor("choose");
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
        // Se o Jitsi não confirmar com o evento, destrava o botão sozinho
        // e avisa: sem isso a gravação falhava em silêncio (o botão só
        // voltava para "Gravar").
        window.setTimeout(() => {
          setRecordingStarting(false);
          if (!jitsiRecordingRef.current) {
            setRecordingError(
              "A gravação do Jitsi não começou. Tente de novo ou use a gravação só da sua voz e imagem.",
            );
          }
        }, 10000);
      } catch {
        setRecordingStarting(false);
        setRecordingError(
          "Não foi possível começar a gravação. Tente de novo ou use a gravação só da sua voz e imagem.",
        );
      }
      return;
    }
    if (mode === "native") {
      // O vídeo é do gravador de tela do aparelho: o site só marca o
      // tempo e quem falou. O áudio paralelo do microfone identifica
      // quem falou depois (e confirma a linha do tempo do Jitsi).
      recorderAudioBlobRef.current = undefined;
      setNativeRecordingState(true);
      void startRecorderAudio();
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
    if (nativeRecordingRef.current) {
      recorderAudioBlobRef.current = await stopRecorderAudio();
      setNativeRecordingState(false);
      showInfoToast(
        "Pare a gravação na barra de notificações — o vídeo fica na sua galeria.",
      );
    }
  }

  // Passo a passo do gravador de tela do aparelho (só muda com o aparelho).
  const nativeGuide = nativeRecorderGuide();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chamada de vídeo com ${title}`}
      className="fixed inset-0 z-[90] flex flex-col bg-[#0A1F2D] text-[#F2EFE3]"
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-4">
        <span className="flex min-w-0 grow basis-full items-center gap-2 sm:basis-0">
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
        </span>
        {isRecording && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]">
            <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-[#0A1F2D]" />
            {nativeRecording ? "Gravando no aparelho" : "Gravando"}{" "}
            {formatDurationMs(elapsedMs)}
          </span>
        )}
        <button
          type="button"
          onClick={toggleAudio}
          disabled={stage !== "ready" || leaving}
          aria-label={audioMuted ? "Ligar o microfone" : "Desligar o microfone"}
          aria-pressed={audioMuted}
          title={audioMuted ? "Ligar o microfone" : "Desligar o microfone"}
          className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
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
          className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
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
          onClick={toggleShareScreen}
          disabled={stage !== "ready" || leaving}
          aria-label={
            isSharingLocal
              ? "Parar de compartilhar a tela"
              : "Compartilhar a tela com todos na chamada"
          }
          aria-pressed={isSharingLocal}
          title={
            isSharingLocal
              ? "Parar de compartilhar a tela"
              : "Compartilhar a tela (a tela aparece para todos; no celular, o navegador quase nunca permite)"
          }
          className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            isSharingLocal
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <ScreenShareIcon className="h-5 w-5" />
          <span className="hidden sm:inline">
            {isSharingLocal ? "Compartilhando" : "Compartilhar tela"}
          </span>
        </button>
        <button
          type="button"
          onClick={toggleHand}
          disabled={stage !== "ready" || leaving}
          aria-label={handRaised ? "Abaixar a mão" : "Levantar a mão para pedir para falar"}
          aria-pressed={handRaised}
          title={
            handRaised
              ? "Abaixar a mão"
              : "Levantar a mão para pedir para falar (todos veem, na ordem da fila)"
          }
          className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            handRaised
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <HandIcon className="h-5 w-5" />
          <span className="hidden sm:inline">
            {handRaised ? "Mão levantada" : "Levantar a mão"}
          </span>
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
                : canNativeRecord
                  ? "Gravar a reunião (inteira, com o gravador de tela do aparelho, ou só a sua voz e imagem)"
                  : "Gravar só a minha voz e imagem (a gravação da reunião inteira não funciona no celular)"
          }
          className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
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
          onClick={() => setDrawerOpen((open) => !open)}
          disabled={stage !== "ready" || leaving}
          aria-label={`Participantes e fila para falar (${participantCount} ${participantCount === 1 ? "pessoa" : "pessoas"})`}
          aria-pressed={drawerOpen}
          title="Participantes, fila para falar e controles do moderador"
          className={`relative flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2 sm:h-11 sm:min-w-11 sm:px-3 text-sm font-extrabold transition disabled:opacity-50 ${
            drawerOpen
              ? "border-[#F9834E] bg-[#F9834E] text-[#0A1F2D]"
              : "border-white/25 text-[#F2EFE3] hover:bg-white/10"
          }`}
        >
          <GroupIcon className="h-5 w-5" />
          <span className="hidden sm:inline">Participantes</span>
          <span
            aria-hidden="true"
            className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-extrabold ${
              drawerOpen ? "bg-[#0A1F2D] text-[#F2EFE3]" : "bg-[#F9834E] text-[#0A1F2D]"
            }`}
          >
            {participantCount}
          </span>
        </button>
        <button
          type="button"
          onClick={() => leave()}
          disabled={leaving}
          aria-label="Sair da chamada de vídeo e voltar para a conversa"
          title="Sair da chamada"
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-3 text-sm font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5 disabled:opacity-50 sm:h-11 sm:px-4"
        >
          <CloseIcon className="h-5 w-5" />
          <span className="hidden sm:inline">{leaving ? "Saindo…" : "Sair da chamada"}</span>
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
      {shareError && (
        <p className="shrink-0 border-b border-white/10 bg-[#F9834E]/15 px-3 py-2 text-center text-xs font-extrabold text-[#F2EFE3] sm:px-4">
          {shareError}
        </p>
      )}

      {/* Barra única da chamada, acima do vídeo: selo do bloco (tridente
          oficial), o estado da chamada e os nomes de quem está dentro.
          Antes eram três pílulas soltas por cima do vídeo (selo,
          "Entrando…", "Voltar e ajustar…", "Você está na sala…") — nada
          mais fica solto por cima da imagem. O selo da barra é a
          identidade da chamada e aparece uma única vez; nada fica por cima
          do vídeo — sem tampa nenhuma (ver o comentário do cabeçalho:
          tampa opaca sobre o vídeo ao vivo vira quadrado preto na imagem
          da câmera). */}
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
        {/* Quem está compartilhando a tela, a fila de quem levantou a mão
            (ordem de quem levantou primeiro, igual para todos) e quem está
            sem câmera. A fila só aparece quando alguém levanta a mão; o
            botão "Liberar" é do moderador e abre o microfone de quem está
            na vez. A pílula "sem câmera" existe porque, sem ela, ver só o
            avatar do outro lado parece bug — o estado vem do `getRoomsInfo`
            ao entrar, do evento `participantMuted` depois (o servidor manda
            o id no campo `id`) e de uma foto nova a cada 5 s. */}
        {stage === "ready" &&
          (screenSharers.length > 0 ||
            raisedHands.length > 0 ||
            callParticipants.some(
              (participant) =>
                !participant.isSelf &&
                participant.id &&
                remoteMedia[participant.id]?.videoMuted,
            )) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 bg-[#0F2C3E] px-3 py-2">
            {callParticipants
              .filter(
                (participant) =>
                  !participant.isSelf &&
                  participant.id &&
                  remoteMedia[participant.id]?.videoMuted,
              )
              .map((participant) => (
                <span
                  key={participant.id}
                  className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-extrabold text-[#F2EFE3]"
                >
                  <VideoRecordIcon className="h-4 w-4" />
                  {participant.name} está sem câmera — você vê só o avatar
                  dele
                </span>
              ))}
            {screenSharers.map((sharer) => (
              <span
                key={sharer.isSelf ? "self" : (sharer.id ?? sharer.name)}
                className="flex items-center gap-1.5 rounded-full bg-[#8ACBDF]/15 px-3 py-1 text-xs font-extrabold text-[#8ACBDF]"
              >
                <ScreenShareIcon className="h-4 w-4" />
                {sharer.isSelf
                  ? "Você está compartilhando a tela"
                  : `${sharer.name} está compartilhando a tela`}
              </span>
            ))}
            {raisedHands.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5 rounded-full bg-[#F9834E]/15 px-3 py-1 text-xs font-extrabold text-[#F2EFE3]">
                <HandIcon className="h-4 w-4 text-[#F9834E]" />
                Fila para falar:
                {raisedHands.map((hand, index) => (
                  <span key={hand.id} className="font-extrabold">
                    {index + 1}. {hand.id === localId ? "Você" : hand.name}
                    {index < raisedHands.length - 1 ? " ·" : ""}
                  </span>
                ))}
                {moderationActive &&
                  mySiteRole !== "participant" &&
                  raisedHands[0] &&
                  raisedHands[0].id !== localId && (
                    <button
                      type="button"
                      onClick={() => liberateAudio(raisedHands[0].id)}
                      className="ml-1 rounded-full bg-[#F9834E] px-3 py-1 text-xs font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5"
                    >
                      Liberar microfone
                    </button>
                  )}
              </span>
            )}
          </div>
        )}
        {/* A câmera ou o microfone falhou lá dentro do Jitsi: o aviso fica
            na tela durante a chamada (não some ao entrar) com o botão para
            tentar ligar a câmera de novo. */}
        {stage === "ready" && (cameraFailed || micFailed) && (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-white/10 bg-[#F9834E]/15 px-3 py-2 text-center">
            <p className="text-xs font-extrabold text-[#F2EFE3]">
              {cameraFailed
                ? "A chamada não conseguiu usar a câmera neste aparelho — você continua na chamada sem vídeo."
                : "A chamada não conseguiu usar o microfone neste aparelho — os outros não vão te ouvir."}
            </p>
            {cameraFailed && (
              <button
                type="button"
                onClick={toggleVideo}
                className="rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]"
              >
                Tentar ligar a câmera
              </button>
            )}
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <div ref={containerRef} className="h-full w-full" />
          {/* Sem tampa nenhuma sobre o vídeo, de propósito: a marca do
              servidor ("fairmeeting" + círculo "fair use") some sozinha
              em menos de 1 minuto (ver o comentário do cabeçalho) e
              qualquer retângulo opaco por cima do vídeo ao vivo aparece
              como um quadrado preto sobre a imagem da câmera — foi o bug
              de 2026-12-08 no A56 do Felipe. O vídeo fica limpo, sem
              nada flutuando sobre ele, em qualquer layout (sozinho, 2 ou
              3+ pessoas, celular ou computador). */}
          {/* A sala entra escondida: enquanto o Jitsi conecta, o espaço
              da reunião fica atrás deste loading do bloco — a entrada
              acontece por baixo dos panos. Com câmera, a prévia ao vivo
              assume no lugar do loading quando entra (ver a cobertura
              abaixo); sem câmera, o loading fica até os 45 s, quando o
              logo do servidor já sumiu sozinho e o palco é revelado com
              fade. O botão "Voltar e ajustar câmera e som" fica na barra
              acima, fora daqui, então dá para voltar no meio do loading.
              Nada de texto em inglês nem de tela do Jitsi neste meio-tempo. */}
          {(stage === "joining" ||
            (stage === "ready" && !meetingVisible && !coverActive)) && (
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
          {/* A prévia ao vivo cobre o palco até o logo do servidor sumir
              sozinho (~45 s): é a própria câmera da pessoa, ao vivo, em
              tela cheia — sem retângulo, sem corte e sem configuração.
              A imagem é mostrada inteira (`object-contain`, sem cortar
              nada dela) sobre o fundo do bloco; nada é tapado, porque o
              que se vê é a câmera, não o palco do Jitsi. Se a câmera
              estiver desligada, o painel do bloco aparece no lugar (a
              mesma mensagem da pílula de "câmera desligada"). */}
          {stage === "ready" && !meetingVisible && coverActive && (
            <div
              aria-label="Sua câmera enquanto a chamada prepara a imagem"
              className={`pointer-events-none absolute inset-0 z-20 transition-opacity duration-700 ${
                meetingRevealing ? "opacity-0" : "opacity-100"
              }`}
            >
              {previewVideoOff ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#0A1F2D] px-6 text-center">
                  <VideoRecordIcon className="h-12 w-12 text-white/40" />
                  <p className="text-sm font-extrabold text-[#F2EFE3]">
                    Sua câmera está desligada
                  </p>
                  <p className="text-xs font-semibold text-white/60">
                    Toque em Câmera acima para aparecer enquanto espera.
                  </p>
                </div>
              ) : (
                <video
                  ref={setCoverVideoElement}
                  autoPlay
                  muted
                  playsInline
                  aria-label="Sua câmera"
                  className="h-full w-full -scale-x-100 bg-[#0A1F2D] object-contain"
                />
              )}
            </div>
          )}
          {/* Sozinho na sala com a câmera desligada: lembra como aparecer
              enquanto espera (a própria imagem é o vídeo grande com 1
              pessoa — quando a câmera está ligada, ele se vê o tempo todo).
              Enquanto a prévia cobre o palco, o painel da cobertura já
              diz isso — a pílula só aparece depois de revelado. */}
          {stage === "ready" &&
            !coverActive &&
            participantCount <= 1 &&
            videoMuted &&
            !cameraFailed && (
              <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
                <p className="rounded-full bg-[#0A1F2D]/90 px-4 py-2 text-center text-xs font-extrabold text-[#F2EFE3] shadow-lg">
                  Sua câmera está desligada — toque em Câmera acima para
                  aparecer enquanto espera.
                </p>
              </div>
            )}
          {/* Lista de participantes: papéis (@ Master, + moderador), fila,
              estado de microfone e câmera e os controles do moderador. */}
          {drawerOpen && stage === "ready" && (
            <>
              <button
                type="button"
                aria-label="Fechar lista de participantes"
                onClick={() => setDrawerOpen(false)}
                className="absolute inset-0 z-30 bg-black/50"
              />
              <aside className="absolute bottom-0 right-0 top-0 z-30 flex w-80 max-w-[85%] flex-col bg-[#0A1F2D] shadow-2xl">
                <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3">
                  <GroupIcon className="h-5 w-5 shrink-0 text-[#F9834E]" />
                  <h2 className="flex-1 text-sm font-extrabold">
                    Participantes ({participantCount})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Fechar lista de participantes"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-[#F2EFE3]"
                  >
                    <CloseIcon className="h-4 w-4" />
                  </button>
                </div>
                <p className="shrink-0 border-b border-white/10 px-4 py-2 text-[11px] font-semibold text-white/60">
                  {moderationActive
                    ? "Master @, moderador +, participante só o nome."
                    : "Com 2 pessoas não há moderador — cada um controla só a própria câmera e o próprio áudio."}
                </p>
                <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
                  {callParticipants.map((participant) => {
                    const isSelf = participant.isSelf;
                    const participantId = participant.id ?? "";
                    const role: SiteRole = !moderationActive
                      ? "participant"
                      : (participantId !== "" &&
                          siteRoles.masterId === participantId) ||
                          (!siteRoles.masterId &&
                            participant.name === creatorName)
                        ? "master"
                        : participantId !== "" &&
                            siteRoles.moderators.some(
                              (m) => m.id === participantId,
                            )
                          ? "moderator"
                          : "participant";
                    const prefix =
                      role === "master" ? "@" : role === "moderator" ? "+" : "";
                    const media = isSelf
                      ? { audioMuted, videoMuted }
                      : (remoteMedia[participantId] ?? {
                          audioMuted: false,
                          videoMuted: false,
                        });
                    const hand = participantId
                      ? raisedHands.find((h) => h.id === participantId)
                      : undefined;
                    const handPosition = hand
                      ? raisedHands.indexOf(hand) + 1
                      : 0;
                    const canModerate =
                      moderationActive &&
                      mySiteRole !== "participant" &&
                      !isSelf &&
                      participantId !== "";
                    const isMaster = mySiteRole === "master";
                    return (
                      <li
                        key={participantId || participant.name}
                        className="rounded-2xl border border-white/10 bg-white/5 p-3"
                      >
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-extrabold">
                            {prefix}
                            {isSelf ? "Você" : participant.name}
                          </span>
                          {role !== "participant" && (
                            <span className="shrink-0 rounded-full bg-[#F9834E]/15 px-2 py-0.5 text-[11px] font-extrabold text-[#F9834E]">
                              {role === "master" ? "Master" : "Moderador"}
                            </span>
                          )}
                          {hand && (
                            <span className="flex shrink-0 items-center gap-1 rounded-full bg-[#F9834E] px-2 py-0.5 text-[11px] font-extrabold text-[#0A1F2D]">
                              <HandIcon className="h-3 w-3" />
                              {handPosition}º na fila
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-semibold text-white/60">
                          {media.audioMuted
                            ? "Microfone desligado"
                            : "Microfone ligado"}
                          {" · "}
                          {media.videoMuted
                            ? "câmera desligada"
                            : "câmera ligada"}
                        </p>
                        {canModerate && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {handPosition === 1 && (
                              <button
                                type="button"
                                onClick={() => liberateAudio(participantId)}
                                className="rounded-full bg-[#F9834E] px-3 py-1.5 text-xs font-extrabold text-[#0A1F2D]"
                              >
                                Liberar microfone
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setParticipantMedia(
                                  participantId,
                                  "audio",
                                  media.audioMuted,
                                )
                              }
                              className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                            >
                              {media.audioMuted
                                ? "Ligar microfone"
                                : "Desligar microfone"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setParticipantMedia(
                                  participantId,
                                  "video",
                                  media.videoMuted,
                                )
                              }
                              className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                            >
                              {media.videoMuted
                                ? "Ligar câmera"
                                : "Desligar câmera"}
                            </button>
                            {isMaster && role === "participant" && (
                              <button
                                type="button"
                                onClick={() => promoteModerator(participantId)}
                                className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                              >
                                Promover a moderador
                              </button>
                            )}
                            {isMaster && role === "moderator" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => demoteModerator(participantId)}
                                  className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                                >
                                  Rebaixar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => passMaster(participantId)}
                                  className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#F2EFE3]"
                                >
                                  Passar o Master
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {moderationActive && mySiteRole === "master" && (
                  <div className="shrink-0 border-t border-white/10 p-4">
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmEndCall) {
                          endCallForEveryone();
                          return;
                        }
                        setConfirmEndCall(true);
                        window.setTimeout(
                          () => setConfirmEndCall(false),
                          5000,
                        );
                      }}
                      className="w-full rounded-full bg-[#F9834E] px-4 py-2.5 text-sm font-extrabold text-[#0A1F2D]"
                    >
                      {confirmEndCall
                        ? "Confirmar: encerrar para todos?"
                        : "Encerrar a chamada para todos"}
                    </button>
                  </div>
                )}
              </aside>
            </>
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
              {previewAudioOnly && !previewError && (
                <div className="rounded-2xl border-2 border-[#F9834E] bg-[#F9834E]/15 p-4 text-center">
                  <p className="text-sm font-extrabold text-[#F2EFE3]">
                    Sua câmera não ligou neste aparelho — você vai entrar só
                    com áudio e o outro lado vai ver só o seu avatar.
                  </p>
                  <p className="mt-1 text-xs font-semibold text-white/70">
                    Se a câmera estiver ocupada por outro aplicativo, feche
                    ele e tente de novo. Se não ligar, dá para entrar assim
                    mesmo e ligar a câmera depois, dentro da chamada.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startPreview()}
                    className="mt-3 rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                  >
                    Tentar ligar a câmera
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
                    {previewAudioOnly
                      ? "Entrar só com áudio"
                      : "Entrar na chamada"}
                  </button>
                  <p className="text-center text-xs font-semibold text-white/60">
                    Ao entrar, o microfone passa para a chamada na hora e a
                    sua câmera continua aparecendo na tela — ela passa para
                    a chamada quando a outra pessoa entrar e a imagem
                    aparecer.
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
        {(moderatorToast || infoToast) && stage === "ready" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex flex-col items-center gap-2 px-3">
            {moderatorToast && (
              <p
                role="status"
                className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#F9834E]/40 bg-[#0F2C3E] px-4 py-2 text-sm font-extrabold text-[#F2EFE3] shadow-lg"
              >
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
            )}
            {infoToast && (
              <p
                role="status"
                className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#F9834E]/40 bg-[#0F2C3E] px-4 py-2 text-sm font-extrabold text-[#F2EFE3] shadow-lg"
              >
                {infoToast}
                <button
                  type="button"
                  onClick={() => setInfoToast(null)}
                  aria-label="Fechar aviso"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-[#F2EFE3]"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </p>
            )}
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
              {consentFor === "choose" ? (
                <>
                  <p className="text-base font-extrabold">Como quer gravar?</p>
                  <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                    A gravação direta da reunião inteira não funciona no
                    celular — para gravar todo mundo, use o gravador de tela
                    do aparelho. Ou grave só a sua voz e imagem.
                  </p>
                  <div className="mt-4 flex flex-col items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => setConsentFor("native")}
                      className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                    >
                      Reunião inteira (gravador de tela)
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsentFor("self")}
                      className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                    >
                      Só a minha voz e imagem
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsentFor(null)}
                      className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              ) : consentFor === "native" ? (
                <>
                  <p className="text-base font-extrabold">{nativeGuide.title}</p>
                  <ol className="mt-3 space-y-2 text-left text-sm font-semibold leading-relaxed text-white/75">
                    {nativeGuide.steps.map((step, index) => (
                      <li key={index} className="flex gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F9834E] text-xs font-extrabold text-[#0A1F2D]">
                          {index + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs font-semibold leading-relaxed text-white/60">
                    {nativeGuide.note}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void confirmRecord()}
                      className="rounded-full bg-[#F9834E] px-4 py-2 text-sm font-extrabold text-[#0A1F2D]"
                    >
                      Já comecei a gravar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsentFor("choose")}
                      className="rounded-full border border-white/25 px-4 py-2 text-sm font-extrabold text-[#F2EFE3]"
                    >
                      Voltar
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-base font-extrabold">
                    {consentFor === "jitsi"
                      ? "Gravar a reunião inteira?"
                      : "Gravar só você?"}
                  </p>
                  {consentFor === "jitsi" ? (
                    <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                      O vídeo de todos é gravado no seu computador e salvo na
                      sua pasta Downloads quando a gravação parar. Todos na
                      chamada verão o aviso de gravação. Nada vai para o
                      servidor do bloco.
                    </p>
                  ) : (
                    <p className="mt-2 text-sm font-semibold leading-relaxed text-white/75">
                      A gravação direta da reunião inteira não funciona no
                      celular, então esta gravação tem só você — sua voz e
                      imagem, neste aparelho. Os outros participantes não
                      aparecem no vídeo. Ao sair da chamada, você baixa ou
                      descarta.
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
                </>
              )}
            </div>
          </div>
        )}

        {endCallNotice && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0A1F2D]/90 px-6 text-center">
            <p className="max-w-md rounded-2xl bg-[#0A1F2D] px-4 py-3 text-sm font-bold text-[#F2EFE3] shadow-lg">
              {endCallNotice}
            </p>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
