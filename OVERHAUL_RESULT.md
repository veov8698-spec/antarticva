# Resultado — Extreme Polar Survival / overhaul integrado

## Destino e preservação

O trabalho foi realizado em `C:\antarctica-open-world-development`, sem criar outro jogo. As duas imagens de `C:\Users\lexke\Downloads\jogo` foram usadas apenas como referências. Foram preservados heightfield/colisão, spawn, IDs, rigs, inventário, cutscene, sinalizadores, UI e sistemas anteriores.

## Entregas por área

### 01 — Montanhas e composição

- Picos nomeados com amplitude, excentricidade, orientação e cristas deformadas, evitando cones/domo repetitivo.
- Quatro vales glaciais dirigidos: Aurora, Passo Branco, Vostok e Sentinela; três passes reconhecidos no HUD.
- Picos entre 2,28 e 3,55 km; passes entre 478 e 557 m. Spawn preservado em 144,7 m.
- LOD vertical por limites reais do nó, skirts progressivos e determinismo: 36 mil amostras finitas.

### 02 — Geologia e PBR

- Rock035 substitui Rock058 na litologia fria, com variação mineral, AO/fraturas, umidade, gelo aderido e neve por inclinação/exposição.
- Ice004 adiciona normal/rugosidade; o gelo procedural `tex.ice` continua disponível.
- Seis JPGs CC0 1K, 6.862.641 bytes, com URLs e hashes em `GEOLOGY_ASSETS.md`.
- Acréscimo efetivo estimado: +5,33 MiB de VRAM; conjunto geológico considerado: ~60 MiB.

### 03 — Cavernas naturais

- `wet_rock_coast`: 42 m, rocha úmida, câmara, poças e goteiras condicionadas à temperatura.
- `blue_ice_shelf`: 38 m, gelo azul, câmara e estalactites.
- Interior/exterior reais, piso e paredes, abrigo, luz local, LOD e streaming a 280/390 m.
- Integrados à engine, colisores, shelter, exposição, partículas e viagem rápida (`wet_cave`, `ice_cave`).
- Estado de lago/água é limpo dentro da gruta para evitar natação/gelo frágil indevidos.

### 04 — Lagos e rios

- Congelamento automático limitado: escuro 0,18; degelo 0,54; espelho 0,66; costeira 0,90. Manual continua 0..1.
- `espelho-flow` e `degelo-flow`: dois cursos independentes com água corrente, margens úmidas, espuma, Fresnel e consulta espacial.
- 3.861 vértices/6.832 triângulos e duas draw calls. `RiverHit` fornece profundidade, nível e direção; o jogador usa o leito real em água rasa.

### 05 — Atmosfera

- Névoa distante mais gradual, altitude reduzida, neve forte no próximo/intermediário e véus distantes atenuados.
- Cordilheiras mantêm contraste/silhueta; tempestade não converge para 99% de branco uniforme.
- Nuvens mais baixas/escuras, iluminação lunar real via `uMoonIllum` e aurora parcialmente bloqueada pela cobertura.

### 06 — Quatro níveis climáticos

- Passivo / Normal / Médio / Extremo em Configurações e Laboratório, com transições de 5–8 s e ajustes manuais/dynamicWeather preservados.
- No extremo: frentes polares lentas, oscilação de densidade/vento/visibilidade, `uSnowFog <= 0,78`, alpha de névoa <= 0,14 e visibilidade mínima de 180 m.
- Validação estabilizada em baixo: extremo com snow 0,847, wind 0,864, cloud 0,933, storm 1 e visibilidade aproximada de 250 m.

### 07 — Noite cinematográfica

- Exposição noturna 2,05 preservada; matéria escurecida seletivamente, silhuetas quase negras mantidas e emissores HDR/vermelhos protegidos.
- Contraste por luminância sem elevar HDR; geada e vinheta menos invasivas.
- Via limitada de bloom vermelho no `UnrealBloomPass`, sem passes ou targets novos e sem whiteout.
- Sinalizador com uma SpotLight real; atualização de sombra por preset/movimento (15/24/30/60 Hz).

### 08 — Performance e integração

- Partículas: 15.926 vértices enviados de 39.540 alocados (−59,7%), sem alterar a densidade visual esperada.
- Fogo suspenso além de 420 m; anéis vazios sem step/upload/draw.
- Teleporte sem loop síncrono de 2,5 s: aquecimento incremental de 2 s.
- Descarte de passes, partículas, rios, cavernas, listeners e referência global.
- `npm run typecheck` e `npm run test:qa` disponíveis.

## Validação concluída

- TypeScript integral: **sem erros**.
- Build: **136 módulos**, single-file de aproximadamente **41,53 MB**.
- Geologia em WebGL baixo e alto+sinalizador: `glError=0`, `contextLost=false`.
- QA integral em baixo, com presets estabilizados, duas cavernas, dois rios, fogo próximo/distante, sinalizador, 11 clipes e UI 960×540/390×844: **status `ok`, sem perda de contexto**.
- Cabine em 1,60: piso `rock`, corredor `z=-0,1605`; sinalizador no inventário e na mão, luz vermelha e shadow map ativos.
- Evidências: `qa/output/browser-report-low.json`, `overhaul-montage.png` e relatórios por módulo.

### Alta + bloom

A passagem em Alta também terminou com **status `ok`**, sem perda de contexto e com o sinalizador usando shadow map 512. Resultado completo em `qa/output/browser-report-high.json`. Os tempos de vários segundos por frame são do SwiftShader e não representam desempenho em GPU dedicada.

## Fontes

- MDN WebGL best practices: https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
- glTF Transform: https://github.com/donmccurdy/glTF-Transform
- ambientCG CC0: Rock035/Rock060, Ice004/Ice001, Snow013/Snow014.
- Poly Haven CC0: `dark_rock_02` e catálogo de rochas.
- Mixamo: Injured Walk/Run/Jog, Jogging Stumble, Tripping e Picking Up; download oficial depende de Adobe ID. Fallback procedural permanece disponível e não é apresentado como mocap.

## Revisão complementar — montanhas e florestas

- Reduzidas as ondulações procedurais das normais de neve/rocha, da estratificação mineral e das bandas de gelo. A textura fotográfica permanece dominante; fraturas e pegadas continuam presentes.
- Novo `ForestSystem` com coníferas nevadas: tronco Bark012, ramos com atlas PineNeedles001, copas irregulares e três variantes com altura compartilhada entre tronco/copa.
- Distribuição por altitude, inclinação, gelo, costa e proximidade de lagos; área do acidente preservada. Instancing por células, cone/frustum culling e colisão apenas dos troncos.
- Sombras por preset e descarte completo. O QA encontrou uma área com 23 árvores visíveis e três variantes; evidência em `qa/output/forest-snow.png`.

## Teletransporte e animações normais

- A aba **Mapa** do menu tático agora contém botões para 13 destinos: montanhas, lagos, costa, floresta, cavernas e passes. O painel de ambiente compartilha a mesma lista e o carregamento incremental.
- A camada visual de ferido foi desativada por feedback do usuário: `injuredIdle`, `injuredWalk` e `injuredRun` resolvem para `idle`, `walk` e `run`. Nenhuma torção procedural de braço, quadril ou coluna é aplicada; o sistema médico do inventário permanece independente.

## Limites

- Cavernas são afloramentos/seracs aditivos acima do heightfield, não CSG/túneis negativos subterrâneos.
- Rios não esculpem o terreno; sua superfície acompanha o leito existente.
- O teste usa SwiftShader/rasterização por software. Seus tempos de frame não são benchmark de GPU real.
- A interface do modelo não permite inspeção visual direta das referências/capturas. Revisão visual humana no preview e medição de FPS na GPU de destino continuam necessárias.

## Teste

Preview local: **http://127.0.0.1:4173/** — use Ctrl+F5 após um novo build.
