"use client";

import { useEffect, useState } from "react";
import nextDynamic from "next/dynamic";
import MusicCompositionStudio from "@/components/MusicCompositionStudio";
import { EMPTY_COMPOSITION, INSTRUMENTS, createDefaultSoundSlot } from "@/lib/music";

// Editor do admin só entra no pacote quando o modo é aberto.
const MusicStudioAdmin = nextDynamic(() => import("@/components/MusicStudioAdmin"), {
  loading: () => <p className="text-sm text-tinta/70">Carregando estúdio…</p>,
});

/**
 * Estúdio do integrante: "Meu estúdio" usa os instrumentos com os
 * padrões de fábrica (sem arranjos públicos, que são só do admin) e
 * salva as composições na conta de quem está logado. O admin pode
 * trocar para o editor de arranjos públicos e estudos privados.
 */
export default function MemberStudio({ isAdmin }: { isAdmin: boolean }) {
  const [mode, setMode] = useState<"meu" | "admin">("meu");
  useEffect(() => {
    if (isAdmin && new URLSearchParams(window.location.search).get("modo") === "admin") setMode("admin");
  }, [isAdmin]);
  function switchMode(next: "meu" | "admin") {
    setMode(next);
    window.history.replaceState(null, "", next === "admin" ? "/estudio?modo=admin" : "/estudio");
  }
  const defaultInstruments = INSTRUMENTS.map((item) => ({
    id: item.id,
    name: item.name,
    family: item.family,
    soundSlots: [createDefaultSoundSlot(item)],
    composition: EMPTY_COMPOSITION,
  }));
  return (
    <div>
      {isAdmin && (
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Modo do estúdio">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "meu"}
            onClick={() => switchMode("meu")}
            className={`rounded-full px-4 py-2 text-sm font-bold ${mode === "meu" ? "bg-lago text-creme" : "bg-areia text-tinta"}`}
          >
            Meu estúdio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "admin"}
            onClick={() => switchMode("admin")}
            className={`rounded-full px-4 py-2 text-sm font-bold ${mode === "admin" ? "bg-lago text-creme" : "bg-areia text-tinta"}`}
          >
            Editor do admin
          </button>
        </div>
      )}
      {mode === "admin" && isAdmin ? (
        <MusicStudioAdmin />
      ) : (
        <MusicCompositionStudio instruments={defaultInstruments} showShare={false} />
      )}
    </div>
  );
}
