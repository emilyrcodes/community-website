# Bench, Lamp & Ground: real-time 3D assets

These are production assets for the Sunnyvale Wellbeing Hub hero scene: a **silver park bench**, a
**Victorian street lamp** and the **lunar surface** they stand on (section 9). They are the high-fidelity successors to the flat CSS stand-ins in `index.html`
(`.prop-bench`, `.prop-lamp`) and keep their design language: silver scrolled frames, pale slats, a dark
pewter lamp with a warm peach glow, all on the site's moonlit navy.

Nothing outside this folder was changed by the asset work; the site integration lives in `js/props3d.js`.

```
assets-3d/
  bench/bench.glb            final bench (glTF 2.0 binary, textures embedded)
  lamp/lamp.glb              final lamp  (glTF 2.0 binary, textures embedded, KHR light)
  ground/ground.glb          cratered lunar terrain + rocks, prop spots (section 9)
  */*.glb.js                 base64 copies for pages opened from file:// (source/embed.py)
  textures/                  copies of every embedded texture (PNG; the ground's are JPEG)
  source/                    editable "source project": parametric generators + tools
    build.py                 rebuild GLBs + textures + .glb.js   (python3 source/build.py [bench|lamp|ground])
    bench.py, lamp.py        geometry + materials, PARAMETERS block at the top of each
    ground.py                lunar terrain: layout, craters, regolith, rocks, mesh
    build_bench.py, build_lamp.py, build_ground.py   bake + glTF assembly per model
    embed.py                 writes the *.glb.js file:// copies
    validate.py              glTF/GLB conformance + geometry QC     (python3 source/validate.py)
    render.py                headless Chrome renders + load test    (python3 source/render.py)
    lib/                     geo, mesh (lathe/sweep), noise, bake (atlas + AO), png, jpeg, gltf writer
  viewer/                    self-contained WebGL2 glTF test viewer (no libraries)
  renders/                   preview renders (JPEG) + viewer_report.json
```

Everything was authored from scratch with the Python 3.9 standard library: no Blender, no downloaded
textures, scans or HDRIs. The bench and lamp rebuild in under a minute on 10 cores;
the ground takes about 40 s more.

---

## 1. Summary

| | Bench | Lamp |
|---|---|---|
| File | `bench/bench.glb`, 2.62 MB | `lamp/lamp.glb`, 3.05 MB |
| Triangles / vertices | 45,148 / 25,931 | 49,728 / 27,928 |
| Draw calls (one per node) | 14 | 8 (+1 light) |
| Materials | 1 (`Bench_Atlas`) | 3 (`Lamp_Iron_Atlas`, `Lamp_Glass`, `Lamp_Bulb_Emissive`) |
| Textures | 3 × 1024² atlas | 3 × 1024² atlas + 2 × 256² glass |
| Texel density | 453 px/m (≈2.2 mm/texel) | 355 px/m (≈2.8 mm/texel) |
| Bounding box (W×H×D) | 1.572 × 0.862 × 0.739 m | 0.776 × 3.566 × 0.482 m |
| Extensions | none | `KHR_lights_punctual`, `KHR_materials_emissive_strength`, `KHR_materials_unlit` (none required) |

Budgets were ≤ ~60k / ≤ ~50k triangles and ≤ ~3–4 MB per file. Both models are within them.

**Conventions (both files):** units are metres, +Y is up, and the front faces **+Z**. Each scene has a
single root node (`Bench`, `Lamp`) with its pivot at the **centre of the footprint on the ground (y = 0)**,
so a model can be placed, rotated or animated as one object. Front-facing triangles are wound CCW.
Every mesh is a closed solid except the lamp's glass panes, which are single double-sided sheets.

---

## 2. The bench

**Design.** The side frames are silvered cast aluminium. Each one has:
- a rear leg that rises into a reclined back upright and ends in a rolled back scroll;
- a front leg with a curled toe;
- an armrest that ends in a down-curling volute;
- a seat rail and an arched lower stretcher.

These are the same elements as the site's `#bench-side` SVG. The bench also has:
- six seat slats and four back slats in pale, weathered, silver-grey hardwood. The back slats leave a gap
  where the arm meets the upright;
- 20 domed carriage bolts;
- a centre brace that runs under the seat and behind the back;
- a steel tie rod through both stretchers, with washers, hex nuts and rod ends.

Every edge is rounded: slats have 6 mm radii, and the cast members use superellipse sections so their flats
and edges catch light. The slats sag by 1.6 mm between the frames and each one is offset by a random
sub-millimetre amount, so they don't look CG-perfect.

**Real dimensions.**

| Measurement | Value |
|---|---|
| Overall width | 1.572 m (seat slats 1.458 m, back slats 1.544 m) |
| Seat height | ≈ 0.44 m |
| Armrest top | ≈ 0.66 m |
| Back height | 0.862 m |
| Depth | 0.739 m, including the toe curls and the back scroll overhang (footprint between feet ≈ 0.6 m) |

**Node hierarchy.** Each child has its own pivot, so parts can be animated or exploded independently.

```
Bench                       root, origin = footprint centre on ground
  Bench_Frame_L             pivot (-0.75, 0, 0)     12,820 tris
  Bench_Frame_R             pivot ( 0.75, 0, 0)     12,820 tris  (mirror of L, shares texels)
  Bench_SeatSlat_01..06     pivot = slat centre      1,512 tris each (incl. 2 carriage bolts)
  Bench_BackSlat_01..04     pivot = slat centre      1,376 tris each (incl. 2 carriage bolts)
  Bench_CenterBrace         pivot (0, 0.38, 0)       2,820 tris
  Bench_TieRod              pivot (0, 0.171, 0)      2,112 tris (rod, 2 washers, 2 nuts, 2 rod ends)
```

**Material `Bench_Atlas`** (metallic-roughness). It uses one material and one texture atlas for every part.
Factors are 1.0 and the values below come from the textures.

| Region | Base colour (sRGB) | Metallic | Roughness | Notes |
|---|---|---|---|---|
| Silver frame | #DCE1E9 → polished edges #EEF1F6, tarnish #5C6370 in crevices | 1.0 (0.85 where tarnished) | 0.17–0.45 (satin 0.21, polished edges lower, tarnish and pits higher) | sand-cast undulation and pits in the normal map |
| Bolts, tie rod | as frame | 1.0 | ~0.33 | |
| Weathered wood | #B1AA9C, latewood #887F72, worn edges #CDC6B7, grime #3E3C38 | 0.0 | 0.62–0.85 | growth rings (flat-sawn figure), raised latewood, fibre streaks, fine checks, grime where occluded |

---

## 3. The lamp

**Design.** The lamp is built from the ground up as follows:
- a stepped round plinth and a flared bell base with 16 concave flutes and torus beads;
- a tapered pole, 0.124 → 0.092 m diameter, with 12 flutes on its lower section and two moulded collars;
- a ladder (cross) bar with ball ends and a central boss;
- a flared capital with four C-scroll brackets;
- a four-sided lantern that widens towards the top (0.256 → 0.38 m), with square corner posts, pane
  retaining strips, four tapered glass panes, a socket and a frosted bulb;
- a concave pyramidal cap with a drip eave, four eave ball finials, a moulded crown and a ball-and-spike
  finial.

The total height is 3.566 m.

**Node hierarchy.**

```
Lamp                        root, origin = base centre on ground
  Lamp_Base                 11,112 tris
  Lamp_Pole                 pivot (0, 0.80, 0)     7,560 tris
  Lamp_LadderBar            pivot (0, 2.355, 0)    5,052 tris
  Lamp_Capital              pivot (0, 2.40, 0)     8,264 tris (capital + 4 scroll brackets)
  Lamp_Lantern_Frame        pivot (0, 2.705, 0)    6,856 tris
  Lamp_Lantern_Glass        pivot (0, 2.705, 0)      384 tris (4 panes, double-sided)
  Lamp_Bulb                 pivot (0, 2.868, 0)      840 tris
  Lamp_Cap                  pivot (0, 3.112, 0)    9,660 tris
  Lamp_Light                (0, 2.868, 0)  KHR_lights_punctual point light   <- animatable
```

**Materials.**

| Material | Values |
|---|---|
| `Lamp_Iron_Atlas` | Atlas (base, ORM and normal maps). Dark pewter-blue satin paint over cast iron: base #272D3B–#3A4254, metallic 0.32, roughness ≈0.40. Convex edges are worn back to bare metal (#AEB8CC, metallic 1, roughness ≈0.28), most on the lower base. Crevices show a faint rust bloom (#5B3E2E, roughness up to ≈0.7). Parts inside the lantern are matte and slightly sooty (roughness ≥0.72), because a bulb 10–20 cm away would otherwise produce hard glints. |
| `Lamp_Glass` | `KHR_materials_unlit`, `alphaMode: BLEND`, `doubleSided`. The RGBA texture holds warm #FFD9B4 tint, alpha 0.34–0.75, grime towards the frame, dust at the bottom, a few seeds, and the soft glow of the bulb behind the pane. It also has a 256² "antique wavy glass" normal map (scale 0.7), which renderers ignore for unlit materials. |
| `Lamp_Bulb_Emissive` | Base (1.0, 0.96, 0.88), roughness 0.45, emissive #FFF1CF × `KHR_materials_emissive_strength` 6.0. |

**Why the glass is unlit.** The point light sits 12–19 cm behind each pane. Any lit glass material, in
Three.js or elsewhere, receives about 40× the light the ground gets and blows out to white. An unlit pane
reads as warm, softly lit glass in every viewer.

**Light.** `Lamp_Light` uses `KHR_lights_punctual`:

| Property | Value |
|---|---|
| Type | `point` |
| Colour | linear (1.0, 0.72, 0.46), roughly 2700–3000 K, nudged towards the site's peach |
| Intensity | **40 cd** |
| Range | 14 m |
| Position | the bulb centre, (0, 2.868, 0) |

---

## 4. Textures

All bench and lamp maps (the ground's are in section 9) are embedded in the GLBs as `image/png`, with copies in `textures/`. The atlases use clamp
wrapping, trilinear filtering and 8–10 px dilated gutters so that mip levels don't bleed between charts.

| File | Size | Colour space | Content |
|---|---|---|---|
| `bench_baseColor_1024.png` | 1024² RGB | sRGB | albedo |
| `bench_occlusionRoughnessMetallic_1024.png` | 1024² RGB | linear | R = baked AO, G = roughness, B = metalness (glTF ORM packing; used for both `occlusionTexture` and `metallicRoughnessTexture`) |
| `bench_normal_1024.png` | 1024² RGB | linear | tangent-space normal (+Y up, matches the TANGENT attribute in the file) |
| `lamp_baseColor_1024.png` | 1024² RGB | sRGB | albedo |
| `lamp_occlusionRoughnessMetallic_1024.png` | 1024² RGB | linear | ORM, as for the bench |
| `lamp_normal_1024.png` | 1024² RGB | linear | tangent-space normal |
| `lamp_glass_baseColorAlpha_256.png` | 256² RGBA | sRGB | glass tint + alpha |
| `lamp_glass_normal_256.png` | 256² RGB | linear | wavy-glass normal |

**How they are made** (see `source/lib/bake.py`):
1. Every surface is generated with its own UV chart in metres, so texel density is uniform. Charts are
   shelf-packed into the atlas. Repeated parts share texels: the right bench frame mirrors the left, and the
   bolts, lantern posts, strips, brackets and ball ends are shared too.
2. Ambient occlusion is ray-marched against a voxelised copy of the model (8 mm voxels, 48
   cosine-weighted rays, plus ground-plane occlusion) on a quarter-resolution atlas.
3. Each texel's material is evaluated procedurally in 3D. Being 3D, it is seamless across charts. The
   evaluation uses the texel's position, normal, tangent frame, convexity (for edge wear and crevices) and
   baked AO.
4. Normal maps come from the 3D height gradient along the exact tangent frame written to the file.

---

## 5. Using the models in Three.js / React Three Fiber

The site doesn't use Three.js today. When it does, these settings suit the night look (r155+):

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

renderer.outputColorSpace = THREE.SRGBColorSpace;      // default in r152+
renderer.toneMapping = THREE.ACESFilmicToneMapping;    // or AgXToneMapping
renderer.toneMappingExposure = 1.0;                     // 0.8-1.4 for the night scene
// r155-r164: renderer.useLegacyLights = false (physically based light units; default from r165)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const gltf = await new GLTFLoader().loadAsync('/assets-3d/lamp/lamp.glb');
const lamp = gltf.scene;                 // root node "Lamp", pivot on the ground
lamp.traverse(o => {
  if (o.isMesh) {
    o.castShadow = !/Glass|Bulb/.test(o.name);
    o.receiveShadow = true;
    for (const k of ['map', 'normalMap', 'roughnessMap'])
      if (o.material[k]) o.material[k].anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
});
const light = lamp.getObjectByName('Lamp_Light').children.find(c => c.isLight);  // THREE.PointLight
```

- **Lights.** GLTFLoader turns `KHR_lights_punctual` into a `PointLight`: intensity in candela,
  `distance` = range, `decay` = 2.
  - 40 cd works with exposure ≈1 and a cool moon `DirectionalLight` (colour `#C7D8FF`, intensity 0.4–1.0)
    as the key. Scale the lamp by eye; 20–80 cd is a sensible range.
  - Point-light shadows cost 6 extra render passes. If you want them, use `light.castShadow = true`,
    `shadow.mapSize = 512`, `shadow.bias = -0.002`, and let the glass and bulb not cast shadows.
  - Moon light shadows: `mapSize 2048`, `bias -0.0005`, `normalBias 0.02`, with the shadow camera fitted
    tightly around the models.
- **Environment (important for the silver).** Metals look black without something to reflect. Use
  `PMREMGenerator.fromScene(new RoomEnvironment())` or a small navy gradient environment with a soft bright
  "sky" patch, at `scene.environmentIntensity` ≈ 0.3–0.6 (r163+), or `envMapIntensity` per material.
  `viewer/viewer.js` (function `sky()`) shows the gradient used in the renders.
- **Bloom.** For the lamp's halo, use `UnrealBloomPass` (threshold ≈ 0.9–1.0, strength 0.4–0.8, radius 0.4).
  The bulb's emissive strength (6) is what gets picked up. This replaces the CSS `.lamp-halo`.
- **Turning the lamp on and off** (all of these can be tweened):
  - set `light.intensity`;
  - set `bulb.material.emissiveIntensity`. GLTFLoader maps emissive strength into it, so lit is 6 and off is 0;
  - dim the unlit glass with `glass.material.color.setScalar(0.15)` or lower its `opacity`. Unlit glass
    ignores lights.
  - The names to look up are `Lamp_Bulb`, `Lamp_Lantern_Glass` and `Lamp_Light`. The CSS flicker
    (`lamp-flicker`) can drive the same three values.
- **Interaction.** For mouse or scroll rotation, turntables and entrance or exit animations, rotate or
  translate the root (`Bench` / `Lamp`): its pivot is on the ground. Exploded and assembly animations can
  move the child nodes along their own pivots (slats, frames, lantern parts, cap). For hover effects, use
  `emissive`, `envMapIntensity` or a rim/outline pass. All materials are standard
  `MeshStandardMaterial`s, except the glass, which is `MeshBasicMaterial`.
- **React Three Fiber.** `useGLTF('/assets-3d/bench/bench.glb')` works as-is. `gltfjsx` will produce typed
  JSX for the named nodes.
- **Placing them as in the hero.** The real-world scale is correct, so the lamp is 2.4× the bench's height,
  as in the CSS composition.

**Performance.** Together the models are about 95k triangles, 22 draw calls, 6 atlas textures and 2 small
glass textures. That is about 28 MB of GPU texture memory with mips, before compression. In the test viewer
(Apple M4, ANGLE/Metal), a full 1600×1000 frame takes about 7–14 ms. That frame includes 4× MSAA, a
2048² shadow pass, a contact pass, bloom and a forced GPU sync. The time is dominated by fill and
post-processing, not geometry.

---

## 6. Further optimisation (tools not available here)

- `npx @gltf-transform/cli optimize bench.glb bench.min.glb --compress meshopt --texture-compress ktx2`
  should give roughly 0.6–0.9 MB per model. Use UASTC for the normal maps and ETC1S for base and ORM.
  Draco is an alternative to meshopt. Register `MeshoptDecoder` and `KTX2Loader` on the GLTFLoader.
- Converting the PNGs to WebP or AVIF (`EXT_texture_webp`) would roughly halve the file size with no other
  changes.
- **LODs.** Generate them by lowering the PARAMETERS:
  - bench: `SECTION_PTS 20→12`, `PATH_SPACING 0.014→0.025`;
  - lamp: `ROUND_SEGS 48→24`, `FLUTE_SEGS 96→48`, `SQUARE_SEGS 48→32`.

  That gives about 40–50% of the triangles for distant views. A 512² atlas (`--atlas 512`) is fine below
  ~300 px on screen.
- `KHR_mesh_quantization` would cut vertex data by about 50%.

---

## 7. Validation performed

1. **`source/validate.py`**, run on both files: **PASS**. It re-reads each GLB and checks:
   - the header, magic, version, total length, and chunk order, types, lengths and padding;
   - buffer and bufferView ranges and 4-byte alignment, and accessor ranges and component alignment;
   - that POSITION `min`/`max` equal the data;
   - index bounds, unit normals, tangent `w = ±1`, and finite UVs;
   - that every mesh, material, texture, image, sampler, node, light and scene reference resolves;
   - that images are PNGs or JPEGs with a valid signature and header;
   - that every extension used is declared, and that the node graph has no cycles.

   It also does geometry QC per node:
   - **0 degenerate triangles**;
   - **0 triangles wound against their normals** (no flipped faces);
   - **0 open edges after welding** (no holes) on every node except the intentional single-sheet glass panes.

   Earlier versions failed these checks: there were folds in tight scroll curls and open tube ends. Both
   were fixed, and the check now passes.
2. **`source/render.py`** loads each GLB in the WebGL2 viewer (headless Chrome on hardware ANGLE/Metal).
   Results:
   - every file parses, uploads and renders, with **no GL errors and no console errors or warnings**;
   - 22 renders were taken, and every one was reviewed for silhouettes, proportions, edge highlights, shading
     seams, texture stretching, z-fighting and light leaks.

   The viewer's debug modes (normals, base colour, roughness, metalness, occlusion, UV checker) are in the
   drop-down at `viewer/index.html`.
3. **Three.js.** Three.js / GLTFLoader could not be run here: no npm or CDN access was permitted. Instead:
   - the files use only core glTF 2.0 features plus the three KHR extensions that GLTFLoader implements,
     none of which is required;
   - vertex attributes are non-interleaved FLOAT, indices are UNSIGNED_SHORT, textures are PNG, and there is
     one embedded buffer;
   - TANGENTs are supplied, so Three.js uses them rather than derivative tangents;
   - the bitangent convention (`B = cross(N, T) · w`) is the one the normal maps were baked against.

   A five-minute check in https://gltf-viewer.donmccurdy.com or the Khronos glTF-Validator is still
   recommended before integration.

---

## 8. Known limitations

- **Hand-written generator.** Everything was generated by a hand-written procedural modeller rather than
  sculpted in Blender or ZBrush and textured in Substance. A DCC pipeline would add:
  - true sub-millimetre casting detail;
  - hand-placed wear;
  - bevelled weld and joint blends where members meet. Here the members interpenetrate, and the joint is
    sold by AO and tarnish rather than modelled fillets.
- **Texture resolution.** The atlases are 1024² (2.2–2.8 mm per texel). That is sharp at hero-size display,
  but extreme close-ups, under about 30 cm, soften. Raise `ATLAS` to 2048 for roughly 4× the texture size.
- **Lamp atlas coverage.** The lamp atlas packs at 41% coverage, because its lathe charts are wide and
  wedge-shaped. A smarter packer would raise its texel density by about 1.5× at the same size.
- **Point light inside the lantern.** The point light has no shadowing and no "inside the lantern"
  exclusion. The posts' inner faces are matte so they don't glint, but in Three.js the cap's underside and
  the posts will be brightly lit (correctly, but strongly). Lower the intensity or enable shadows if needed.
- **Unlit glass.** The glass doesn't react to scene lighting. When the lamp is "off" it must be dimmed in
  code (see section 5).
- **Glass and sorting.** There is no `KHR_materials_transmission`, and the panes rely on alpha blending.
  Sorting is per object, which is fine here because the glass is one node.
- **Mirrored frames.** The bench's two side frames are exact mirrors and share texels, so their wear
  pattern is symmetric.
- **Benchmark scope.** Frame times were measured only in the headless viewer, not on mobile devices.

---

## 9. The ground (lunar surface)

`ground/ground.glb` (4.56 MB, base64 copy `ground/ground.glb.js` 6.1 MB) is the terrain for the shared hero
scene: one canvas, one camera, ground + bench + lamp. Rebuild with `python3 source/build.py ground` (about
40 s on 6 processes; `--atlas 1024` gives a quicker half-size preview). It also rewrites `ground.glb.js`.

It shows dark grey regolith with about 29,000 craters, from 4 m bowls down to pits of a few centimetres, plus
283 angular rocks. It replaced the earlier sand dunes, which are in git history.

### Camera contract

It is built for the rig in `js/props3d.js`: eye (0, 1.55, 11) → target (0, 1.0, −2), vertical FOV 26°, the
cursor swinging the eye by ±2.3 m in x and ±0.6 m in y (+16 % idle sway), and narrow screens stepping back up to
6 m. If those change, update `EYE`, `TARGET`, `FOV_Y`, `SWING` and `MAX_BACK` at the top of `ground.py` and
rebuild: ridge heights, texel density and the coverage check all follow from them.

| Layer | Where | Share of the view height at rest |
|---|---|---|
| Foreground | z 22 … 5 | under the bottom fade on desktop, visible on phones |
| Cratered plain | z 5 … −2.6, with the two level zones | ≈ 5–34 % |
| Brow | the plain rolls over at z ≈ −2.75, broken by crater rims | ≈ 34 % |
| Mid, far and horizon ridges | crests at z ≈ −14, −31, −56 | skyline 41–44 % |

- **Skyline.** Ridge crests are designed in screen space (`RIDGES`). The skyline is within 2 % of the screen
  height of where the dunes had it, so the page layout is unaffected.
- **Level zones** (`ZONES`): x −3.0…0.1, z 2.6…4.0 for the bench, and x 1.0…5.7, z 1.0…1.8 for the lamp's
  track. The mesh there is exactly flat (0.00°, 0 mm) at y = 0. Pits up to about 9 cm radius appear there in the
  texture only, so no foot can hang over a hole. If a prop moves outside its zone, move the zone and rebuild.
- **Coverage.** The build casts rays along the bottom and side edges of the view for aspects 0.6 to 3.4 at all
  nine extreme eye positions, pull-back included, and reports any gap. There are none.
- **Extent.** The mesh is a fan: columns are rays `x = s · W(z)`, `W(z) = √((11 − z)² + 16)`, z from −75 to +22,
  dense in the middle and coarse at the skirts.

### Nodes

All mesh nodes have identity transforms. There are 4 draw calls, 101,269 triangles and 60,308 vertices.

```
Ground                root; extras: camera rig, level zones, spots, baked moon direction
  Ground_Near         z 22 .. -6     59,696 tris   the plain, brow and foreground
  Ground_Mid          z -6 .. -22    14,560 tris   mid ridge
  Ground_Far          z -22 .. -75   17,472 tris   far + horizon ridges
  Ground_Stones       283 rocks       9,541 tris   faceted blocks, chipped where large enough to show it
  Bench_Spot (-1.7, 0, 3.3)          Lamp_Spot (4.0, 0, 1.4)
  Bench_Spot_Mobile (-1.3, 0, 3.3)   Lamp_Spot_Mobile (1.6, 0, 1.4)
```

`Ground_Grass` and `Ground_Footprints` no longer exist. Near, Mid and Far share their boundary rows exactly, so
there are no cracks.

### Materials, textures and vertex data

| Material | Used by | Setup |
|---|---|---|
| `Ground_Regolith` | Near, Mid, Far | metallic 0, roughness 1.0, `baseColorTexture` + `normalTexture`, sampler CLAMP. No COLOR_0 |
| `Ground_Rock` | Stones | metallic 0, roughness 0.92, colour from COLOR_0; no texture, UV or tangent |

| File | Content |
|---|---|
| `ground_moon_baseColor_2048x1536.jpg` (sRGB) | regolith albedo × baked moon shadow × sky occlusion, with ejecta, patches and grain |
| `ground_moon_normal_2048x1536.jpg` (linear, 4:4:4) | everything finer than the mesh: small craters, clods, grain (+Y = image up) |

- **One texture for the whole terrain, nothing tiles.** The UVs are the fan grid itself: u follows the view
  angle and v follows depth, with rows packed where the camera looks (`TEX_V`). A texel is about 5 mm wide at the
  bench, and texel size grows with distance as the screen does.
- **Baked shadow.** The moon shadow map covers only the props, so crater and rock shadows are baked, with a soft
  penumbra, along the site's moon direction. They are cast from about 28° rather than the light's true 38°, which
  makes them a little longer and lets bowls read at grazing angles. If `MOON` changes in `props3d.js`, change it in
  `ground.py` too. Do **not** draw the terrain into a real-time shadow map, or its shadows double.
- **Normal map frame.** The map is baked against the exact normals the rasteriser interpolates over the mesh, so
  mesh and texture add up to one surface.
- **JPEG.** The textures are full of grain, which PNG stores at several times the size. JPEG is core glTF 2.0;
  `source/lib/jpeg.py` is a small baseline encoder.
- **Compact UVs.** TEXCOORD_0 is normalized `UNSIGNED_SHORT` (core glTF).

### Main controls

- `ground.py`: `HERO` (hand-placed craters: position, radius, age 0 fresh to 1 worn, options), `CRATER_C` (density
  of the random power-law population), `HERO_ROCKS`, `OCTAVES` and `CLODS` (regolith texture), `RIDGES`.
- `build_ground.py`: `ALBEDO` (overall brightness), `SHADOW_FLOOR`, `SUN_ELEV`, `AO_POW`, `CAVITY`, `QUALITY` (JPEG).

### Renderer settings

- Works with the site's existing look. **`lampK` 1.1** (was 1.7, tuned for pale sand) is recommended: it keeps the
  pool of lamplight from turning the grey regolith beige.
- With `lampK` 1.1, open ground renders at about #5F6677 to #62636E, the lamplit patch at about #958F92, and the
  ground inside prop shadows at about #424450.
- Prop sinks of 1.4 cm (bench) and 2 cm (lamp) are right for this ground.
- Keep anisotropic filtering at ×8; the camera grazes the ground at 5–15°.
- Frame time in the site renderer (2160×1242, Apple M4, forced GPU finish) is about 9.8 ms, against 9.6 ms with
  the old dunes: no measurable change.

### Renders (`renders/`)

| File | What it shows |
|---|---|
| `hero_site_desktop_1440x900.jpg`, `hero_site_swing_1440x900.jpg`, `hero_site_mobile_375x812.jpg` | the real site page (with `lampK` 1.1) at rest, cursor at the top left, and on a phone |
| `ground_hero_rest.jpg`, `ground_overview.jpg` | ground only: hero camera, and from above |
| `ground_detail_fresh_crater.jpg`, `ground_detail_regolith.jpg`, `ground_detail_central_peak.jpg` | close-ups |
| `hero_desktop_2.4x1.jpg`, `hero_parallax_*_3.4x1.jpg`, `hero_mobile_0.7x1.jpg` | test viewer: rest, extreme swing, phone |
| `hero_bench_feet_on_regolith.jpg`, `hero_lamp_base_on_regolith.jpg` | contact close-ups |

### Validation

`source/validate.py` passes on all three GLBs. For the ground it also accepts JPEG images and normalized UVs. There
are 0 degenerate and 0 flipped triangles. The open edges are the terrain border and the buried undersides of the
rocks, both by design. The build prints zone slopes, the skyline heights and the coverage check.

### Limitations

- **Hero-camera only.** Texels are laid out for the hero view. Seen from the side or from far above, detail
  stretches along the depth axis, and the skirts beyond ±45° are coarse.
- **Steep crater walls** facing the camera show slight vertical softness, because a wall gets few texture rows.
- **Baked light.** Crater shadows do not react if the moon moves, and they also dim the lamp's light a little.
- **Small craters are texture only.** Those under roughly 10–15 cm radius (larger far away) have no geometry, so
  they don't break outlines or shift with parallax.
- **Hidden ridges.** With the cursor at the bottom of the screen the eye drops low enough that the brow hides most
  of the far ridges, as it did with the dunes.
- **Rocks are untextured.** They look right at hero size but plain in extreme close-up.
