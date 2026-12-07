# Seleção de elemento por clique no criador de figurinhas

## Por que o "Remover fundo" antigo falhava

O botão antigo não entende o que é pessoa, animal ou objeto: ele tira a
média da cor dos 4 cantos da foto e apaga todo pixel de cor parecida com
essa média (dentro da tolerância). Numa foto comum isso quebra de dois
jeitos ao mesmo tempo:

- o fundo tem muitas cores (grama, rua, parede, céu), então grande parte
  dele não é parecida com os cantos e sobra;
- o elemento tem cores parecidas com o fundo (pele, pelo, roupa), então
  pedaços do elemento somem junto.

Ele só funciona bem quando o fundo é de uma cor só e bem diferente do
elemento. Por isso ele continua no criador, renomeado para
"Remover fundo por cor", como alternativa rápida — e a seleção por clique
virou o fluxo principal.

## Como funciona o clique para selecionar e isolar

1. No criador, toque em **"👆 Selecionar elemento"**. Na primeira vez o
   modelo (~30 MB) é carregado do próprio site e fica guardado no
   aparelho; nas próximas vezes abre direto.
2. **Toque num elemento da foto** — pessoa, animal ou objeto. O elemento
   aparece destacado em laranja na prévia, com um marcador verde no ponto
   tocado.
3. **Toque noutro elemento para trocar** a seleção. **Toque dentro da
   seleção para refinar**: com "＋ Incluir" o toque soma um pedaço que
   faltou; com "－ Excluir" o toque tira um pedaço que sobrou (por
   exemplo, o vão do quadro de uma bicicleta).
4. Toque em **"Isolar elemento"**: só o elemento fica na figurinha e o
   resto some. A borda sai suave (valores de confiança 0–255 + "Suavizar
   borda") e pode ser corrigida com o pincel apagar/restaurar.
5. Recorte, zoom, rotação, texto, emoji, desenho e contorno branco
   continuam funcionando depois de isolar. Mudar o recorte limpa a
   seleção (a máscara vale para o recorte atual).

Se a segmentação falhar ou o modelo não carregar, aparece um erro claro
com "Tentar de novo" e o editor continua funcionando: "Remover fundo por
cor" e o pincel manual seguem disponíveis — nada trava.

## Tecnologia

- **MediaPipe InteractiveSegmenter, modelo MagicTouch**
  (`@mediapipe/tasks-vision@1.3.0`, Apache-2.0), rodando 100% no
  aparelho via Wasm. A foto nunca é enviada para serviço externo.
- **Modelo:** `public/models/interactive_segmentation.task`
  (30.525.312 bytes), origem oficial:
  `https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/latest/interactive_segmentation.task`
  (também espelhado em
  `litert-community/MediaPipe-InteractiveSegmenter-MagicTouch` no
  Hugging Face). Licença Apache-2.0.
- **Runtime Wasm:** `public/mediapipe-wasm/` (4 arquivos, ~30 MB, do
  pacote `@mediapipe/tasks-vision`, Apache-2.0) — o site não depende de
  CDN externa para carregar o modelo nem o runtime.
- **Delegado: CPU (XNNPACK).** O delegado GPU foi testado e rejeitado:
  no ambiente de teste a 1ª chamada levou 151 s e as seguintes
  devolveram a máscara repetida/errada. Na CPU o resultado é correto e
  estável.
- Código: `src/lib/interactive-segmentation.ts` (carregamento preguiçoso
  do modelo, `segmentAtPoints`) e `src/components/StickerCreator.tsx`
  (modo de seleção, contorno, isolar).

## Limites (medidos, não prometidos)

Teste real em 2026-12-06, em Chromium headless, com o modelo e a
biblioteca exatos do projeto, em 3 fotos do Wikimedia Commons
(ver `~/workspace/sticker-seg-test/` — fotos, overlays e números):

| Foto | Clique | Resultado |
| --- | --- | --- |
| Mulher de camiseta vermelha, fundo verde bagunçado, segurando garrafa e tigela | na mulher | Contorno justo da silhueta inteira (53% da foto); garrafa e tigela fora da máscara |
| Mesma foto | na garrafa | Só a garrafa (7,8% da foto), contorno justo — trocar de elemento funciona |
| Mesma foto | na tigela | Voltou a máscara da mulher: objeto segurado junto ao corpo pode vir fundido à pessoa |
| Cachorro pequeno na grama | no cachorro | Contorno justo (8,8% da foto), grama fora |
| Bicicleta vermelha no calçamento | no quadro | Preencheu o vão triangular do quadro com fundo e deixou raios de fora (5,3% da foto) — objeto fino/vazado é o ponto fraco; corrige-se com refino negativo no vão + positivo nos raios e com o pincel |

Ou seja: precisão próxima à de um editor profissional em pessoa e
animal, e boa em objeto sólido; em objeto fino/vazado (bicicleta, cadeira,
óculos) exige refino manual. Não é precisão de Photoshop — o modelo
MagicTouch é leve (~30 MB) e roda no celular, enquanto o Photoshop usa
modelos de servidor bem maiores.

Tempo: `setImage` rápido (17–326 ms); cada clique levou ~10 s no CPU
lento da VM de teste. Num celular moderno deve ser bem menos; a tela
mostra "Identificando o elemento…" enquanto processa.

## Como conferir no celular

1. Abra o site, vá numa conversa e abra o criador de figurinhas.
2. Escolha uma foto de pessoa com fundo bagunçado, toque em
   "Selecionar elemento" e toque na pessoa: ela deve ficar laranja e
   o resto não. Toque em "Isolar elemento" e confira a borda.
3. Repita com um animal e com um objeto. Numa bicicleta, toque no vão
   do quadro com "－ Excluir" para tirar o fundo que sobrou dentro.
4. Se algo falhar, o erro aparece na tela e o "Remover fundo por cor"
   continua lá como alternativa.
