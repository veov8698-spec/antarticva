# Geologia e materiais — Agente 02

## Entrega e limites

Alterações restritas a `src/game/render/terrainMaterial.ts`, `src/game/render/propMaterials.ts`, `src/game/render/textures.ts`, seis novos JPGs em `src/assets/textures/` e este relatório. Não foram alterados heightfield, lagos, cavernas, clima, engine, oceano, geometria de props, colisão ou `ASSETS_AND_LICENSES.md` (integração documental fica com o lead).

- `Rock035` entra no slot da antiga litologia fria (`rockCol`, `rock`, `rockRough`, `rockAo`), com albedo escuro/cinza-azulado, lift tonal controlado e variação mineral pela `litho` já existente.
- Fraturas combinam AO fotográfico e ruído deformado, com atenuação por distância; escurecem cavidades e orientam gelo aderido sem deslocar a geometria.
- Umidade costeira/de fissuras usa `uWet`, reduz albedo e roughness e adiciona reflexo de céu limitado.
- Neve passa a usar o roughness já carregado de `Snow010A` e recebe deposição/erosão conforme inclinação, `uWindDir`, `uWindAmt` e `uSnowCover`.
- `Ice004` adiciona normal e rugosidade a geleiras, blocos, icebergs e películas de gelo em rocha. O gelo procedural existente permanece ativo para altura/fissuras.
- APIs preservadas: `loadTextures(aniso)`, todos os campos antigos de `TextureLibrary`, `createTerrainMaterial(...)`, `createPropMaterial(...)`, `TerrainUniforms`, uniforms de atmosfera/pegadas e `tex.ice` (`RGB=normal`, `A=altura`). `iceSurface` é apenas aditivo.

## Novos assets e licença

Todos são 1024×1024, JPG, obtidos dos ZIPs oficiais **1K-JPG** da ambientCG. Licença confirmada: [Creative Commons CC0 1.0 Universal](https://docs.ambientcg.com/license/), incluindo permissão explícita para uso e redistribuição em jogos. Não foram usados 2K/4K/8K, Rock060 ou Snow014, para limitar memória e downloads.

| Arquivo | Asset/origem | Bytes | SHA-256 |
|---|---|---:|---|
| `Rock035_Color.jpg` | [Rock035](https://ambientcg.com/view?id=Rock035), Color | 1.453.569 | `7D387E01CAD601CE49C35D9D9161F7F8F097DE0E32E60F8F2108AE1787854CCF` |
| `Rock035_NormalGL.jpg` | Rock035, NormalGL/OpenGL | 2.522.360 | `003DCAA856CE97D2673379A26A444CC0637F0CDD46D7F5DE5C3DD263DFBF3F76` |
| `Rock035_Roughness.jpg` | Rock035, Roughness | 668.189 | `1B3834E6D15BE99C06653688ED6C43B492163F6EAACFA56BD7397CF59165E8D6` |
| `Rock035_AO.jpg` | Rock035, AmbientOcclusion | 565.898 | `F38F0C6FA6CE82E190ED94AED05923B8A053E21D5B3FF5E61D8FDF884611A32B` |
| `Ice004_NormalGL.jpg` | [Ice004](https://ambientcg.com/view?id=Ice004), NormalGL/OpenGL | 1.174.326 | `C7445C3885956E122BF02A11BFB7AF0F34E5CBE915AA6BDED30C1A0131D20C43` |
| `Ice004_Roughness.jpg` | Ice004, Roughness | 478.299 | `D6697DA559EC80300BCB3867E765EA620722E955A3A001C997D8B94BCF56233F` |

Downloads oficiais:

- `https://ambientcg.com/get?file=Rock035_1K-JPG.zip` — HTTP 200, `application/zip`, 9.547.643 bytes, SHA-256 `C5E4DBD7D5555734498834C1E09B799EF3D1F00C61FE08C0D953B93A8FB1BB95`.
- `https://ambientcg.com/get?file=Ice004_1K-JPG.zip` — HTTP 200, `application/zip`, 5.766.935 bytes, SHA-256 `1A6772C5DE0CB7BC634757F008B1B0DBA8CAD80FBD668FB42F253475CD4A650A`.

Total dos seis JPGs: **6.862.641 bytes (6,54 MiB)**. Os arquivos antigos de Rock058 foram preservados, mas não são mais importados por `textures.ts`; o lead deve refletir isso em `ASSETS_AND_LICENSES.md`.

## Empacotamento, color space e memória

`buildIceSurface()` lê os dois JPGs de Ice004 e cria um único `DataTexture` RGBA8: `RGB=NormalGL`, `A=roughness`, `NoColorSpace`, repeat, mipmaps e anisotropia limitada pelo renderer. Os dois JPGs não viram texturas GPU separadas. Albedo de Rock035 usa `SRGBColorSpace`; normal/roughness/AO usam `NoColorSpace`.

- Cada textura RGBA8 1K com cadeia completa de mips: aproximadamente **5,33 MiB de VRAM**.
- Acréscimo efetivo: **uma textura 1K**, ou **+5,33 MiB de VRAM**, mais 4 MiB no `Uint8Array` CPU de `iceSurface` e decodificação temporária dos dois JPGs.
- A troca Rock058→Rock035 não adiciona texturas GPU nem samplers.
- Conjunto de neve/rocha/gelo considerado: 11 texturas 1K com mips (**58,67 MiB**) + gelo procedural 512² (**1,33 MiB**) = **~60 MiB de VRAM**, excluindo personagem, vegetação, render targets e demais sistemas.
- Novo custo de sampling por fragmento: terreno +7 fetches no caminho completo; rocha de props +4; gelo/berg +3. É necessário benchmark em GPU real; SwiftShader não fornece FPS representativo.

## Three.js r187 e integração

`MeshStandardMaterial.onBeforeCompile` e os chunks já usados pelo projeto foram mantidos. O r187 adiciona o sampler interno `dfgLUT`; portanto, novos mapas não devem ser incluídos sem remover/empacotar outros. Na variante alta medida, terreno/rocha usaram **15/13 samplers ativos**, respectivamente. O mínimo garantido por WebGL2 é 16 samplers de fragmento; uma variante com shadow map adicional pode consumir a margem restante.

Normais são OpenGL (`NormalGL`), não DirectX. Não há POM, tessellation ou deslocamento de silhueta: fissuras e gelo aderido são shading, não alteram física/colisão. Os glints e reflexos permanecem limitados para não criar whiteout/bloom indevido. Os program keys foram elevados para `antarctica-terrain-v3` e `antarctica-prop-v3-*` para evitar reutilização de shaders antigos.

## Validação executada

- `tsc --noEmit`: **sem erros**.
- Build Vite em diretório temporário, sem tocar `dist`: **136 módulos**, single-file concluído; `index.html` **41.530,56 kB**, gzip **25.252,36 kB**.
- Chromium headless/SwiftShader, preset baixo: shaders `terrain-v3` e todos os `prop-v3` compilados; **sem exceções/erros de console**, `glError=0`, `contextLost=false`; `iceSurface=1024×1024` e `rockCol=1024×1024` confirmados.
- Repetição com preset alto e sinalizador ativo: **sem erros**, `glError=0`, `contextLost=false`; terreno com 15 samplers ativos e rocha com 13, incluindo `dfgLUT` e shadow map direcional na variante medida.

Validação humana ainda necessária: costa/penhasco/geleira de perto e ao longe, dia/noite, `uWet` frio→quente, vento fraco/forte, presets baixo/ultra e regressão visual de lakes/caves/ocean que compartilham `tex.ice`. Medir FPS, tempo de frame e VRAM na GPU de destino antes de ampliar resolução ou quantidade de mapas.

## Ocorrências operacionais

A busca web integrada retornou HTTP 402 do provedor; as páginas e a licença oficiais foram lidas diretamente. `Invoke-WebRequest` falhou em modo NonInteractive e foi substituído por `curl --fail`; os ZIPs têm entradas na raiz, sem subdiretório, e a extração foi corrigida antes de criar os JPGs. Nenhum asset existente foi sobrescrito. O diretório não é um repositório Git, portanto `git diff/status` não está disponível.
