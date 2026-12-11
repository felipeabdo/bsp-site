import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { musicCompositions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { INSTRUMENTS, PERCUSSION_VOICES, isTimbauDoubleEvent, isTimbauTripletEvent, hasTimbauStaff, hasWrittenStaff, normalizeSongArrangement, sectionTrackEntries, timbauCellEvent, timbauContinuationEvent, timbauEventLabel, timbauEventSoundIndex, timbauStaffBars, type SoundSlot } from "@/lib/music";
import { TimbauPatternIcon } from "@/components/TimbauPatternPanel";
import TimbauStaffEditor from "@/components/TimbauStaffEditor";
import { isMusicAdmin } from "@/lib/music-admin";
import { PrintButton } from "@/components/SettingsClient";

export const metadata: Metadata = {
  title: "Partes por naipe",
  description: "Partes por naipe da composição, para imprimir ou salvar em PDF.",
  alternates: { canonical: "/estudio" },
};
export const dynamic = "force-dynamic";

const DURATION_LABELS: Record<number, string> = {
  1: "semicolcheia", 2: "colcheia", 3: "colcheia pont.", 4: "semínima",
  6: "semínima pont.", 8: "mínima", 12: "mínima pont.", 16: "semibreve",
};

const TECHNIQUE_LABELS: Record<string, string> = {
  ghost: "fantasma", muted: "abafado", hammer: "hammer-on", pulloff: "pull-off",
  slide: "slide", bend: "bend", vibrato: "vibrato", accent: "acento",
  staccato: "staccato", strum: "rasgueado",
};

function PatternRow({ label, pattern, scrapeSteps, timbauSlot }: { label: string; pattern: number[]; scrapeSteps?: number[]; timbauSlot?: SoundSlot }) {
  // Trecho de 16, 32 ou 64 passos: um compasso de 16 por linha,
  // para imprimir sem espremer as células.
  const bars: number[][] = [];
  for (let start = 0; start < pattern.length; start += 16) {
    bars.push(Array.from({ length: Math.min(16, pattern.length - start) }, (_, offset) => start + offset));
  }
  return (
    <div className="mt-1 space-y-1">
      {bars.map((bar, barIndex) => (
        <div key={barIndex} className="flex items-center gap-2">
          <span className="w-28 shrink-0 truncate text-xs font-bold text-tinta/70">
            {barIndex === 0 ? label : ""}
            {bars.length > 1 && <span className="block text-[10px] font-semibold text-tinta/45">Compasso {barIndex + 1}/{bars.length}</span>}
          </span>
          <div className="grid flex-1 grid-cols-16 gap-0.5">
            {bar.map((index) => {
              const value = pattern[index] ?? 0;
              if (timbauSlot) {
                // Timbau: desenho da figura na cor do som, com o nome da
                // figura no título (simples, duplo, tercina cheia, com
                // pausa ou só uma nota).
                const event = timbauCellEvent(timbauSlot, index);
                const continuationEvent = timbauContinuationEvent(timbauSlot, index);
                const isContinuation = continuationEvent > 0;
                const soundIndex = timbauEventSoundIndex(event);
                const color = isContinuation
                  ? "bg-sol/60 text-creme"
                  : event <= 0 ? "bg-areia/60 text-tinta/35"
                  : soundIndex === 1 ? "bg-sol text-[#431407]"
                  : soundIndex === 2 ? "bg-[#123F57] text-creme"
                  : "bg-lago text-creme";
                return (
                  <span key={index} title={`Compasso ${barIndex + 1}, passo ${index % 16 + 1}: ${isContinuation ? (isTimbauDoubleEvent(continuationEvent) ? "continuação do duplo" : "continuação da tercina") : event > 0 ? timbauEventLabel(event) : "silêncio"}`} className={`flex h-7 items-center justify-center rounded text-xs font-black ${color} ${isTimbauTripletEvent(event) ? "ring-1 ring-sol" : ""}`}>
                    {event > 0 ? <TimbauPatternIcon event={event} className="h-5 w-7" /> : "·"}
                  </span>
                );
              }
              const scrape = scrapeSteps?.[index] ?? 0;
              const text = value === 0 ? "·" : scrape === 3 ? "T" : scrape === 2 ? "A" : value === 2 ? "◆" : "●";
              return (
                <span key={index} title={`Compasso ${barIndex + 1}, passo ${index % 16 + 1}: ${value === 0 ? "silêncio" : scrape === 3 ? "tercina" : scrape === 2 ? "arrasto" : value === 2 ? "acento" : "toque"}`} className={`flex h-6 items-center justify-center rounded text-xs font-black ${value === 0 ? "bg-areia/60 text-tinta/35" : value === 2 ? "bg-sol text-creme" : "bg-lago text-creme"}`}>
                  {text}
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export default async function PartesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId < 1) notFound();
  const [row] = await db.select({
    id: musicCompositions.id,
    title: musicCompositions.title,
    bpm: musicCompositions.bpm,
    arrangement: musicCompositions.arrangement,
    createdBy: musicCompositions.createdBy,
    updatedAt: musicCompositions.updatedAt,
  }).from(musicCompositions).where(eq(musicCompositions.id, numericId));
  if (!row) notFound();
  if (!isMusicAdmin(user) && row.createdBy !== user.memberId) notFound();
  const arrangement = normalizeSongArrangement(row.arrangement);
  const families = INSTRUMENTS.reduce<Record<string, string>>((acc, item) => ({ ...acc, [item.id]: item.family }), {});

  return (
    <section className="section-pad py-8 sm:py-12">
      <div className="container-bsp">
        <div className="no-print mb-6 flex flex-wrap items-center gap-3">
          <PrintButton />
          <a href="/estudio" className="btn btn-creme">Voltar ao estúdio</a>
          <span className="text-xs text-tinta/55">Use “Imprimir / salvar PDF” e escolha “Salvar como PDF” na janela de impressão.</span>
        </div>
        <div className="print-partes rounded-2xl border border-tinta/10 bg-white p-4 sm:p-6">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-sol-700">Bloco Santo Pecado · partes por naipe</p>
          <h1 className="font-display mt-2 text-3xl text-lago sm:text-4xl">{row.title}</h1>
          <p className="mt-1 text-sm text-tinta/65">{row.bpm} BPM · {arrangement.sections.length} {arrangement.sections.length === 1 ? "parte" : "partes"} · atualizado em {new Date(row.updatedAt).toLocaleDateString("pt-BR")}</p>
          {arrangement.sections.map((section) => (
            <div key={section.id} className="mt-6">
              <h2 className="font-display text-2xl text-lago">{section.name} <span className="text-base text-tinta/55">· {section.bars} {section.bars === 1 ? "compasso" : "compassos"}</span></h2>
              {sectionTrackEntries(section).map((entry) => {
                const voice = entry.voice;
                const track = entry.track;
                const comp = track.composition;
                const isPercussion = (PERCUSSION_VOICES as ReadonlySet<string>).has(voice);
                const chordChanges: { step: number; chord: string }[] = [];
                comp.chords.forEach((chord, index) => {
                  if (chord && chord !== comp.chords[index - 1]) chordChanges.push({ step: index + 1, chord });
                });
                return (
                  <section key={`${section.id}-${entry.id}`} className="mt-4 rounded-2xl border border-tinta/10 p-3 sm:p-4">
                    <h3 className="text-base font-black text-lago">{entry.label} <span className="text-xs font-bold text-tinta/55">· {families[voice] ?? ""} · trecho de {track.beatSteps} passos{voice === "timbau" && hasTimbauStaff(comp) ? ` · pauta de ${timbauStaffBars(comp)} ${timbauStaffBars(comp) === 1 ? "compasso" : "compassos"}` : ""}</span></h3>
                    {!isPercussion && (
                      <p className="mt-0.5 text-xs text-tinta/60">
                        Tonalidade {comp.keySignature} · fórmula {comp.timeSignature} · claves {comp.trebleClef === "percussion" ? "percussão" : comp.trebleClef} / {comp.bassClef === "percussion" ? "percussão" : comp.bassClef}
                        {chordChanges.length > 0 && <> · Acordes: {chordChanges.map((item) => `p${item.step} ${item.chord}`).join(" · ")}</>}
                      </p>
                    )}
                    {isPercussion ? (
                      <div className="mt-2">
                        {voice === "timbau" ? (
                          <>
                            {hasTimbauStaff(comp) && <TimbauStaffEditor composition={comp} readOnly />}
                            {(() => { const master = track.soundSlots.find((slot) => slot.id === "sound-1") ?? track.soundSlots[0]; return master ? <PatternRow label={hasTimbauStaff(comp) ? "Grade (muda)" : entry.label} pattern={master.pattern} timbauSlot={master} /> : null; })()}
                          </>
                        ) : hasWrittenStaff(comp) ? (
                          <>
                            <p className="text-xs font-bold text-lago">Pauta escrita (soa no play; a grade fica muda)</p>
                            <p className="mt-1 text-xs text-tinta/70">
                              {comp.notes.map((note, index) => note ? `passo ${index + 1}: ${note} (${DURATION_LABELS[comp.durations[index] ?? 1] ?? `${comp.durations[index] ?? 1} passos`})` : null).filter(Boolean).join(" · ")
                                || comp.bassNotes.map((note, index) => note ? `passo ${index + 1}: ${note}` : null).filter(Boolean).join(" · ")}
                            </p>
                            {track.soundSlots.map((slot) => (
                              <PatternRow key={slot.id} label={`${slot.name} (grade muda)`} pattern={slot.pattern} scrapeSteps={slot.scrapeSteps} />
                            ))}
                          </>
                        ) : track.soundSlots.map((slot) => (
                          <PatternRow key={slot.id} label={slot.name} pattern={slot.pattern} scrapeSteps={slot.scrapeSteps} />
                        ))}
                        <p className="mt-2 text-[11px] text-tinta/55">{voice === "timbau" && hasTimbauStaff(comp) ? "Pauta do Timbau: slap na linha de cima, open no meio e grave embaixo. Com notas na pauta, ela soa e a grade fica muda." : voice === "timbau" ? "Desenho da figura em cada passo: azul = open, laranja = slap, azul-petróleo escuro = grave; tercina com anel laranja ocupa 2 passos e o duplo ocupa um tempo inteiro (4 passos). Cada coluna é um passo (semicolcheia)." : "● toque · ◆ acento · A arrasto (2 passos) · T tercina (3 toques em 2 passos) · · silêncio. Cada coluna é um passo (semicolcheia)."}</p>
                      </div>
                    ) : (
                      <>
                      {track.soundSlots.map((slot) => (
                        <PatternRow key={slot.id} label={slot.name} pattern={slot.pattern} scrapeSteps={slot.scrapeSteps} />
                      ))}
                      {track.beatSteps > 16 && <p className="mt-1 text-[11px] text-tinta/55">A pauta abaixo tem 16 passos e se repete dentro do trecho de {track.beatSteps} passos.</p>}
                      <table className="mt-2 w-full border-collapse text-xs">
                        <thead>
                          <tr className="text-left text-tinta/55">
                            <th className="border-b border-tinta/10 px-1 py-1">Passo</th>
                            <th className="border-b border-tinta/10 px-1 py-1">Nota (cima)</th>
                            <th className="border-b border-tinta/10 px-1 py-1">Nota (baixo)</th>
                            <th className="border-b border-tinta/10 px-1 py-1">Duração</th>
                            <th className="border-b border-tinta/10 px-1 py-1">Técnica</th>
                            <th className="border-b border-tinta/10 px-1 py-1">Acorde</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: 16 }).map((_, index) => {
                            const inBass = Boolean(comp.bassNotes[index]) && !comp.notes[index];
                            const technique = inBass ? comp.bassTechniques[index] : comp.techniques[index];
                            const duration = inBass ? comp.bassDurations[index] : comp.durations[index];
                            return (
                              <tr key={index} className={index % 4 === 0 ? "bg-areia/40" : ""}>
                                <td className="px-1 py-1 font-bold">{index + 1}</td>
                                <td className="px-1 py-1 font-bold">{comp.notes[index] || "—"}</td>
                                <td className="px-1 py-1 font-bold">{comp.bassNotes[index] || "—"}</td>
                                <td className="px-1 py-1">{comp.notes[index] || comp.bassNotes[index] ? DURATION_LABELS[duration ?? 1] ?? `${duration ?? 1} passos` : "pausa"}</td>
                                <td className="px-1 py-1">{technique && technique !== "none" ? TECHNIQUE_LABELS[technique] ?? technique : "—"}</td>
                                <td className="px-1 py-1 font-bold text-sol-700">{comp.chords[index] || ""}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      </>
                    )}
                  </section>
                );
              })}
            </div>
          ))}
          <p className="mt-6 text-[11px] text-tinta/50">Partes geradas no estúdio do Bloco Santo Pecado. A notação em pauta completa (com claves e armaduras desenhadas) ainda não sai neste PDF — as tabelas acima trazem passo, nota, duração, técnica e acorde de cada naipe.</p>
        </div>
      </div>
    </section>
  );
}
