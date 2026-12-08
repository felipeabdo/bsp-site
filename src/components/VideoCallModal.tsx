"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CloseIcon, MicIcon, VideoRecordIcon } from "@/components/BspIcons";
import { videoCallRoomUrl } from "@/lib/chat-video-calls";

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
  /** Chamado ao sair da chamada (botão Sair, fim no Jitsi ou Esc). */
  onLeave: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiApi | null>(null);
  const leftRef = useRef(false);
  const onLeaveRef = useRef(onLeave);
  useEffect(() => {
    onLeaveRef.current = onLeave;
  }, [onLeave]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [participantCount, setParticipantCount] = useState(1);

  // Só usa refs (estáveis): pode ir nas dependências dos efeitos sem
  // recriar a chamada a cada render.
  const leave = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    try {
      apiRef.current?.dispose();
    } catch {
      // Sair não depende do Jitsi responder.
    }
    apiRef.current = null;
    onLeaveRef.current();
  }, []);

  useEffect(() => {
    let cancelled = false;
    leftRef.current = false;
    (async () => {
      try {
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
            startWithVideoMuted: false,
            disableDeepLinking: true,
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
          },
        });
        apiRef.current = api;
        const countParticipants = () => {
          try {
            setParticipantCount(Math.max(api.getParticipantsInfo().length, 1));
          } catch {
            // A contagem é só informativa; a chamada segue sem ela.
          }
        };
        api.addListener("videoConferenceJoined", () => {
          if (cancelled) return;
          setStatus("ready");
          countParticipants();
        });
        api.addListener("participantJoined", countParticipants);
        api.addListener("participantLeft", countParticipants);
        api.addListener("audioMuteStatusChanged", (event: { muted?: boolean }) => {
          setAudioMuted(event.muted === true);
        });
        api.addListener("videoMuteStatusChanged", (event: { muted?: boolean }) => {
          setVideoMuted(event.muted === true);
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
      try {
        apiRef.current?.dispose();
      } catch {
        // Fechar o modal não depende do Jitsi responder.
      }
      apiRef.current = null;
    };
  }, [room, retry, leave, displayName]);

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
                : "Entrando na chamada…"}
          </span>
        </span>
        <button
          type="button"
          onClick={toggleAudio}
          disabled={status !== "ready"}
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
          disabled={status !== "ready"}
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
          onClick={() => leave()}
          aria-label="Sair da chamada de vídeo e voltar para a conversa"
          title="Sair da chamada"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F9834E] px-4 text-sm font-extrabold text-[#0A1F2D] transition hover:-translate-y-0.5"
        >
          <CloseIcon className="h-5 w-5" />
          Sair da chamada
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="h-full w-full" />
        {status === "loading" && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0A1F2D] px-6 text-center text-sm font-bold text-white/70">
            Entrando na chamada de vídeo… permita a câmera e o microfone se o navegador pedir.
          </p>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A1F2D] px-6 text-center">
            <p className="max-w-md text-sm font-bold text-[#F2EFE3]">{error}</p>
            <p className="max-w-md text-xs font-semibold text-white/60">
              A sala continua valendo para os outros participantes. Se o vídeo embutido não
              abrir (por exemplo, bloqueio do navegador), dá para entrar pelo link direto do
              Jitsi.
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
      </div>
    </div>
  );
}
