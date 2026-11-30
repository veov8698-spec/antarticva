# Natural Caves — módulo independente

Implementação adicionada somente em `src/game/world/caves/**` e neste documento. Não foram alterados `engine.ts`, `heightfield.ts`, geografia, materiais existentes, configuração ou assets. Nenhum download foi realizado.

## Conteúdo

- **Gruta Úmida da Costa Rochosa** (`wet_rock_coast`): 42 m, rocha basalto/granito, câmara alargada, estalactites, três poças rasas e goteiras animadas.
- **Caverna Azul da Plataforma** (`blue_ice_shelf`): 38 m, gelo azul/geada, câmara e estalactites de gelo.
- Duas malhas por sítio: exterior orgânico do afloramento/serac e interior real com boca, percurso curvo, câmara e fechamento traseiro.
- LOD alto/baixo, streaming por distância, materiais compartilhados, luz local suave e consulta de ambiente.
- Reuso exclusivo de `TextureLibrary`: Rock058, dark_rock, Snow/ice procedural. Nenhuma textura nova.

## Coordenadas dirigidas

| Caverna | Entrada | Direção | Observação |
|---|---|---|---|
| Rocha úmida | `x=-17500`; Z encontrado pela mesma regra da Costa Rochosa: começa em `coastZ(x)-2500`, avança até `8 < sampleHeight < 55`, depois subtrai 30 m | `yaw=π/2` | Ancorada ao teleporte `rocky`, sem espalhar cavernas pelo mapa |
| Gelo | `x=9000`, `z=coastZ(9000)-260` | `yaw=0` | Na plataforma de gelo, próxima ao acesso existente `shelf` |

As coordenadas Z são resolvidas uma vez no construtor. `PreparedCave.nodes` contém os pisos já amostrados.

## API

```ts
import { CaveSystem } from "./world/caves";

const caves = new CaveSystem(this.textures);
this.scene.add(caves.group);

// Por frame, depois de Weather.update e da câmera:
caves.setClimate(this.weather.s.temp);
caves.update(this.camera, dt);

// Estado suavizado, sem alocação por frame:
const env = caves.environment;
// env.caveId, env.interior, env.shelter, env.humidity,
// env.light, env.visibility, env.liquid

// Descarga:
caves.dispose();
```

### Integração do jogador

```ts
// Preservar a cabine e o terreno como fallback:
this.player.groundOverride = (x, z, curY) =>
  caves.getWalkSurface(x, z, curY) ?? this.cutscene.getWalkSurface(x, z, curY);

this.player.shelterFactor = (x, y, z) => Math.max(
  caves.shelterFactor(x, y, z),
  this.cutscene.getShelter(x, y, z),
);

// Dentro do resolvedor de colisores já existente:
caves.pushOut(pos, radius);
```

`getWalkSurface` retorna `{ y, kind, powder, caveId, interior }` ou `null`. Retorna o piso dentro do volume e uma aproximação do teto quando o jogador está sobre o afloramento. `pushOut` limita paredes, fundo e altura da cabeça, mas não é um sweep de cápsula nem altera velocidade.

`sampleEnvironment(x,y,z)` faz uma consulta pontual não suavizada. `caves.environment` é interpolado em `update`. `environment.light` e `visibility` são **fatores para o integrador**, não mudanças automáticas de exposição/névoa globais. Isso evita alterar o exterior inteiro ao entrar.

### Streaming

- Carga: entrada a menos de 280 m.
- LOD alto: menos de 90 m; LOD baixo fora dessa distância.
- Descarga: acima de 390 m, com histerese.
- No máximo uma criação/troca de LOD por chamada. `update(camera, dt, 0)` adia geração.
- `caves.stats` informa `loaded`, `high`, `low` e `caveIds`.
- Geometrias exclusivas são descartadas no unload; texturas/materiais/geometria de estalactites são compartilhados e só descartados em `dispose`.

## Umidade e luz

- `setClimate(temp)` controla o líquido da caverna rochosa: até `-1 °C` é seco/congelado; acima de `2 °C` há efeito líquido completo. Antes da primeira chamada, o valor padrão é visualmente úmido (`1`).
- Poças e goteiras desaparecem progressivamente quando o líquido vai a zero. A caverna de gelo não recebe goteiras líquidas por padrão.
- Umidade de ambiente não escreve em `U.uWet`, portanto não contamina o mundo exterior.
- A luz de câmara aumenta suavemente com a permanência interior; `environment.light` diminui e `visibility` reduz a contribuição exterior para o integrador usar em partículas/pós.

## Limites e riscos de integração

1. **Não há corte booleano do terreno.** As cavernas são afloramentos/seracs aditivos com piso 0,18 m acima do heightfield. Têm profundidade espacial real, mas não são túneis negativos sob o mapa. Escavação subterrânea futura exige portal no passe visual/depth/shadow do terreno e roteamento de superfície por Y.
2. `Player.groundOverride` precisa ser composto como no exemplo; substituir o callback sem fallback remove a cabine da aeronave.
3. O override atual do jogador só aplica Y/kind/powder/normal. O integrador deve limpar `inLake`, `waterLevel`, `thickness` e `carve` exteriores quando `interior=true`, para não ativar natação/gelo frágil dentro da gruta.
4. `pushOut` deve ser chamado nos subpassos de movimento, idealmente com restauração da posição anterior em caso de travamento. Ainda é necessário testar/estender colisão da câmera de terceira pessoa contra as paredes.
5. O teto navegável usa uma aproximação analítica; a malha externa tem ruído adicional. Não usar o retorno de teto como altimetria exata para props.
6. A geração é limitada a um item por frame, mas ainda síncrona. Se profiling mostrar pico, fracionar `buildCaveShell` por anéis ou movê-la para worker; não criar várias cavernas adicionais antes disso.
7. Os shaders usam `patchAtmosphere`, atributos `aCave` e coordenadas mundiais. Não mover/escalar os meshes de shell individualmente sem adaptar normais/queries. ShaderMaterial futuro deve manter os chunks `logdepthbuf` do renderer.
8. Poças são rasas e transparentes (`depthWrite=false`), não volumes de natação. Oclusão é por geometria/frustum e streaming; não há portal culling nem GI volumétrica.
9. Validar as entradas em runtime antes de criar marcadores permanentes: o relevo procedural pode mudar se a seed/geografia global for alterada.
10. As referências visuais não puderam ser interpretadas por este modelo; revisão visual humana continua necessária.

## Validação realizada e necessária

- `node_modules/.bin/tsc.cmd --noEmit --incremental false --pretty false` passou imediatamente após a criação do módulo, sem emissão de arquivos.
- Na verificação final, após alteração concorrente fora deste escopo, o projeto passou com `--noUnusedLocals false`, mas a checagem estrita completa parou somente em `src/game/engine.ts(14,1)`: `RiverSystem` importado e não utilizado. O módulo de cavernas não apresentou erros; o lead deve resolver esse import externo na integração.
- Ainda é obrigatório validar em WebGL: compilação dos shaders, winding/normais da boca e do fundo, sombras, atravessia completa em primeira/terceira pessoa e ausência de z-fighting nas poças.
- Testar andar/correr/agachar/saltar/voar/teleportar/respawn na entrada, paredes, câmara e teto; `curY` deve escolher corretamente piso, teto ou heightfield.
- Entrar/sair durante nevasca e dia/noite; conferir abrigo, luz, partículas e retorno integral ao ambiente exterior.
- Fazer 20 ciclos de aproximação/afastamento e teleportes; `renderer.info.memory.geometries` deve estabilizar e `caves.stats.loaded` deve voltar a zero ao se afastar.
- Medir frame time e memória antes/depois. Não adicionar texturas 2K/4K até existir orçamento medido.
