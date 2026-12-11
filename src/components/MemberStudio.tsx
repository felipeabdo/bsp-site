"use client";

import { useEffect, useState } from "react";
import nextDynamic from "next/dynamic";
import MusicCompositionStudio from "@/components/MusicCompositionStudio";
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
 * Um espaço só de compositor, que abre na pauta. O destino é escolhido
 * num dropdown dentro do menu azul: integrante comum só compõe música
 * inteira; admin também publica o exemplo público e envia estudo
 * privado, sem sair do mesmo compositor.
 */
export default function MemberStudio({ isAdmin }: { isAdmin: boolean }) {
  const [destination, setDestination] = useState<StudioDestination>("composition");
  const [destinationFromUrlFlag, setDestinationFromUrlFlag] = useState(false);
  useEffect(() => {
    if (!isAdmin) return;
    const fromUrl = destinationFromUrl();
    if (fromUrl) {
      setDestination(fromUrl);
      setDestinationFromUrlFlag(true);
    }
  }, [isAdmin]);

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

  if (isAdmin) {
    return <MusicStudioAdmin
      destination={destination}
      onDestinationChange={changeDestination}
      destinationFromUrl={destinationFromUrlFlag}
    />;
  }
  return <MusicCompositionStudio
    instruments={defaultInstruments}
    showShare={false}
    destination="composition"
    canUseAdminDestinations={false}
  />;
}
