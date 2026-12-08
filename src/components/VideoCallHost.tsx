"use client";

/**
 * Hospedeiro global da chamada de vídeo (no layout, ao lado da janelinha).
 *
 * A janelinha de mensagens vive em qualquer página do site, mas o modal de
 * chamada (`VideoCallModal`) morava só dentro do painel de Conversas — por
 * isso atender por lá era impossível fora de `/conversas`. Este hospedeiro
 * ouve o evento `bsp:answer-video-call` (disparado pela janelinha com a
 * conversa e o nome de quem chamou), entra na chamada pelo mesmo caminho
 * do painel (POST `/api/chat/calls`, ação "start": entra na ativa ou
 * cria uma) e abre o mesmo modal por cima da tela em que a pessoa estava.
 *
 * Ao sair, o modal some e a pessoa volta para a tela em que estava — sem
 * navegar para lugar nenhum. A saída avisa o servidor (ação "leave") e
 * dispara `bsp:chat-changed` para a janelinha e o painel atualizarem.
 * Se houve gravação, o painel pós-reunião abre aqui mesmo (baixar ou
 * descartar, transcrever, avaliar), como acontece na conversa completa.
 *
 * O hospedeiro não sabe nada de mensagens: só da chamada. O envio de
 * convite continua sendo do painel de Conversas — atender aqui nunca
 * cria convite novo nem toca na conversa aberta.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
// Carregamento tardio: o modal de chamada (~28 KB gzip) só é baixado
// quando alguém entra numa chamada — o visitante deslogado nunca baixa
// esse JS. `ssr: false` porque o modal só existe após interação.
const VideoCallModal = dynamic(() => import("@/components/VideoCallModal"), { ssr: false });
const CallRecordingPanel = dynamic(() => import("@/components/CallRecordingPanel"), { ssr: false });
import {
  VIDEO_CALL_HEARTBEAT_MS,
  type ActiveVideoCall,
} from "@/lib/chat-video-calls";
import { type CallEndedInfo } from "@/lib/chat-call-recording";

/** Detalhe do evento `bsp:answer-video-call` (disparado pela janelinha). */
export type AnswerVideoCallDetail = {
  conversationId: number;
  title: string;
};

type HostCall = {
  room: string;
  callId: number;
  conversationId: number;
  title: string;
  displayName: string;
};

type HostEndedCall = {
  callId: number;
  conversationId: number;
  title: string;
  ended: CallEndedInfo;
  participantNames: string[];
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Falha de rede.");
  return data;
}

export default function VideoCallHost() {
  const [call, setCall] = useState<HostCall | null>(null);
  const [endedCall, setEndedCall] = useState<HostEndedCall | null>(null);
  const callRef = useRef<HostCall | null>(null);
  const busyRef = useRef(false);
  const myDisplayNameRef = useRef("Você");

  const answerCall = useCallback(async (detail: AnswerVideoCallDetail) => {
    // Já estou numa chamada (ou entrando numa): o segundo toque não abre
    // outra sala por cima — o modal da primeira já cobre a tela.
    if (busyRef.current || callRef.current) return;
    busyRef.current = true;
    try {
      const data = await fetchJson<{
        call: ActiveVideoCall | null;
        created?: boolean;
        myDisplayName?: string;
      }>("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: detail.conversationId, action: "start" }),
      });
      if (!data.call) throw new Error("Não foi possível entrar na chamada de vídeo.");
      if (data.myDisplayName) myDisplayNameRef.current = data.myDisplayName;
      const next: HostCall = {
        room: data.call.room,
        callId: data.call.id,
        conversationId: detail.conversationId,
        title: detail.title,
        displayName: myDisplayNameRef.current,
      };
      callRef.current = next;
      setCall(next);
    } catch (error) {
      // A janelinha mostra o erro no lugar de onde a pessoa tocou.
      window.dispatchEvent(
        new CustomEvent("bsp:video-call-failed", {
          detail: {
            conversationId: detail.conversationId,
            message:
              error instanceof Error
                ? error.message
                : "Não foi possível entrar na chamada de vídeo.",
          },
        }),
      );
    } finally {
      busyRef.current = false;
    }
  }, []);

  useEffect(() => {
    const onAnswer = (event: Event) => {
      const detail = (event as CustomEvent<AnswerVideoCallDetail>).detail;
      if (detail && Number.isFinite(detail.conversationId)) void answerCall(detail);
    };
    window.addEventListener("bsp:answer-video-call", onAnswer);
    return () => window.removeEventListener("bsp:answer-video-call", onAnswer);
  }, [answerCall]);

  // Enquanto estou na chamada, aviso o servidor a cada 30 s ("estou aqui"):
  // é o que mantém a chamada "em andamento" para os outros participantes.
  useEffect(() => {
    if (!call) return;
    const timer = window.setInterval(() => {
      void fetchJson("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: call.conversationId, action: "heartbeat" }),
      }).catch(() => undefined);
    }, VIDEO_CALL_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [call]);

  /** Sai da chamada e volta para a tela em que estava (sem navegar). */
  const closeCall = useCallback(async (recording?: CallEndedInfo | null) => {
    const current = callRef.current;
    callRef.current = null;
    setCall(null);
    if (!current) return;
    // Houve gravação: abre o painel pós-reunião (baixar/descartar,
    // transcrever, avaliar). O vídeo nunca sai do aparelho.
    if (recording && recording.source) {
      setEndedCall({
        callId: current.callId,
        conversationId: current.conversationId,
        title: current.title,
        ended: recording,
        participantNames:
          recording.participants && recording.participants.length > 0
            ? recording.participants.map((participant) => participant.name)
            : [myDisplayNameRef.current, current.title],
      });
    }
    try {
      await fetchJson("/api/chat/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: current.conversationId, action: "leave" }),
      });
    } catch {
      // Sair não depende do servidor responder: sem o "estou aqui", a
      // chamada acaba sozinha em 2 minutos mesmo assim.
    }
    window.dispatchEvent(new Event("bsp:chat-changed"));
  }, []);

  if (!call && !endedCall) return null;

  return (
    <>
      {call && (
        <VideoCallModal
          room={call.room}
          title={call.title}
          displayName={call.displayName}
          onLeave={(recording) => void closeCall(recording)}
        />
      )}
      {endedCall && !call && (
        <CallRecordingPanel
          callId={endedCall.callId}
          conversationId={endedCall.conversationId}
          title={endedCall.title}
          ended={endedCall.ended}
          participantNames={endedCall.participantNames}
          onClose={() => setEndedCall(null)}
        />
      )}
    </>
  );
}
