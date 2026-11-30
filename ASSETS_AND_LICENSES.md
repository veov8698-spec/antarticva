# Ativos, referências e licenças

## Ativos incluídos

| Material | Origem | Licença |
|---|---|---|
| `Rock035` (Color, NormalGL, Roughness, AmbientOcclusion — 1K JPG) | ambientCG — https://ambientcg.com/view?id=Rock035 | CC0 1.0 (Domínio Público) |
| `Ice004` (NormalGL, Roughness — 1K JPG, empacotados em `iceSurface` RGBA) | ambientCG — https://ambientcg.com/view?id=Ice004 | CC0 1.0 (Domínio Público) |
| `dark_rock` (Diffuse, NormalGL, ARM — 1K JPG) | Poly Haven — https://polyhaven.com/a/dark_rock | CC0 1.0 (Domínio Público) |
| `Snow010A` (Color, NormalGL, Roughness — 1K JPG) | ambientCG — https://ambientcg.com/view?id=Snow010A | CC0 1.0 (Domínio Público) |
| `Bark012` (Color, NormalGL — 1K JPG, cascas de árvore) | ambientCG — https://ambientcg.com/view?id=Bark012 | CC0 1.0 (Domínio Público) |
| `PineNeedles001` (Color, NormalGL, Opacity — 1K JPG, base do atlas de coníferas) | ambientCG — https://ambientcg.com/view?id=PineNeedles001 | CC0 1.0 (Domínio Público) |
| `LeafSet024` (Color, NormalGL, Opacity — 1K JPG, folhas de faia/*Nothofagus*) | ambientCG — https://ambientcg.com/view?id=LeafSet024 | CC0 1.0 (Domínio Público) |
| `Foliage001` e `Foliage003` (Color, Opacity — 1K JPG, gramíneas *Deschampsia*) | ambientCG — https://ambientcg.com/view?id=Foliage003 | CC0 1.0 (Domínio Público) |
| Personagem Explorador Polar atual (`explorer_new.glb`, 18.309 triângulos, rig de 66 ossos, uma textura difusa 2K) | modelo GLB fornecido pelo usuário, otimizado e adaptado ao rig existente | ativo fornecido pelo usuário |
| Personagem anterior e fontes (`explorer.glb`, `suit.glb`, `head.fbx`) e animações (`locomotion/*.fbx` + `idle.anim.json`) | fornecidos pelo usuário (`personagem da neve` + Mixamo standing idle); mantidos como referência/fallback | ativos do projeto / uso fornecido pelo usuário |
| Normal/altura de gelo azul (`ice` 512², tileável, mipmaps, anisotropia) | procedural (`src/game/render/textures.ts`) | código do projeto |
| Estrelas, Via Láctea, lua, nuvens, aurora | procedural em shader | código do projeto |
| Áudio (vento, passos, gelo, ondas…) | síntese Web Audio (`audio.ts`) | código do projeto |
| three.js r187 | npm `three` | MIT |

## Arquivos preservados sem import ativo

- `Rock058` permanece disponível como referência/fallback, mas foi substituído por `Rock035` na litologia fria. Não há exclusão de arquivos antigos.
- Metadados, hashes e custo de memória dos novos materiais estão em `GEOLOGY_ASSETS.md`; rios em `WATER_NOTES.md`; cavernas em `CAVES_NOTES.md`.

## Melhores acervos gratuitos (CC0) utilizados
* **ambientCG** — https://ambientcg.com/ (CC0, sem atribuição obrigatória)
* **Poly Haven** — https://polyhaven.com/ (CC0, texturas e ativos fotogramétricos)
