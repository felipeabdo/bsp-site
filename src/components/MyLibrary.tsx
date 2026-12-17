"use client";

import { BookIcon, CloseIcon, FolderIcon, PlusIcon } from "@/components/BspIcons";
import { ScoreLibraryList, type ScoreLibrarySong } from "@/components/StudioScoreFlow";

/**
 * Biblioteca própria do estúdio ("Minha biblioteca", trilho direito):
 * só o que a pessoa criou — as partituras salvas na conta dela
 * (estudos próprios e composições próprias) e os trechos e padrões
 * salvos neste aparelho. Nada do que os administradores mandaram
 * aparece aqui: isso fica em "Recebidos", e abrir um estudo recebido
 * continua sendo só para ver. Abrir uma partitura daqui volta ao
 * editor editável — são criações dela. Enviar usa o mesmo fluxo de
 * sempre, com a mesma guarda do servidor (quem não é admin só manda
 * para os administradores).
 */
export default function MyLibrary({
  songs,
  loading,
  selectedSongId,
  draftTitle,
  duplicatingId,
  libraryCount,
  onClose,
  onNew,
  onOpen,
  onDuplicate,
  onDelete,
  onShare,
  onRefresh,
  onDraftOpen,
  onOpenDeviceLibrary,
}: {
  songs: ScoreLibrarySong[];
  loading: boolean;
  selectedSongId: number | null;
  /** Título do rascunho local ainda não salvo; null quando não há. */
  draftTitle: string | null;
  duplicatingId: number | null;
  /** Quantos trechos/padrões há salvos neste aparelho. */
  libraryCount: number;
  onClose: () => void;
  onNew: () => void;
  onOpen: (songId: number) => void;
  onDuplicate: (songId: number) => void;
  onDelete: (songId: number) => void;
  onShare: (songId: number) => void;
  onRefresh: () => void;
  onDraftOpen: () => void;
  onOpenDeviceLibrary: () => void;
}) {
  return (
    <div className="studio-mixer-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Minha biblioteca"
        data-my-library="true"
        className="studio-mixer-modal score-flow-modal-wide"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-display text-2xl text-lago">
              <BookIcon className="mr-2 inline h-5 w-5 align-[-2px]" />
              Minha biblioteca
            </h4>
            <p className="text-xs leading-relaxed text-tinta/60">
              Só o que você criou, para praticar e curtir: suas partituras salvas na sua conta e seus trechos e
              padrões neste aparelho. O que os administradores mandaram para você não aparece aqui — fica em
              Recebidos.
            </p>
          </div>
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={onNew} className="btn btn-sol !px-3 !py-1.5 text-sm">
              <PlusIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Nova partitura
            </button>
            <button type="button" onClick={onClose} aria-label="Fechar minha biblioteca" className="btn btn-creme !px-3 !py-1.5 text-sm">
              <CloseIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" /> Fechar
            </button>
          </span>
        </div>

        <section aria-label="Minhas partituras" className="mt-5">
          <h5 className="font-display text-xl text-lago">Minhas partituras</h5>
          <p className="text-xs leading-relaxed text-tinta/60">
            Estudos próprios e composições próprias salvos na sua conta. Abrir uma volta ao editor editável — são
            suas, dá para continuar compondo.
          </p>
          <ScoreLibraryList
            songs={songs}
            loading={loading}
            selectedSongId={selectedSongId}
            draftTitle={draftTitle}
            duplicatingId={duplicatingId}
            onOpen={onOpen}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onShare={onShare}
            onRefresh={onRefresh}
            onDraftOpen={onDraftOpen}
          />
        </section>

        <section aria-label="Trechos e padrões neste aparelho" className="mt-6 rounded-3xl bg-areia/70 p-4">
          <h5 className="font-display text-xl text-lago">Trechos e padrões neste aparelho</h5>
          <p className="mt-1 text-xs leading-relaxed text-tinta/60">
            {libraryCount === 0
              ? "Nada salvo neste aparelho ainda. Selecione um trecho na pauta e aperte “Salvar trecho”, ou salve o padrão atual no editor de batidas."
              : `${libraryCount} ${libraryCount === 1 ? "item salvo" : "itens salvos"} neste aparelho, sem ocupar o servidor. Ouça em loop, insira na partitura ou mande como exemplo.`}
          </p>
          <button
            type="button"
            onClick={onOpenDeviceLibrary}
            className="btn btn-lago mt-3 !px-3 !py-2 text-sm"
            data-my-library-open-device="true"
          >
            <FolderIcon className="mr-1 inline h-4 w-4 align-[-2px]" />
            Abrir biblioteca de trechos e padrões{libraryCount ? ` (${libraryCount})` : ""}
          </button>
        </section>

        <p className="mt-4 text-[11px] leading-relaxed text-tinta/55">
          Estudos recebidos ficam em Recebidos — abrir um deles é só para ver, e “Usar este trecho” copia para cá
          sem tocar no original.
        </p>
      </div>
    </div>
  );
}
