# ANTARCTICA — atualização de personagem, incêndio e UI/UX

## Personagem

- Novo GLB fornecido pelo usuário analisado: 1.997.976 triângulos, 1.234.310 vértices exportados, 70.171.212 bytes, sem rig ou animações.
- Agente `mesh-optimizer`: soldagem de posições coincidentes, simplification COLLAPSE no Blender, limpeza de triângulos degenerados e normais/tangentes validadas.
- Agente `rig-transfer`: transferência e refinamento de pesos para os 66 ossos existentes, incluindo cadeias dos dedos 1–3 e `BackpackSwing`.
- Resultado de runtime: `src/assets/character/explorer_new.glb`.
  - 150.000 triângulos; 143.650 vértices exportados; uma skin; 66 joints.
  - Até quatro influências por vértice; nenhum peso zerado ou não finito; soma de pesos entre 0,99999985 e 1,00000013.
  - Três texturas 2048×2048, reduzindo a estimativa de memória dessas texturas de ~256 MiB para ~64 MiB com mips.
  - 13.828.012 bytes, aproximadamente 80,3% menor que o GLB original.
- O antigo `explorer.glb` e os arquivos de trabalho 4K foram preservados.
- `character.ts` continua usando o pipeline Mixamo existente: idle, injured idle, walk, run, strafe/turn, jump e fallbacks procedurais para estados sem clipe opcional.
- As mãos usam flexão leve derivada do bind: abertas e relaxadas, sem punho e sem dedos esticados em leque. O gesto de cobrir o rosto foi removido por feedback do usuário.
- Volume corporal ajustado discretamente (+6% largura, +4,5% profundidade), sem alterar altura ou hierarquia do rig.
- Mochila estabilizada: 3.463 vértices dominantes com volume rígido e 673 vértices de borda transferidos suavemente para `Spine2`; o balanço procedural de `BackpackSwing` foi removido.

## Câmera e incêndio

- Sprites de chama/fumaça agora têm desvanecimento perto da câmera e limite de tamanho em pixels proporcional à viewport.
- Energia HDR e alfa das chamas foram limitados para evitar acúmulo branco/overdraw.
- Luz do fogo e exposição são adaptadas suavemente pela distância real da câmera até a luz.
- Bloom varia de 0,22 para aproximadamente 0,085 na proximidade; threshold sobe para preservar detalhes.
- O pós-processamento limita picos HDR não físicos.
- FPS e resolução dinâmica agora usam o tempo real do `requestAnimationFrame`, separado do `dt` limitado da física.

## UI/UX

- Contraste do HUD reforçado sobre neve/fogo, prompts mais legíveis e medidores semânticos.
- Painéis com foco inicial/restaurado, fechamento por Esc, títulos acessíveis e conteúdo inerte quando fechados.
- Toggles, sliders, presets e abas expõem estados acessíveis; foco visível global.
- Inventário/mapa/missões/configurações responsivos, alvos de toque maiores e suporte a safe areas.
- Navegação por setas/Home/End, botão Fechar persistente e nomes acessíveis nos slots/ações.
- ECG movido para CSS, sem atualizações React a cada frame; `prefers-reduced-motion` respeitado.
- Tela inicial com progresso percentual semântico, idioma `pt-BR` e descrição acessível do canvas.

## Neve e rastros

- Flocos, spindrift, névoa e puffs agora misturam a cor com a névoa/iluminação ambiente, com menor alfa e glints reduzidos, evitando a camada branca descolada da cena.
- O afundamento das botas foi aumentado em alguns centímetros conforme a neve fofa; os contatos aceitam a altura do novo rig sem gerar marcas no ar.
- O comprimento da pegada agora é tratado como comprimento total, corrigindo marcas excessivamente longas. A sola tem arco, ponta e treads sutis.
- Duas pegadas discretas são criadas no ponto de despertar; as seguintes continuam orientadas pelos pés reais.
- A textura de deformação só é enviada à GPU quando alguma célula realmente muda.

## Otimizações desta revisão

- Presets limitam os vértices das sete camadas climáticas por `drawRange`, sem contar a densidade visual duas vezes; camadas sem contribuição não desenham.
- Fogo suspenso além de 420 m; anéis vazios não fazem step/upload/draw. Acumuladores são zerados para evitar rajada ao retornar.
- No preset baixo, o personagem não participa do shadow pass; `receiveShadow` é mantido. Culling usa bounds conservadoras calculadas apenas na carga.
- Rochas e vegetação evitam scans/strings de células quando câmera, direção e geração estão estáveis.
- Bloom, Grade e Output são descartados na troca de presets; o contexto WebGL é liberado no descarte da engine.
- Vetores temporários da sombra/respiração foram reutilizados e a exponencial dos puffs foi movida para fora do loop.

## Pesquisa aplicada

- [MDN — WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices): orçamento de VRAM, presets, texturas, erros de contexto e descarte de recursos.
- [glTF Transform — README](https://github.com/donmccurdy/glTF-Transform): pipelines reproduzíveis, resize/compressão de texturas e simplificação/compressão de malha.
- [glTF Transform — simplify](https://github.com/donmccurdy/glTF-Transform/blob/main/packages/functions/src/simplify.ts): soldagem antes da simplificação e erro controlado para preservar qualidade.

KTX2/Basis, Draco/Meshopt adicional e uma segunda malha LOD foram deixados como opções futuras: exigiriam novos testes de compatibilidade e não eram necessários para as correções atuais.

## Validação

- `npx tsc --noEmit`: sem erros.
- `npm run build`: 126 módulos, build single-file concluído.
- GLB final: pesos/joints/triângulos/texturas/normais/tangentes verificados por `qa/finalize_character.py`; Khronos: zero erros e um warning herdado da referência (`NODE_SKINNED_MESH_NON_ROOT`).
- Mochila: 3.463 vértices rígidos + 673 de borda; nenhum slot articular inválido após a limpeza.
- Chromium WebGL: presets baixo e alto, distâncias de 5 m, 2 m e 0,75 m do fogo, sem perda de contexto e sem whiteout.
- Rastro inicial: 109 texels ativos; partículas: 15.926 vértices enviados de 39.540 alocados (−59,7%); fogo a 1 km: simulação/draw/luz desligados.
- Clipes carregados no jogo: 11; todos com matrizes de ossos finitas no teste determinístico.
- Inventário verificado em 960×540 e 390×844, sem overflow horizontal do documento.
- Relatórios e capturas: `qa/output/`; otimização: `agent-work/`; rig: `rig-work/`.

### Limite do teste

O navegador de QA usa SwiftShader/rasterização por software. Os tempos de frame desse ambiente não são benchmarks de GPU real. Recomenda-se uma revisão visual humana das capturas e um teste final na GPU de destino.

## Execução

```powershell
npm run dev
```

Build de produção:

```powershell
npm run build
npm run preview
```
