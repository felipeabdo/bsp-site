/**
 * Sustentação natural dos sons do Timbau.
 *
 * As gravações do Felipe são curtas (open 0,297 s, slap 0,269 s,
 * grave 0,504 s) e decaem até o silêncio antes do próximo toque
 * quando os toques estão espaçados. Para não ficar buraco seco, cada
 * toque soa até o próximo entrar: se o intervalo até o próximo
 * ataque é maior que a duração natural da gravação, a cauda é
 * estendida com grãos da própria cauda do sample (overlap-add com
 * janela de Hann, offsets variados e grãos alternados frente/trás),
 * sob um envelope de decaimento exponencial dimensionado pelo
 * intervalo — o som desvanhece até quase o silêncio bem quando o
 * próximo toque entra. Sem síntese: nenhum oscilador, só a gravação.
 *
 * Se o próximo toque entra antes de a gravação acabar, o buffer
 * original toca inteiro, sem corte — a sobra cheia continua
 * sobreposta ao toque seguinte, como aprovado. Em pausa longa o
 * decaimento é mais lento, mas continua desvanecendo (nunca um tom
 * plano segurado). O mesmo mecanismo sustenta qualquer nota escrita
 * na pauta (percussão e melódicos com sample): a duração soada é o
 * valor escrito no BPM atual — BPM menor estica, BPM maior encurta
 * — derivada da gravação original, sem buraco seco quando o valor
 * pede mais tempo do que a gravação tem. O teto de 6 s cobre uma
 * semibreve a 40 BPM sem esticar a cauda além do razoável.
 */

const MAX_SUSTAIN_SECONDS = 6;
const sustainCache = new WeakMap<AudioBuffer, Map<string, AudioBuffer>>();

/** Quanto tempo o toque deve soar: até o próximo, com teto. */
export function timbauSustainTargetSeconds(intervalSeconds: number): number {
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) return 0;
  return Math.min(intervalSeconds, MAX_SUSTAIN_SECONDS);
}

/**
 * RMS de uma janela contando como zero o que cai fora da gravação:
 * divide pela janela inteira, sem encolher o denominador. Sem isso,
 * uma janela que passa do fim da gravação mede só o restinho que
 * sobrou e conclui que "já tem som ali" — e o grão que deveria
 * cobrir a junção é pulado (foi o buraco dos surdos).
 */
function windowRmsZeroPadded(channels: Float32Array[], start: number, end: number): number {
  const from = Math.floor(start);
  const to = Math.ceil(end);
  const length = Math.max(1, to - from);
  let sum = 0;
  for (const data of channels) {
    const lo = Math.max(0, from);
    const hi = Math.min(data.length, to);
    for (let i = lo; i < hi; i++) sum += data[i] * data[i];
  }
  return Math.sqrt(sum / (length * channels.length));
}

function windowRms(channels: Float32Array[], start: number, end: number): number {
  const from = Math.max(0, Math.floor(start));
  const to = Math.min(channels[0]?.length ?? 0, Math.ceil(end));
  if (to <= from) return 0;
  let sum = 0;
  for (const data of channels) {
    for (let i = from; i < to; i++) sum += data[i] * data[i];
  }
  return Math.sqrt(sum / ((to - from) * channels.length));
}

/**
 * Buffer do toque sustentado até o próximo ataque. Devolve o buffer
 * original quando ele já soa além do próximo toque (sobra cheia, sem
 * corte) ou quando não há intervalo conhecido; caso contrário,
 * devolve um buffer estendido (cacheado por sample + intervalo)
 * cuja duração audível é o intervalo até o próximo toque.
 *
 * Opções:
 * - endRmsFloor: piso do envelope no fim da extensão (padrão
 *   0,00035). O envelope vai de desiredStartRms até
 *   max(piso, startRms * 0,006).
 * - junctionCrossfadeSeconds: fade da gravação original nos últimos
 *   milissegundos antes do fim dela. A gravação termina no meio da
 *   onda (a dobra em ~0,046, o surdo 1 em ~0,030) e a extensão não
 *   continua esse valor — sem o fade, o buffer dá um degrau audível
 *   bem no fim do som natural. Com o fade, a gravação desce até zero
 *   e a extensão (grãos com Hann, contínua por construção) segue
 *   por cima, sem degrau.
 */
export function sustainedTimbauBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  onsetSeconds: number,
  intervalSeconds: number,
  playbackRate = 1,
  options?: { endRmsFloor?: number; junctionCrossfadeSeconds?: number; peakDeficitFill?: boolean },
): AudioBuffer {
  const target = timbauSustainTargetSeconds(intervalSeconds);
  if (target <= 0) return buffer;
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const onset = Math.min(Math.max(0, onsetSeconds), Math.max(0, buffer.duration - 0.001));
  const naturalAudible = Math.max(0, buffer.duration - onset) / rate;
  // A gravação já soa até (ou além) do próximo toque: buffer inteiro.
  if (target <= naturalAudible + 0.005) return buffer;

  const cacheKey = `${Math.round(onset * 1000)}:${Math.round(target * 200)}:${Math.round(rate * 1000)}`;
  let byKey = sustainCache.get(buffer);
  if (!byKey) {
    byKey = new Map();
    sustainCache.set(buffer, byKey);
  }
  const cached = byKey.get(cacheKey);
  if (cached) return cached;

  const sampleRate = buffer.sampleRate;
  const channels = Math.max(1, buffer.numberOfChannels);
  const onsetFrame = Math.floor(onset * sampleRate);
  const originalFrames = buffer.length;
  const audibleFrames = Math.max(1, originalFrames - onsetFrame);
  const frames = Math.max(originalFrames, Math.ceil((onset + target * rate) * sampleRate));
  const out = ctx.createBuffer(channels, frames, sampleRate);
  const original: Float32Array[] = [];
  const output: Float32Array[] = [];
  for (let channel = 0; channel < channels; channel++) {
    const source = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
    original.push(source);
    const dest = out.getChannelData(channel);
    dest.set(source.subarray(0, Math.min(originalFrames, frames)));
    output.push(dest);
  }

  // Crossfade da junção (só quando pedido): desce a gravação até
  // zero nos últimos milissegundos dela, antes de a extensão assumir
  // sozinha. Sem ele, o fim da gravação no meio da onda vira um
  // degrau no buffer — o "som de corte" no fim do som natural.
  const junctionFrames = options?.junctionCrossfadeSeconds
    ? Math.min(
        Math.round(sampleRate * options.junctionCrossfadeSeconds),
        Math.max(1, Math.floor(originalFrames * 0.25)),
      )
    : 0;
  if (junctionFrames > 0) {
    for (let channel = 0; channel < channels; channel++) {
      const dest = output[channel];
      for (let i = 0; i < junctionFrames; i++) {
        const frame = originalFrames - junctionFrames + i;
        if (frame < 0 || frame >= dest.length) continue;
        dest[frame] *= 0.5 + 0.5 * Math.cos((Math.PI * i) / junctionFrames);
      }
    }
  }

  // A extensão começa ainda com a cauda natural soando (55% da
  // gravação) e só preenche o que falta para o envelope desejado:
  // onde a gravação já está acima do envelope, nenhum grão entra.
  const extensionStart = onsetFrame + Math.floor(audibleFrames * 0.55);
  const tailStart = onsetFrame + Math.floor(audibleFrames * 0.32);
  const tailEnd = Math.max(tailStart + 1, originalFrames - Math.floor(sampleRate * 0.012));
  const desiredStartRms = Math.max(
    0.008,
    windowRms(original, extensionStart - sampleRate * 0.025, extensionStart + sampleRate * 0.025),
  );
  const desiredEndRms = Math.max(options?.endRmsFloor ?? 0.00035, desiredStartRms * 0.006);
  const logRatio = Math.log(desiredEndRms / desiredStartRms);
  const desiredRmsAt = (frame: number) => {
    const progress = Math.min(1, Math.max(0, (frame - extensionStart) / Math.max(1, frames - extensionStart)));
    return desiredStartRms * Math.exp(logRatio * progress);
  };

  const extension: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(frames));
  const grainFrames = Math.min(
    Math.round(sampleRate * 0.11),
    Math.max(Math.round(sampleRate * 0.045), tailEnd - tailStart),
  );
  const hop = Math.max(1, Math.floor(grainFrames / 2));
  const maxOffset = Math.max(0, tailEnd - tailStart - grainFrames);
  let grainIndex = 0;
  for (let grainStart = extensionStart; grainStart < frames; grainStart += hop, grainIndex++) {
    // Com peakDeficitFill (só Surdo 1 e 2): só os grãos cuja
    // janela de pico cruza o fim da gravação — ou cuja janela de
    // medida passa dele — usam a medida estreita no pico. Nos demais
    // grãos vale a medida original (o comportamento já aprovado):
    // medir o déficit no pico em todo grão colocava grãos a mais no
    // meio da cauda e inchava o som até +4 dB antes da junção. O
    // grão da junção é medido numa janela estreita (±5 ms) ao redor
    // do pico, sobre a saída já com o crossfade: o batimento da
    // cauda põe um pico dentro de uma janela larga e esconde que,
    // no instante do pico, já não há som nenhum — era o buraco.
    // Sem a opção, o comportamento antigo (dobra e timbau).
    //
    // O grão que cruza o fim da gravação tem o pico deslocado
    // hop/4 para depois da junção: o pico cai onde o som falta
    // (e não onde o natural ainda soa alto), e a rampa da janela
    // deixa de vazar energia para antes da junção — sem o deslocamento,
    // o grão inchava o som até +4 dB nos 25 ms antes do fim da
    // gravação. Só ele é deslocado; os demais grãos ficam na grade.
    const peakFrame0 = grainStart + hop;
    const peakWindowOverlapsJunction =
      peakFrame0 - hop / 2 < originalFrames &&
      peakFrame0 + hop / 2 > originalFrames - junctionFrames;
    const measureWindowPastEnd = grainStart + hop / 2 > originalFrames;
    const junctionAffected =
      options?.peakDeficitFill === true &&
      (peakWindowOverlapsJunction || measureWindowPastEnd);
    const placedStart =
      options?.peakDeficitFill === true && peakWindowOverlapsJunction
        ? grainStart + Math.floor(hop / 4)
        : grainStart;
    const peakFrame = placedStart + hop;
    const narrowFrames = Math.round(sampleRate * 0.005);
    const desired = junctionAffected
      ? desiredRmsAt(peakFrame)
      : desiredRmsAt(grainStart + hop / 2);
    const natural = junctionAffected
      ? windowRmsZeroPadded(output, peakFrame - narrowFrames, peakFrame + narrowFrames)
      : grainStart < originalFrames
        ? windowRms(original, grainStart - hop / 2, grainStart + hop / 2)
        : 0;
    const fillRms = Math.sqrt(Math.max(0, desired * desired - natural * natural));
    if (fillRms < desired * 0.08) continue;

    // Offset pseudo-aleatório determinístico dentro da cauda, para a
    // repetição não virar um loop periódico (zumbido).
    const seed = (grainIndex * 2654435761) >>> 0;
    const fraction = ((seed >> 8) % 10000) / 10000;
    const sourceStart = tailStart + Math.floor(fraction * maxOffset);
    const reverse = grainIndex % 2 === 1;

    const means = original.map((data) => {
      let sum = 0;
      for (let i = 0; i < grainFrames; i++) sum += data[sourceStart + i] ?? 0;
      return sum / grainFrames;
    });
    let grainSum = 0;
    for (let channel = 0; channel < channels; channel++) {
      const data = original[channel];
      for (let i = 0; i < grainFrames; i++) {
        const value = (data[sourceStart + i] ?? 0) - means[channel];
        grainSum += value * value;
      }
    }
    const grainRms = Math.sqrt(grainSum / (grainFrames * channels));
    if (grainRms < 0.0005) continue;
    // 0,82 ≈ RMS do overlap-add de duas janelas de Hann defasadas de
    // meio grão; o teto evita amplificar ruído de cauda quase muda.
    const gain = Math.min(2.5, fillRms / (grainRms * 0.82));

    for (let i = 0; i < grainFrames; i++) {
      const destFrame = placedStart + i;
      if (destFrame >= frames) break;
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, grainFrames - 1));
      const envelopeRatio = desiredRmsAt(destFrame) / Math.max(desired, 1e-9);
      const scale = window * gain * envelopeRatio;
      const sourceIndex = sourceStart + (reverse ? grainFrames - 1 - i : i);
      for (let channel = 0; channel < channels; channel++) {
        extension[channel][destFrame] += ((original[channel][sourceIndex] ?? 0) - means[channel]) * scale;
      }
    }
  }

  // Passa-baixas suave só na extensão: tira o chiado dos grãos sem
  // mexer no ataque nem na cauda natural.
  const alpha = 1 - Math.exp((-2 * Math.PI * 6000) / sampleRate);
  for (let channel = 0; channel < channels; channel++) {
    const data = extension[channel];
    let state = 0;
    for (let i = extensionStart; i < frames; i++) {
      state += alpha * (data[i] - state);
      data[i] = state;
    }
  }

  // Não deixa a soma estourar onde a extensão encontra a cauda.
  let regionPeak = 0;
  let extensionPeak = 0;
  for (let channel = 0; channel < channels; channel++) {
    for (let i = extensionStart; i < frames; i++) {
      regionPeak = Math.max(regionPeak, Math.abs(output[channel][i]));
      extensionPeak = Math.max(extensionPeak, Math.abs(extension[channel][i]));
    }
  }
  const extensionScale = regionPeak + extensionPeak > 0.92 && extensionPeak > 0
    ? Math.max(0, (0.92 - regionPeak) / extensionPeak)
    : 1;
  for (let channel = 0; channel < channels; channel++) {
    for (let i = extensionStart; i < frames; i++) {
      output[channel][i] += extension[channel][i] * extensionScale;
    }
  }

  // Fade final curtinho: o próximo toque entra sobre quase silêncio,
  // sem clique nem corte brusco.
  const fadeFrames = Math.min(Math.round(sampleRate * 0.035), Math.max(1, frames - extensionStart));
  for (let channel = 0; channel < channels; channel++) {
    for (let i = 0; i < fadeFrames; i++) {
      const frame = frames - fadeFrames + i;
      output[channel][frame] *= 0.5 + 0.5 * Math.cos((Math.PI * i) / fadeFrames);
    }
  }

  if (byKey.size >= 16) {
    const oldest = byKey.keys().next().value;
    if (oldest !== undefined) byKey.delete(oldest);
  }
  byKey.set(cacheKey, out);
  return out;
}

const UNTIL_SILENT_FLOOR_RMS = 0.0002;
const UNTIL_SILENT_MIN_SECONDS = 0.4;
const UNTIL_SILENT_MAX_SECONDS = 2.2;

/**
 * Inclinação do decaimento natural da gravação (Np/s, negativa):
 * regressão linear de ln(RMS) em janelas de 10 ms na cauda (55% a
 * 92% da região audível). Se a cauda não decai de forma limpa
 * (poucos pontos, inclinação fora da faixa), devolve o padrão
 * -6 Np/s — o valor medido nos surdos (-5,8) e na dobra (-6,5).
 */
function measureNaturalDecaySlope(
  channels: Float32Array[],
  onsetFrame: number,
  audibleFrames: number,
  sampleRate: number,
): number {
  const start = onsetFrame + Math.floor(audibleFrames * 0.55);
  const end = onsetFrame + Math.floor(audibleFrames * 0.92);
  const win = Math.max(1, Math.floor(sampleRate * 0.01));
  const points: { t: number; y: number }[] = [];
  for (let frame = start; frame + win <= end; frame += win) {
    const rms = windowRms(channels, frame, frame + win);
    if (rms > 0.001) points.push({ t: frame / sampleRate, y: Math.log(rms) });
  }
  if (points.length < 4) return -6;
  let n = points.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sx += p.t;
    sy += p.y;
    sxx += p.t * p.t;
    sxy += p.t * p.y;
  }
  const denom = n * sxx - sx * sx;
  if (denom <= 0) return -6;
  const slope = (n * sxy - sx * sy) / denom;
  if (!Number.isFinite(slope) || slope > -0.5 || slope < -30) return -6;
  return slope;
}

/**
 * Buffer do toque sustentado até o som acabar de soar — Surdo 1,
 * Surdo 2 e Dobra. A duração deixa de ser um número fixo de tempos:
 * a extensão com grãos segue a inclinação do decaimento natural da
 * própria gravação até o nível chegar perto de zero (RMS 0,0002),
 * sem fade final curto que corte o som. O toque só é interrompido
 * pelo próximo toque do mesmo instrumento (corte monofônico, ver
 * music-preview.ts). Sem síntese: só a gravação, estendida.
 *
 * O fim da gravação original ganha um crossfade de 8 ms (ver
 * junctionCrossfadeSeconds acima): sem ele, o buffer dá um degrau
 * audível bem no fim do som natural — o "som de corte" que se ouvia
 * na dobra (degrau de 0,046 no buffer) e no surdo 1 (0,030).
 */
export function sustainedUntilSilentBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  onsetSeconds: number,
  playbackRate = 1,
  options?: { junctionFill?: boolean },
): AudioBuffer {
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const onset = Math.min(Math.max(0, onsetSeconds), Math.max(0, buffer.duration - 0.001));
  const sampleRate = buffer.sampleRate;
  const onsetFrame = Math.floor(onset * sampleRate);
  const audibleFrames = Math.max(1, buffer.length - onsetFrame);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    channels.push(buffer.getChannelData(channel));
  }
  const extensionStartFrame = onsetFrame + Math.floor(audibleFrames * 0.55);
  const startRms = Math.max(
    0.008,
    windowRms(channels, extensionStartFrame - sampleRate * 0.025, extensionStartFrame + sampleRate * 0.025),
  );
  const slope = measureNaturalDecaySlope(channels, onsetFrame, audibleFrames, sampleRate);
  // Tempo (em segundos de buffer) da extensão até o silêncio,
  // seguindo a inclinação natural a partir do nível da extensão.
  let silenceSeconds = Math.log(UNTIL_SILENT_FLOOR_RMS / startRms) / slope;
  if (!Number.isFinite(silenceSeconds)) silenceSeconds = 1;
  silenceSeconds = Math.min(UNTIL_SILENT_MAX_SECONDS, Math.max(UNTIL_SILENT_MIN_SECONDS, silenceSeconds));
  const totalBufferSeconds = (extensionStartFrame - onsetFrame) / sampleRate + silenceSeconds;
  const targetAudibleSeconds = totalBufferSeconds / rate;
  return sustainedTimbauBuffer(ctx, buffer, onsetSeconds, targetAudibleSeconds, rate, {
    endRmsFloor: UNTIL_SILENT_FLOOR_RMS,
    junctionCrossfadeSeconds: 0.008,
    peakDeficitFill: options?.junctionFill ?? false,
  });
}
