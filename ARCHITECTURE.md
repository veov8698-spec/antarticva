# ANTARCTICA — The Last Frontier · Arquitetura

Stack encontrada: React 19 + Vite 7 + Tailwind 4 (projeto vazio, build em arquivo único via `vite-plugin-singlefile`).
Não havia engine 3D: foi adicionada **three.js (WebGL2)** e todos os sistemas foram escritos como módulos próprios
(sem react-three-fiber, para controle total de LOD, shaders e orçamento por frame). React cuida só da UI.

```
src/game
  core/        noise.ts (ruído de gradiente c/ derivadas), config.ts (settings, presets, HudState)
  world/       geography.ts  dados artísticos (lagos, crateras, fendas, teleportes)
               heightfield.ts  FONTE ÚNICA do relevo: render, colisão, props, física, áudio
               terrain.ts      quadtree de LOD contínuo + streaming incremental + skirts
               hmap.ts         mapa de altura global (R16F) p/ sombras longas de montanhas
               lakes.ts        congelamento, espessura/resistência, shader de gelo
               ocean.ts        horizonte oceânico, icebergs (3 classes) e blocos flutuantes
               props.ts        rochas (2 LODs), gelo, cristais, musgo/líquen/tufos, bandeiras
               vegetation.ts   análise ecológica de relevo/inclinação: coníferas nevadas, Nothofagus antarctica, krummholz e pradarias Deschampsia
               surface.ts / regions.ts   sondagem de material, nomes de região, viagem rápida
  render/      atmosphere.ts (uniforms + GLSL comum: céu, nuvens, aurora, névoa, oceano, sombra)
               terrainMaterial.ts, propMaterials.ts, vegetationMaterials.ts, textures.ts, post.ts
  sky/         solar.ts (efemérides sazonais polares), sky.ts (domo, estrelas, lua, silhuetas)
  weather/     weather.ts (temperatura, catabático, visibilidade), particles.ts
  player/      player.ts (1ª/3ª pessoa + voo + física), character.ts (GLB otimizado, 66 ossos, retarget Mixamo, mãos relaxadas, mochila estabilizada), footprints.ts
  audio/       audio.ts (síntese Web Audio + áudio posicional)
  engine.ts    orquestração, luz/sombras, resolução dinâmica, HUD
src/ui         controls.tsx, Hud.tsx, Panels.tsx  ·  src/App.tsx
```

## Agentes (papéis) → módulos
| Agente | Entrega |
|---|---|
| 01 World Architect | `geography.ts`, `terrain.ts`, `regions.ts`: x=leste, z=sul, oceano ao sul, raiz do quadtree de 262 km, regiões A–F |
| 02 Terrain | `heightfield.ts`: ridged multifractal com erosão por derivadas, vales glaciais, escarpa, abismos com pontes, crateras irregulares, dunas/sastrugi, costa/ilhotas |
| 03 Environment Art | `textures.ts`, `terrainMaterial.ts`, `propMaterials.ts`: neve (pó/compactada/vento/úmida), rocha (3 litologias, estratos, líquen, musgo), gelo azul em camadas |
| 04 Climate | `weather.ts`, `particles.ts`: temperatura regional, vento catabático, nevascas, neblina, visibilidade, acúmulo de neve, umidade costeira |
| 05 Lighting | `solar.ts`, `sky.ts`, `atmosphere.ts`, `post.ts`: sol sazonal, sombras, hemisfério (bounce da neve), névoa volumétrica, god-rays, bloom, ACES, aurora austral |
| 06 Physics | `player.ts`, `lakes.ts`, `footprints.ts`: colisão por heightfield, deslize, gelo escorregadio, espessura de gelo, quebra, hipotermia |
| 07 First Person | `player.ts`: caminhada/corrida/agachar/pulo/nado, bob, roll/pitch por terreno, FOV, modo de voo (3 faixas) |
| 08 Performance | quadtree LOD, frustum culling, instancing, orçamento de ms por frame, descarregamento, resolução dinâmica, shadow snapping |
| 09 Visual QA | ver "Auditoria" abaixo |

## Decisões técnicas
* **Profundidade**: `logarithmicDepthBuffer` (near 0.12 m / far 260 km). Todos os ShaderMaterial depth-testados incluem os chunks log-depth.
* **Sem costuras**: o relevo é uma função pura de (x,z); LOD só remove oitavas (`minWL`). Nós trocam por filhos apenas quando os 4 estão prontos; skirts cobrem T-junctions.
* **Oceano**: o shader do terreno desenha a água para y<0 usando a interseção exata raio/plano y=0 e a profundidade real (espuma, bancos rasos, fundo visível); um plano distante usa a mesma função `oceanColor()` — sem "piscina" nem costura.
* **Lagos**: espessura = mesma fórmula em JS (física) e GLSL (visual). Seguro ≥ 0,30 m. Estágios: líquido → película → parcial → congelado → neve.
* **Sombras**: shadow map ortográfico seguindo o jogador (snapping de texel) + ray-march em mapa de altura global para sombras de montanhas.
* **Sol**: latitude + dia do ano reais ⇒ sol da meia-noite, noite polar, sol sempre baixo. Controle de estação/latitude no painel de Ambiente.

## Auditoria visual (o que foi realmente verificado)
Testado em Chromium headless (WebGL por software, resolução baixa) com capturas de: planície, cordilheira, lago (cheio e parcial),
penhasco/fendas, plataforma de gelo + oceano, noite com aurora. Corrigido durante a auditoria: faixas de estratos no gelo plano,
moiré das ondas do mar, bandas na aurora, grão excessivo à noite, neve noturna escura demais, montanhas pequenas demais, buracos de LOD após teleporte.
**Não foi possível medir FPS em GPU real** (o ambiente de teste usa rasterização por software); o sistema de resolução dinâmica e os presets
Baixa→Ultra existem para estabilizar o desempenho. Pressione **F3** para ver FPS, draw calls, triângulos e fila de chunks.

## Limitações e alternativas
* Terreno é heightfield: **não há cavernas/pontes/overhangs reais**. Pontes de gelo são trechos sem corte entre fendas; "cavidades" são fendas profundas e crateras. Alternativa futura: volumes SDF/marching cubes em chunks locais.
* **SSAO e SSR** não foram implementados: usamos AO por vértice (concavidade multi-escala), AO de pegadas e reflexo analítico do céu (incluindo aurora) no gelo/água. Profundidade de campo omitida (apropriado: câmera em 1ª pessoa).
* Nuvens baixas "entre montanhas" = neblina de vale volumétrica por altura (analítica) + camada de nuvens no domo; não há nuvens volumétricas 3D.
* Texturas PBR de rocha e neve usam mapas CC0 reais (1K) da **ambientCG** (`Rock058`, `Snow010A`) e **Poly Haven** (`dark_rock`) em `src/assets/textures/` com triplanar multi-escala (ver `ASSETS_AND_LICENSES.md`), mantendo o gelo e o clima em geração procedural.
