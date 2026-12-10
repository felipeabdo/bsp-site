# Biblioteca de percussão real — Santo Pecado

A rota `POST /api/music/import-cc0-kit` importa a seleção abaixo para `music_sound_samples` e associa cada gravação a um slot do instrumento correspondente. A importação só pode ser executada por um administrador reconhecido pelo sistema.

## Critério de licença

Foram selecionadas apenas gravações identificadas como **Creative Commons Zero (CC0)** nas páginas de origem. CC0 permite copiar, adaptar e redistribuir o áudio, inclusive em uso comercial, sem exigir atribuição. Os créditos são mantidos mesmo assim para rastreabilidade.

A biblioteca usa os arquivos públicos de áudio do Freesound. A maior parte dos itens é MP3 de pré-escuta; o reco-reco usa o WAV completo de 15 segundos (1,3 MB) disponibilizado publicamente pelo próprio Freesound. A gravação do reco-reco é descrita pelo autor como uma textura suave e pode conter ruído de fundo; os dois gestos do estúdio são recortes/alongamentos da mesma gravação, não duas gravações independentes.

## Fontes incorporadas

| Instrumento do estúdio | Som / articulação | Autor | Fonte | Licença |
|---|---|---|---|---|
| Surdo | Surdo · ataque | gilblack1234 | https://freesound.org/people/gilblack1234/sounds/527796/ | CC0 |
| Surdo | Tan-tan / surdo de colo | justinrobert | https://freesound.org/people/justinrobert/sounds/73754/ | CC0 |
| Dobra | Surdo com afinação +5 semitons | gilblack1234 (edição de afinação) | https://freesound.org/people/gilblack1234/sounds/527796/ | CC0 |
| Martelo | Surdo com afinação -3 semitons e cauda curta | gilblack1234 (edição de afinação) | https://freesound.org/people/gilblack1234/sounds/527796/ | CC0 |
| Repinique | Pele com baqueta | BeppeB | https://freesound.org/people/BeppeB/sounds/329750/ | CC0 |
| Repinique | Pele com mão aberta | BeppeB | https://freesound.org/people/BeppeB/sounds/329751/ | CC0 |
| Repinique | Haste com baqueta | BeppeB | https://freesound.org/people/BeppeB/sounds/329748/ | CC0 |
| Repinique | Rimshot | BeppeB | https://freesound.org/people/BeppeB/sounds/329749/ | CC0 |
| Caixa | Caixa vazada · pele | Sassaby | https://freesound.org/people/Sassaby/sounds/531787/ | CC0 |
| Caixa | Caixa · rimshot | Sassaby | https://freesound.org/people/Sassaby/sounds/531784/ | CC0 |
| Caixa | Caixa · aro / side stick | Sassaby | https://freesound.org/people/Sassaby/sounds/531785/ | CC0 |
| Caixa | Tarol · pele | Sassaby | https://freesound.org/people/Sassaby/sounds/531782/ | CC0 |
| Caixa | Tarol · aro | Sassaby | https://freesound.org/people/Sassaby/sounds/531788/ | CC0 |
| Reco-reco | Textura raspada (base para toque seco e arrasto) | andrescompovigo | https://freesound.org/people/andrescompovigo/sounds/219634/ | CC0 |
| Agogô | Sino grave 1 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524019/ | CC0 |
| Agogô | Sino agudo 1 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524022/ | CC0 |
| Agogô | Sino grave 2 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524024/ | CC0 |
| Agogô | Sino agudo 2 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524021/ | CC0 |
| Agogô | Sino grave 3 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524025/ | CC0 |
| Agogô | Sino agudo 3 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524026/ | CC0 |

## Articulações e duração do reco-reco

- **Seco:** reproduz um recorte curto (aprox. 0,22 s) da gravação real.
- **Arrasto:** usa a textura contínua do mesmo WAV; a duração é ajustável de 1 a 64 semicolcheias (até quatro compassos).
- Durante o arrasto, novos ataques do mesmo slot são ignorados até o gesto terminar. A gravação é repetida suavemente quando a duração selecionada ultrapassa os 15 segundos disponíveis.
- O vídeo de referência enviado mostra uma güira metálica LP Merengue LP305; foi usado como referência gestual para a raspagem contínua, enquanto o timbre incorporado é a gravação identificada como reco-reco na página de origem.

## Por que o timbau baiano não foi substituído

A busca encontrou timbales cubanos (um instrumento diferente), arquivos de bateria eletrônica e material sem licença adequada para redistribuição como som isolado em um sampler. O slot do timbau continua com o sintetizador original até surgir uma gravação real do timbau baiano com licença explícita compatível ou autorização do titular.

## Segurança e comportamento da importação

- A rota usa somente URLs fixas deste catálogo e só aceita downloads HTTPS de `cdn.freesound.org`.
- Cada arquivo precisa ser áudio válido e ter até 5 MB.
- A importação é restrita aos administradores já definidos nas variáveis de ambiente do projeto.
- Slots e uploads manuais já existentes são preservados; quando necessário, a biblioteca usa o próximo slot livre (máximo de 10 por instrumento).
- Os arquivos são gravados na tabela `music_sound_samples`; as configurações e padrões permanecem em `music_instrument_settings`.
- A segunda importação atualiza os itens já importados por esta biblioteca, em vez de criar duplicatas.
