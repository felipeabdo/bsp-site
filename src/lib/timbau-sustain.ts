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

/** FFT radix-2 iterativa (in-place, re/im). */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inverse ? 1 : -1);
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cwr = 1;
      let cwi = 0;
      for (let k = 0; k < half; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + half] * cwr - im[i + k + half] * cwi;
        const vi = re[i + k + half] * cwi + im[i + k + half] * cwr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr;
        cwr = nwr;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Envelope instantâneo (Hilbert) de um trecho: |sinal analítico|.
 * Para dois modos que batem, o envelope é exatamente
 * |A1 + A2·e^{iΔωt}| — segue o batimento sem a ambiguidade de um
 * seguidor RMS (que não separa portadora de 81 Hz e batimento de
 * 48 Hz). O envelope de pico usado antes erra por viés de crista
 * (pico/RMS varia 1,36–1,89 com a fase do batimento) e só achata
 * parte do nó. Suavização leve (2 ms) tira o ripple de modos altos.
 */
function hilbertEnvelope(samples: Float32Array, sampleRate: number): Float32Array {
  let n = 1;
  while (n < samples.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < samples.length; i++) re[i] = samples[i];
  fftRadix2(re, im, false);
  for (let k = 1; k < n / 2; k++) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = n / 2 + 1; k < n; k++) {
    re[k] = 0;
    im[k] = 0;
  }
  fftRadix2(re, im, true);
  const env = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    env[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
  }
  // Suaviza ~2 ms (mantém 98% do batimento de 48 Hz).
  const win = Math.max(1, Math.round(sampleRate * 0.001));
  const out = new Float32Array(samples.length);
  let acc = 0;
  for (let i = 0; i < samples.length; i++) {
    acc += env[i];
    if (i - win >= 0) acc -= env[i - win];
    out[i] = acc / Math.min(i + 1, win);
  }
  return out;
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
 * - smoothTail: 'both' (só Surdo 1 e 2) — alisa a cauda estendida
 *   até o decaimento ficar uniforme. Sem ele, o overlap-add de grãos
 *   com fase aleatória soma coerente demais num ponto e cancela no
 *   outro: a cauda balança ±40–60% ao redor do decaimento desejado,
 *   com vales nos centros dos grãos (a cada hop, ~18 Hz) — a
 *   interrupção na fluência. Com ele: (a) WSOLA alinha a fase do
 *   grão com o sinal já escrito no overlap inteiro; (b) o envelope
 *   de Hilbert achata o batimento do trecho-fonte; (c) o fator de
 *   overlap-add passa a 0,92 (soma coerente). Sem a opção, o
 *   comportamento antigo (dobra e timbau seguem idênticos).
 */
export function sustainedTimbauBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  onsetSeconds: number,
  intervalSeconds: number,
  playbackRate = 1,
  options?: { endRmsFloor?: number; junctionCrossfadeSeconds?: number; peakDeficitFill?: boolean; smoothTail?: 'wsola' | 'flatten' | 'hilbert' | 'both' },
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
    // Com smoothTail o deslocamento é hop/8: o hop/4 comprime o
    // espaçamento para 41 ms e a soma das janelas passa de 1,0
    // (inchaço de +33% na junção do Surdo 2 quando os grãos somam
    // em fase); com hop/8 o espaçamento é 48 ms, a soma fica em
    // ~1,17, e o pico continua caindo no buraco da junção.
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
        ? grainStart + Math.floor(hop / (options?.smoothTail ? 8 : 4))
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
    // BUG PRÉ-EXISTENTE (achado medindo): (seed >> 8) é deslocamento
    // COM sinal — para seed >= 2^31 a fração sai NEGATIVA e o grão
    // lê antes da cauda (até o ataque, fração -0,99 no grão 16), com
    // RMS 2–4× maior e ganho mínimo: metade dos grãos contribuía
    // material de ataque com envelope errado, e o WSOLA nem rodava
    // para eles (a janela de busca não alcançava a cauda). É a maior
    // parte da interrupção residual. Com smoothTail usa-se >>> (sem
    // sinal); sem a opção, o comportamento antigo (timbau e dobra
    // seguem idênticos ao aprovado).
    const smooth = options?.smoothTail;
    const seed = (grainIndex * 2654435761) >>> 0;
    const fraction = (((smooth ? seed >>> 8 : seed >> 8) % 10000) / 10000);
    let sourceStart = tailStart + Math.floor(fraction * maxOffset);
    const reverse = grainIndex % 2 === 1;

    // smoothTail (só Surdo 1 e 2): o overlap-add de grãos com fase
    // aleatória soma coerente demais num ponto e cancela no outro —
    // a cauda balança ±40–60% ao redor do decaimento desejado, com
    // vales nos centros dos grãos (a cada hop, ~18 Hz). Duas medidas:
    // (a) WSOLA: desloca o grão até a fase da portadora casar com o
    // sinal já escrito na região de sobreposição, para os grãos
    // somarem em fase; (b) flatten: achata o envelope de Hilbert do
    // grão (batimento da própria gravação), para o centro do grão
    // não trazer um nó de batimento. Sem isso, o decaimento desejado
    // é só uma média — o ouvido ouve a interrupção na fluência.
    const wantWsola = smooth === 'wsola' || smooth === 'both';
    const wantFlatten = smooth === 'flatten' || smooth === 'hilbert' || smooth === 'both';
    if (wantWsola) {
      // Janela de correlação = o overlap inteiro (hop, 55 ms): o dip
      // acontece no centro do overlap (~29 ms dentro do grão), e a
      // correlação nos primeiros 20 ms media o alinhamento num ponto
      // onde o dip ainda não estava — a fase relativa dos dois modos
      // deriva na taxa do batimento, então o alinhamento no início
      // não garante o do centro.
      const corrLen = Math.min(hop, frames - placedStart);
      if (corrLen > 480) {
        // Média do trecho nominal (canal 0), para remover o DC na correlação.
        let mean0 = 0;
        for (let i = 0; i < grainFrames; i++) mean0 += original[0][sourceStart + i] ?? 0;
        mean0 /= grainFrames;
        let sumY2 = 0;
        for (let j = 0; j < corrLen; j++) {
          const y = output[0][placedStart + j] + extension[0][placedStart + j];
          sumY2 += y * y;
        }
        if (sumY2 > 1e-9) {
          // ±12 ms: cobre um período da portadora dominante; alargar
          // para ±31 ms (quase-período conjunto) piorou — os grãos
          // mudavam de trecho da cauda e inchavam a junção.
          // Exceção: grão fora da junção cujo melhor score em ±12 ms
          // ficou < 0,5 (um modo cancela no centro do overlap) — aí
          // vale buscar ±31 ms, onde há um ponto de alinhamento
          // conjunto dos dois modos (~62 ms de espaçamento).
          const searchNear = Math.round(sampleRate * 0.012);
          const searchFar = Math.round(sampleRate * 0.031);
          const allowFar = placedStart > originalFrames;
          let bestScore = -2;
          let bestStart = sourceStart;
          const lo = Math.max(tailStart, sourceStart - searchNear);
          const hi = Math.min(tailEnd - grainFrames, sourceStart + searchNear);
          for (let cand = lo; cand <= hi; cand += 2) {
            let sumXY = 0;
            let sumX2 = 0;
            for (let j = 0; j < corrLen; j++) {
              const idx = cand + (reverse ? grainFrames - 1 - j : j);
              const x = (original[0][idx] ?? 0) - mean0;
              const y = output[0][placedStart + j] + extension[0][placedStart + j];
              sumXY += x * y;
              sumX2 += x * x;
            }
            if (sumX2 <= 1e-12) continue;
            const score = sumXY / Math.sqrt(sumX2 * sumY2);
            if (score > bestScore) {
              bestScore = score;
              bestStart = cand;
            }
          }
          if (allowFar && bestScore < 0.5) {
            const lo2 = Math.max(tailStart, sourceStart - searchFar);
            const hi2 = Math.min(tailEnd - grainFrames, sourceStart + searchFar);
            for (let cand = lo2; cand <= hi2; cand += 2) {
              if (cand >= lo && cand <= hi) continue;
              let sumXY = 0;
              let sumX2 = 0;
              for (let j = 0; j < corrLen; j++) {
                const idx = cand + (reverse ? grainFrames - 1 - j : j);
                const x = (original[0][idx] ?? 0) - mean0;
                const y = output[0][placedStart + j] + extension[0][placedStart + j];
                sumXY += x * y;
                sumX2 += x * x;
              }
              if (sumX2 <= 1e-12) continue;
              const score = sumXY / Math.sqrt(sumX2 * sumY2);
              if (score > bestScore) {
                bestScore = score;
                bestStart = cand;
              }
            }
          }
          if (bestScore >= 0.3) sourceStart = bestStart;
        }
      }
    }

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

    // Achata o envelope do grão: o trecho da cauda bate (dois modos
    // próximos), e o centro do grão herda o nó de batimento do trecho
    // sorteado — um vale irregular a cada hop. Dois métodos:
    // 'flatten' (envelope de pico) e 'hilbert' (envelope instantâneo
    // exato). O fator é limitado para não amplificar resíduo de nó
    // nem ruído.
    let grainSlice: Float32Array[] | null = null;
    let flatFactor: Float32Array[] | null = null;
    let rmsForGain = grainRms;
    if (wantFlatten) {
      grainSlice = [];
      flatFactor = [];
      let flatSum = 0;
      const useHilbert = smooth === 'hilbert' || smooth === 'both';
      const envHop = Math.max(1, Math.round(sampleRate * 0.002));
      const envWin = Math.max(envHop, Math.round(sampleRate * 0.006));
      for (let channel = 0; channel < channels; channel++) {
        const data = original[channel];
        const slice = new Float32Array(grainFrames);
        for (let i = 0; i < grainFrames; i++) {
          const idx = sourceStart + (reverse ? grainFrames - 1 - i : i);
          slice[i] = (data[idx] ?? 0) - means[channel];
        }
        let chanSum = 0;
        for (let i = 0; i < grainFrames; i++) chanSum += slice[i] * slice[i];
        const chanRms = Math.sqrt(chanSum / grainFrames);
        const factor = new Float32Array(grainFrames);
        if (useHilbert) {
          const env = hilbertEnvelope(slice, sampleRate);
          for (let i = 0; i < grainFrames; i++) {
            // Teto 8: no nó mais fundo os dois modos quase se cancelam
            // (envelope ~0,13 da média) e só um teto alto achata o nó
            // por completo; o resíduo ali é harmônico da própria
            // gravação, e o nó dura ~3–5 ms.
            const f = chanRms / Math.max(env[i], chanRms * 0.05);
            factor[i] = Math.min(8, Math.max(0.25, f));
          }
        } else {
          // Envelope de pico amostrado a cada 2 ms.
          const nEnv = Math.max(1, Math.ceil(grainFrames / envHop));
          const env = new Float32Array(nEnv);
          for (let k = 0; k < nEnv; k++) {
            const from = k * envHop;
            const to = Math.min(grainFrames, from + envWin);
            let peak = 0;
            for (let i = from; i < to; i++) {
              const a = Math.abs(slice[i]);
              if (a > peak) peak = a;
            }
            env[k] = peak;
          }
          // Suaviza [0,25; 0,5; 0,25] para não criar quinas.
          const envS = new Float32Array(nEnv);
          for (let k = 0; k < nEnv; k++) {
            const a = env[Math.max(0, k - 1)];
            const b = env[k];
            const c = env[Math.min(nEnv - 1, k + 1)];
            envS[k] = 0.25 * a + 0.5 * b + 0.25 * c;
          }
          for (let i = 0; i < grainFrames; i++) {
            const pos = (i / envHop) | 0;
            const k0 = Math.min(nEnv - 1, pos);
            const k1 = Math.min(nEnv - 1, k0 + 1);
            const frac = Math.min(1, i / envHop - k0);
            const e = envS[k0] * (1 - frac) + envS[k1] * frac;
            const f = chanRms / Math.max(e, chanRms * 0.1);
            factor[i] = Math.min(4, Math.max(0.25, f));
          }
        }
        for (let i = 0; i < grainFrames; i++) {
          const v = slice[i] * factor[i];
          flatSum += v * v;
        }
        grainSlice.push(slice);
        flatFactor.push(factor);
      }
      rmsForGain = Math.sqrt(flatSum / (grainFrames * channels));
    }

    // Com os grãos alinhados em fase (WSOLA), a soma no overlap é
    // coerente e o fator de overlap-add é ~1,0 (não 0,82, que supõe
    // grãos não correlacionados e infla a cauda em +22% no overlap).
    // 0,92 compensa a correlação imperfeita do WSOLA (média ~0,7):
    // com 1,0 a cauda ficava ~10% abaixo do desejado.
    // 0,82 ≈ RMS do overlap-add de duas janelas de Hann defasadas de
    // meio grão; o teto evita amplificar ruído de cauda quase muda.
    const overlapFactor = smooth === 'wsola' || smooth === 'both' ? 0.92 : 0.82;
    const gain = Math.min(2.5, fillRms / (rmsForGain * overlapFactor));

    for (let i = 0; i < grainFrames; i++) {
      const destFrame = placedStart + i;
      if (destFrame >= frames) break;
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, grainFrames - 1));
      const envelopeRatio = desiredRmsAt(destFrame) / Math.max(desired, 1e-9);
      const scale = window * gain * envelopeRatio;
      const sourceIndex = sourceStart + (reverse ? grainFrames - 1 - i : i);
      for (let channel = 0; channel < channels; channel++) {
        const value = wantFlatten
          ? (grainSlice as Float32Array[])[channel][i] * (flatFactor as Float32Array[])[channel][i]
          : (original[channel][sourceIndex] ?? 0) - means[channel];
        extension[channel][destFrame] += value * scale;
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
  options?: { junctionFill?: boolean; smoothTail?: 'wsola' | 'flatten' | 'hilbert' | 'both' },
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
    smoothTail: options?.smoothTail,
  });
}
