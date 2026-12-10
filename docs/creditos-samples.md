# Créditos e licenças dos samples reais

Baixo, guitarra e metais do estúdio usam multisamples reais (gravações
nota a nota), com raízes a cada 3 semitons e transposição máxima de
±3 semitons. Arquivos em `public/audio/instrumentos/`, carregados sob
demanda. Manifesto completo em `src/lib/music-multisamples.ts`.

Todas as fontes abaixo são CC0 1.0 (domínio público): uso, modificação
e redistribuição livres, sem atribuição obrigatória. O crédito aqui é
de cortesia e para rastreabilidade.

- Baixo elétrico (normal, ghost note, abafado/staccato):
  "Black and Blue Basses", Karoryfer Samples — CC0 1.0.
  https://github.com/sfzinstruments/karoryfer.black-and-blue-basses
- Guitarra elétrica (normal, hammer-on, staccato):
  "Black and Green Guitars" (Gretsch Anniversary), Karoryfer Samples /
  Brian Wood — CC0 1.0.
  https://github.com/sfzinstruments/karoryfer.black-and-green-guitars
- Sax alto: "Weresax", Karoryfer Samples — CC0 1.0.
  https://github.com/sfzinstruments/karoryfer.weresax
- Trompete e trombone tenor: VSCO 2 Community Edition,
  Versilian Studios — CC0 1.0.
  https://github.com/sgossner/VSCO-2-CE
- Piano: gravação do próprio Felipe (dezembro de 2026), escala
  cromática gravada nota a nota no piano dele; raízes a cada 3 semitons
  (MIDI 36–84). As raízes 36 (C2) e 84 (C6) foram geradas por pitch
  shift (rubberband) a partir das notas gravadas mais próximas (D2,
  −2 semitons, e B5, +1 semitom), dentro do limite de ±3 semitons.

Os arquivos foram recortados (silêncio inicial e cauda), convertidos
para MP3 mono e nivelados; nenhuma nota foi sintetizada nem esticada
além de ±3 semitons a partir da gravação mais próxima.

## Gravações reais do bloco (Felipe)

- Surdo 1 (grave, ~86 Hz) e Surdo 2 (agudo, ~106 Hz): gravações
  reais do próprio Felipe, separadas de um único áudio e embarcadas
  em `public/audio/surdo/` (`surdo-1-grave.mp3` e
  `surdo-2-agudo.mp3`). O Surdo 1 substitui o ataque CC0 do kit
  (gilblack1234) que soava antes; o segundo tipo de som do Surdo 1,
  “Tan-tan · surdo de colo”, continua disponível. A Guira também é
  gravação real do Felipe (`public/audio/guira/`), aprovada de ouvido
  por ele.

- Timbau (open, slap e nota fantasma): 3 sons recortados do vídeo do
  Daniel Penido (@danielpenidooficial), embarcados em
  `public/audio/timbau/` (`timbau-open.mp3`, `timbau-slap.mp3` e
  `timbau-fantasma.mp3`). O slap é o som agudo da borda, o open é o
  grave de pele vibrando e a nota fantasma é o toque fraco que dá o
  swing da levada.

Slap/pop de baixo e harmônicos ainda não têm gravação real licenciada
confirmada neste pacote; por isso não são oferecidos como som real.

## Sons experimentais (placeholders, provisórios)

Estes sons só tocam no modo “Experimentais” do estúdio e aparecem com o
selo “Som experimental — provisório”. São placeholders legítimos para o
Felipe trocar depois pelos sons próprios dele; nenhum deles é síntese
disfarçada de gravação.

- Teclado (piano elétrico Rhodes): “GeneralUser GS v2.0.3”,
  S. Christian Collins, preset “Tine Electric Piano” (bank 0,
  programa 4) — licença própria v2.0 permissiva (uso privado e
  comercial, redistribuição e modificação liberados). Cópia da licença
  em `docs/licencas/GeneralUser-GS-LICENSE.txt`.
  https://schristiancollins.com/generaluser
- Madeiras (flauta, oboé, clarinete, fagote), metais novos (trompa,
  tuba) e cordas (violino, viola, cello): VSCO 2 Community Edition
  1.1.0, Versilian Studios — CC0 1.0.
  https://github.com/sgossner/VSCO-2-CE

Lacunas dos placeholders (o som do bloco não é afetado): trompa sem
raízes 66/69 e tuba só até a nota 63, então algumas notas agudas desses
dois naipes ficam fora do alcance; flauta e oboé começam na nota 60.
Sax tenor não foi renderizado — o VSCO-2-CE não tem saxofone. Órgão
(GeneralUser GS) não virou instrumento separado: o teclado é só o
Rhodes; órgão exigiria voz própria.
