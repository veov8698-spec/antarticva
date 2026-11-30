# Water — Agent 04

## Escopo entregue

- `src/game/world/lakes.ts`: preserva `LakeSystem.query`, `LakeHit`, `SAFE_THICKNESS = 0.3`, `iceLocal` e `iceThickness`. No modo automático, os tetos são `escuro=0.18`, `degelo=0.54`, `espelho=0.66`, `costeira=0.90`; os demais permanecem em `1`. O modo manual continua aceitando todo o intervalo `0..1`.
- A faixa alfa da textura de cada lago agora cobre `d=1.0..1.16` para formar margem úmida/slush. O ribbon foi ampliado de `1.045` para `1.15`; o número de vértices e a memória das texturas não mudaram.
- O vertex shader adiciona ondas de centímetros na água e flutuação visual máxima de 4,5 cm no gelo parcial. Isso não altera a altura de suporte da física.
- `src/game/world/rivers.ts`: dois cursos independentes, `espelho-flow` e `degelo-flow`, baseados em `sampleHeight`, sem alterar o heightfield ou o mapa.
- `src/game/world/waterMaterials.ts`: água corrente procedural com normais direcionais, profundidade/absorção, Fresnel, reflexo do céu compartilhado, glint solar, espuma advectada, riffles em declives e margem úmida. Nenhuma textura, licença ou download novo.
- `ocean.ts` não foi alterado nesta entrega enxuta.

## Integração do lead (engine não foi editado)

```ts
import { RiverSystem } from "./world/rivers";

// Propriedade e criação, depois de lakes/ocean:
this.rivers = new RiverSystem();

// Incluir no scene.add existente:
this.rivers.group

// Uma vez por frame; U.uTime/U.uWindAmt já são atualizados pelo engine:
this.rivers.update(this.camera.position);

// No dispose do engine, se os demais sistemas forem integrados ao ciclo:
this.rivers.dispose();
```

API pública:

- `new RiverSystem(defs = RIVER_DEFS)`; `group`, `rivers`, `visibilityRange = 26000`.
- `update(cam: THREE.Vector3, range = visibilityRange)`: somente culling por distância.
- `get(id): RiverRuntime | undefined`.
- `query(x,z): RiverHit | null`, com `river`, `d` em metros, `width`, `level`, `terrainH`, `depth`, `flowX/Y/Z` e `t` longitudinal.
- `dispose()` libera as duas geometrias e o material compartilhado.

`RiverSystem` não participa de `probeSurface`/natação até o integrador consumir `query`. Isso é intencional para não mudar a física atual. Ao integrar, componha o hit com `SurfaceInfo` sem remover a prioridade do oceano nem o suporte de gelo dos lagos. `query` chama `sampleHeight` e, como as demais queries do projeto, atualiza a estrutura global `S`; não a execute concorrentemente dentro de outra amostragem do heightfield.

## Verificações executadas

1. Baseline e pós-implementação: `node_modules/.bin/tsc.cmd --noEmit --pretty false` — sem erros.
2. Sondagens reais, com bundle esbuild `write:false`: Espelho predominantemente downhill de aproximadamente 966,9 m a 111,2 m; Degelo de 371,5 m a 173,8 m. Uma rota costeira foi rejeitada após detectar fortes subidas.
3. Runtime real em Node, também sem emissão: construção dos sistemas, vértices finitos, query no início/meio/fim de cada curso, query fora retornando `null`, fluxo XZ normalizado, tetos automáticos, manual até `1` e compatibilidade da query dos lagos.
4. Geometria dos rios: **3.861 vértices, 6.832 triângulos**, duas draw calls e um `ShaderMaterial`. Os atributos interleaved ainda não são usados; dados de GPU somam aproximadamente 160 KiB, fora o grid de query e objetos JS.

A primeira execução do teste falhou por uma expectativa aritmética incorreta no próprio teste (`iceThickness(1,0.5,1) = 0.936`, não `0.9585`). A expectativa foi corrigida e toda a suíte passou; o código da fórmula nunca foi alterado.

## Validação visual obrigatória após integrar

- Abrir o projeto existente e checar o console por erros de compilação/link GLSL no WebGL2. TypeScript e construção em Node não compilam shaders na GPU.
- Visitar os teleports `espelho`, `degelo`, `craters` e `aurora`; comparar auto/manual, dia/noite, whiteout e câmera próxima à água.
- Conferir Lagoa Escura diretamente em `(-9000,7000)`; ela deve permanecer líquida no modo automático.
- Percorrer os cursos entre `(3400,1600)→(5600,7800)` e `(-5900,300)→(-4300,5400)`, especialmente curvas e margens em terreno rugoso.
- Confirmar que não há z-fighting, fendas da saia de margem, sorting incorreto com lagos/partículas ou clipping excessivo. Ajustar `width`, `depth` ou os pontos de `RIVER_DEFS` localmente se necessário.
- Medir `renderer.info`, frame time e resolução dinâmica antes/depois. Validar WebGL2 em hardware integrado; o shader usa o `GLSL_COMMON` completo, incluindo céu/nuvens/aurora.
- Verificar que gelo seguro continua sustentando o jogador e gelo inseguro continua resultando em água. A microflutuação visual não é uma superfície de colisão.

## Limitações/riscos conscientes

- Os rios são ribbons com lâmina rasa sobre o terreno atual, não uma simulação hidrológica nem um novo canal esculpido. A query pode retornar profundidade zero em pequenas divergências de LOD; o integrador deve testar `depth > 0` antes de aplicar natação.
- Reflexos são do céu analítico compartilhado, sem SSR, planar reflection ou refração por render target. Isso evita duplicar a cena e mantém memória estável, mas não reflete geometricamente montanhas/personagem.
- Lagos e rios transparentes mantêm `depthWrite:true`, como os lagos originais; sobreposições futuras de partículas/espuma devem ser revisadas para sorting.
- Voltar do manual para automático aplica o teto automático imediatamente. Se for indesejado para a UI, o lead deve suavizar a transição no estado de settings, sem alterar a fórmula de espessura.
- Three.js r187/WebGLRenderer: os shaders customizados incluem `logdepthbuf` e usam atributos próprios; não foram migrados para TSL/WebGPU. Não há compatibilidade prometida com `WebGPURenderer`.
- As imagens de referência não foram lidas porque o modelo desta sessão não aceita entrada de imagem; nenhuma alegação de comparação visual foi feita.
