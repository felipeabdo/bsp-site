# Biblioteca de percussão real — Santo Pecado

A rota `POST /api/music/import-cc0-kit` importa a seleção abaixo para `music_sound_samples` e associa cada gravação a um slot do instrumento correspondente. A importação só pode ser executada por um administrador reconhecido pelo sistema.

## Critério de licença

Foram selecionadas apenas gravações identificadas como **Creative Commons Zero (CC0)** nas páginas de origem. CC0 permite copiar, adaptar e redistribuir o áudio, inclusive em uso comercial, sem exigir atribuição. Os créditos são mantidos mesmo assim para rastreabilidade.

A importação usa os arquivos MP3 de pré-escuta públicos do Freesound, que são menores que os arquivos WAV originais. São gravações de instrumentos reais, mas a pré-escuta é comprimida. Para uma versão de maior fidelidade, substitua os arquivos por downloads WAV originais somente quando a licença individual permitir esse tipo de redistribuição.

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
| Guira / Ganzá | Ganzá de arroz | Ilson_Junior | https://freesound.org/people/Ilson_Junior/sounds/609774/ | CC0 |
| Guira / Ganzá | Chocalho de platinela · volta | CamTarn | https://freesound.org/people/CamTarn/sounds/556067/ | CC0 |
| Guira / Ganzá | Chocalho de platinela · ida | CamTarn | https://freesound.org/people/CamTarn/sounds/556075/ | CC0 |
| Agogô | Sino grave 1 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524019/ | CC0 |
| Agogô | Sino agudo 1 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524022/ | CC0 |
| Agogô | Sino grave 2 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524024/ | CC0 |
| Agogô | Sino agudo 2 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524021/ | CC0 |
| Agogô | Sino grave 3 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524025/ | CC0 |
| Agogô | Sino agudo 3 | BlueCircleSounds | https://freesound.org/people/BlueCircleSounds/sounds/524026/ | CC0 |

## Por que o timbal baiano não foi substituído

A busca encontrou timbales cubanos (um instrumento diferente), arquivos de bateria eletrônica e material sem licença adequada para redistribuição como som isolado em um sampler. O slot do timbal continua com o sintetizador original até surgir uma gravação real do timbal baiano com licença explícita compatível ou autorização do titular.

## Segurança e comportamento da importação

- A rota usa somente URLs fixas deste catálogo e só aceita downloads HTTPS de `cdn.freesound.org`.
- Cada arquivo precisa ser áudio válido e ter até 5 MB.
- A importação é restrita aos administradores já definidos nas variáveis de ambiente do projeto.
- Slots e uploads manuais já existentes são preservados; quando necessário, a biblioteca usa o próximo slot livre (máximo de 10 por instrumento).
- Os arquivos são gravados na tabela `music_sound_samples`; as configurações e padrões permanecem em `music_instrument_settings`.
- A segunda importação atualiza os itens já importados por esta biblioteca, em vez de criar duplicatas.
