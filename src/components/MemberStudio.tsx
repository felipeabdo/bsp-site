"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import nextDynamic from "next/dynamic";
import MusicCompositionStudio from "@/components/MusicCompositionStudio";
import StudyViewer, { type StudyLink, type TransposedStudy } from "@/components/StudyViewer";
import type { StudioDestination } from "@/components/StudioChrome";
import { EMPTY_COMPOSITION, INSTRUMENTS, createDefaultSoundSlot } from "@/lib/music";

// O espaço do admin (mesmo compositor, com destinos públicos/privados)
// só entra no pacote para quem pode usá-lo.
const MusicStudioAdmin = nextDynamic(() => import("@/components/MusicStudioAdmin"), {
  loading: () => <p className="text-sm text-tinta/70">Carregando estúdio…</p>,
});

function destinationFromUrl(): StudioDestination | null {
  const params = new URLSearchParams(window.location.search);
  const destino = params.get("destino");
  if (destino === "publico") return "public";
  if (destino === "privado") return "private";
  if (destino === "composicao") return "composition";
  if (params.get("modo") === "admin") return "public";
  return null;
}

function urlForDestination(destination: StudioDestination) {
  if (destination === "public") return "/estudio?destino=publico";
  if (destination === "private") return "/estudio?destino=privado";
  return "/estudio";
}

/**
 * Deep link de um estudo recebido:
 * - ?estudo=<id do music_assignments> (painel do admin / "Meus estudos")
 * - ?compartilhamento=<id do chat_arrangement_shares> (estudo na conversa)
 * - ?notificacao=<id da notificação kind=estudo> (sino / /notificacoes)
 * Em todos os casos o estudo abre em visualização somente leitura.
 */
function studyFromParams(params: URLSearchParams): StudyLink | null {
  const estudo = params.get("estudo");
  if (estudo && /^\d+$/.test(estudo)) return { kind: "assignment", id: Number(estudo) };
  const share = params.get("compartilhamento");
  if (share && /^\d+$/.test(share)) return { kind: "share", shareId: Number(share) };
  const notification = params.get("notificacao");
  if (notification && /^\d+$/.test(notification)) return { kind: "notification", notificationId: Number(notification) };
  return null;
}

/**
 * Um espaço só de compositor, que abre na pauta. O destino é escolhido
 * num dropdown dentro do menu azul: integrante comum só compõe música
 * inteira; admin também publica o exemplo público e envia estudo
 * privado, sem sair do mesmo compositor.
 */
export default function MemberStudio({ isAdmin }: { isAdmin: boolean }) {
  const [destination, setDestination] = useState<StudioDestination>("composition");
  const [destinationFromUrlFlag, setDestinationFromUrlFlag] = useState(false);
  const [studyLink, setStudyLink] = useState<StudyLink | null>(null);
  // Cópia de um estudo recebido ("Usar este trecho"): o editor abre
  // já com ela, no destino pedido — estudo próprio ou composição
  // completa. O estudo recebido original segue intocado.
  const [transposed, setTransposed] = useState<TransposedStudy | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    const fromUrl = destinationFromUrl();
    if (fromUrl) {
      setDestination(fromUrl);
      setDestinationFromUrlFlag(true);
    }
  }, [isAdmin]);
  const searchParams = useSearchParams();
  // O estudo muda junto com a URL: ao clicar noutra notificação com
  // um estudo já aberto, a navegação client-side só troca o parâmetro
  // (sem remontar a página) e o estudo novo tem que carregar.
  useEffect(() => {
    setStudyLink(studyFromParams(searchParams));
  }, [searchParams]);

  function exitStudy() {
    setStudyLink(null);
    window.history.replaceState(null, "", "/estudio");
  }

  function handleTransposed(next: TransposedStudy) {
    setTransposed(next);
    setStudyLink(null);
    // A cópia sempre abre no compositor de composição completa (a
    // área de estudos é um modo dele); o destino anterior não vale.
    setDestination("composition");
    setDestinationFromUrlFlag(false);
    window.history.replaceState(null, "", "/estudio");
  }

  function changeDestination(next: StudioDestination) {
    if (!isAdmin && next !== "composition") return;
    setDestination(next);
    setDestinationFromUrlFlag(true);
    window.history.replaceState(null, "", urlForDestination(next));
  }

  const defaultInstruments = INSTRUMENTS.map((item) => ({
    id: item.id,
    name: item.name,
    family: item.family,
    soundSlots: [createDefaultSoundSlot(item)],
    composition: EMPTY_COMPOSITION,
  }));

  if (studyLink) {
    // Estudo recebido: visualização somente leitura, sem entrar no
    // editor editável (nem no espaço do admin).
    return <StudyViewer link={studyLink} onExit={exitStudy} onTransposed={handleTransposed} />;
  }

  if (isAdmin) {
    return <MusicStudioAdmin
      destination={destination}
      onDestinationChange={changeDestination}
      destinationFromUrl={destinationFromUrlFlag}
      transposed={transposed}
    />;
  }
  return <MusicCompositionStudio
    instruments={defaultInstruments}
    showShare={false}
    destination="composition"
    canUseAdminDestinations={false}
    initialDocument={transposed?.document}
    initialStudyMode={transposed?.study}
    initialSongId={transposed?.songId ?? undefined}
  />;
}
