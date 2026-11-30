# Plano integrado — Extreme Polar Survival

## Destino e preservação

Projeto real: `C:\antarctica-open-world-development` (Three.js r187 + React/Vite). As duas imagens em `C:\Users\lexke\Downloads\jogo` são somente referências visuais; nenhum projeto novo será criado.

Preservar: heightfield como fonte única de relevo/colisão, spawn e IDs de regiões/lagos/teleportes, jogador e rigs, inventário, cutscene do avião, sinalizadores, UI, física de lagos e otimizações já existentes. Não substituir o mapa inteiro nem adotar low-poly.

## Escopos dos agentes

| Agente | Escopo de escrita |
|---|---|
| 01 — Montanhas | `world/geography.ts`, `heightfield.ts`, `terrain.ts`, `regions.ts` |
| 02 — Geologia | `render/terrainMaterial.ts`, `propMaterials.ts`, `textures.ts`, novos assets CC0 e `GEOLOGY_ASSETS.md` |
| 03 — Cavernas | somente novos módulos em `world/caves/**` e `CAVES_NOTES.md`; integração posterior na engine pelo lead |
| 04 — Água | `world/lakes.ts`, `ocean.ts`, novos `rivers.ts`/`waterMaterials.ts` e notas |
| 05 — Atmosfera | `render/atmosphere.ts`, `sky/sky.ts`, `sky/solar.ts` |
| 06 — Clima | `weather/weather.ts`, `particles.ts`, `core/config.ts`, `ui/Panels.tsx` |
| 07 — Noite | `render/post.ts` e módulo cinematográfico novo, sem alterar engine/flares |
| 08 — QA/performance | auditoria e critérios de aceitação; integração/testes posteriores pelo lead |

A engine, integração de cavernas/rios, player e documentação consolidada ficam com o lead para evitar escritas concorrentes.

## Fontes técnicas e assets

- MDN WebGL best practices: https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
- glTF Transform: https://github.com/donmccurdy/glTF-Transform
- Poly Haven: catálogo/API CC0, incluindo `dark_rock_02` e rochas costeiras/estratificadas.
- ambientCG: Rock035/Rock060 para fraturas, Ice004/Ice001 para gelo, Snow013/Snow014 para neve; downloads apenas 1K/2K.
- Mixamo (pesquisa de animações): Injured Walk, Injured Run, Injured Jog, Jogging Stumble, Tripping e Picking Up. Download oficial depende de Adobe ID gratuito; fallback procedural permanece disponível e não é apresentado como mocap.

Todo novo asset deve registrar URL, autor quando disponível, licença, resolução e hash. Não usar repositórios sem licença clara nem downloads 4K/8K desnecessários.

## Ordem de integração

1. Baseline de avião, feridos e sinalizadores validado em Chromium: cabine em 1,60, piso real `rock`, corredor `z=-0,1605`, coleta animada e SpotLight vermelha com sombras.
2. Montanhas/geologia/atmosfera/clima em escopos separados.
3. Água líquida/parcial e RiverSystem independente.
4. CaveSystem independente com streaming, abrigo, piso/colisão e transição de luz.
5. Integração na engine pelo lead, seguida de TypeScript/build e QA A/B: dia/noite, quatro níveis de clima, distâncias, cavernas, água, avião e sinalizadores.

## Critérios de aceitação

- Sem erros TypeScript, shaders ou WebGL; sem perda de contexto.
- Rochas permanecem visíveis em montanhas; névoa não apaga silhuetas desnecessariamente.
- Cavernas somente em locais selecionados, com profundidade real e transição externa/interior.
- Nem todos os lagos/rios congelados; física coerente com espessura de gelo.
- Extremo usa partículas/volumetria/densidade, não overlay branco fixo.
- Noite realmente escura, sinalizador vermelho com sombras e desempenho compatível com um único shadow map.
- Streaming não carrega interiores distantes; descarte correto de passes, texturas e contextos.

## Limitação de validação

A interface do modelo não permite inspeção visual direta das referências ou capturas. A análise usa código, métricas de pixels, GLB e Chromium; a revisão visual humana no preview e o FPS numa GPU real continuam necessários.
