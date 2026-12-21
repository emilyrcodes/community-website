# Bench, Lamp & Ground: real-time 3D assets

These are production assets for the Sunnyvale Wellbeing Hub hero scene: a **silver park bench**, a
**Victorian street lamp** and the **moonlit sand-dune ground** they stand on (section 9). They are the high-fidelity successors to the flat CSS stand-ins in `index.html`
(`.prop-bench`, `.prop-lamp`) and keep their design language: silver scrolled frames, pale slats, a dark
pewter lamp with a warm peach glow, all on the site's moonlit navy.

Nothing outside this folder was changed by the asset work; the site integration lives in `js/props3d.js`.

```
assets-3d/
  bench/bench.glb            final bench (glTF 2.0 binary, textures embedded)
  lamp/lamp.glb              final lamp  (glTF 2.0 binary, textures embedded, KHR light)
  ground/ground.glb          dune terrain + stones, grass, footprints, prop spots (section 9)
  */*.glb.js                 base64 copies for pages opened from file:// (source/embed.py)
  textures/                  copies of every embedded texture (PNG)
  source/                    editable "source project": parametric generators + tools
    build.py                 rebuild GLBs + textures + .glb.js   (python3 source/build.py [bench|lamp|ground])
    bench.py, lamp.py        geometry + materials, PARAMETERS block at the top of each
    ground.py                terrain layout (screen-space ridge design), colour, details
    build_bench.py, build_lamp.py, build_ground.py   bake + glTF assembly per model
    embed.py                 writes the *.glb.js file:// copies
    validate.py              glTF/GLB conformance + geometry QC     (python3 source/validate.py)
    render.py                headless Chrome renders + load test    (python3 source/render.py)
    lib/                     geo, mesh (lathe/sweep), noise, bake (atlas + AO), png, gltf writer
  viewer/                    self-contained WebGL2 glTF test viewer (no libraries)
  renders/                   preview renders (JPEG) + viewer_report.json
```

Everything was authored from scratch with the Python 3.9 standard library: no Blender, no downloaded
textures, scans or HDRIs. A full rebuild takes about 45 s on 10 cores.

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

All maps are embedded in the GLBs as `image/png`, with copies in `textures/`. The atlases use clamp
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
   - that images are PNGs with valid signature and header;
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

## 9. The ground (moonlit sand dunes)

`ground/ground.glb` (2.81 MB, base64 copy `ground/ground.glb.js` 3.75 MB) is the terrain for the shared hero
scene: one canvas, one camera, ground + bench + lamp. Rebuild with `python3 source/build.py ground` (about
35 s; it also rewrites `ground.glb.js`).

### Layout and camera contract

It is designed for the site's hero rig: eye (0, 1.55, 11) → target (0, 1.0, −2), vertical FOV 30°, with
cursor parallax of eye.x ±1.4 m and eye.y ±0.35 m. Units are metres, +Y is up, and the camera looks
toward −Z.

| Layer | Where | Screen height at rest (from the bottom) |
|---|---|---|
| Foreground lip | crest z ≈ 5.8–6.8, height 0.21–0.36 m (lowest in the centre, so it never hides the props on mobile) | ≈ 8–14 % |
| Props band | x ∈ [−7, 7], z ∈ [−1.5, 3.5], height within ±5 cm, **max slope 3.3°** (measured on the triangles); level pads (r 1.5 m, blending out by 3.2 m) around all four prop spots | ≈ 14–34 % |
| Brow | the band rolls over at z ≈ −2.4 and falls away | ≈ 34 % |
| Mid ridge | crest z ≈ −14 (meandering ±4.6 m) | ≈ 37 % ± 2 |
| Far ridge | crest z ≈ −31 | ≈ 40 % ± 2.5 |
| Horizon ridge | crest z ≈ −56; its far side falls away, so it is the silhouette against the sky | ≈ 43 % ± 2 |

The silhouette top, measured by ray-marching the rest camera at five screen columns (2.8:1), sits at
41–45 % of canvas height. The ridge crest heights are designed **in screen space** (`ground.py`, `RIDGES`):
a target fraction of canvas height is converted to a world height at that depth. This keeps the layering
when parameters change, and the near and far ridges separate cleanly as the eye moves.

**Coverage.** The build ray-casts every frame edge (bottom edge and the lower 30 % of both side edges) for
aspect 2.4, 2.8 and 3.2 and all nine eye offsets (±1.4 / ±0.35). Every ray hits terrain inside the mesh:
no gaps.

**Mobile.** The mobile layout (portrait ~0.8) pulls the eye back along the view line to about
(0, 1.72, 15); the mesh extends to z = +22, so the eye can go back to about z ≈ 20 before the bottom
edge would show a gap.

**Extent.** The mesh is a fan, not a rectangle:
- z runs from −75 to +22;
- columns follow rays `x = s · W(z)`, with `W(z) = √((11 − z)² + 16)`;
- the angular spacing is 0.56° within ±42° (the hero frustum), with coarse skirts out to ±64°, so x reaches
  ±26 m at the props band and ±176 m at the back.

Views far outside the hero frustum show the coarse skirts and the fan edge; see the limitations below.

### Node hierarchy

All mesh nodes have identity transforms, so their vertices are in world coordinates. The root has no
transform.

```
Ground                      root; extras: camera rig, props band, spots, ripple tile, clip planes
  Ground_Near               z 22 .. -6.5    28,552 tris  14,529 verts   lip, props band, brow
  Ground_Mid                z -6.5 .. -24   11,288 tris   5,845 verts   mid ridge
  Ground_Far                z -24 .. -75    16,932 tris   8,684 verts   far + horizon ridges
  Ground_Stones             12 half-buried stones, 3,840 tris
  Ground_Grass              10 dune-grass tufts (208 blades, real geometry), 1,456 tris
  Ground_Footprints         19 faint prints leading over the lip to the desktop bench, 2,736 tris
  Bench_Spot                (-4.6, -0.0509, 1.2)     empty nodes: ground height of the mesh
  Lamp_Spot                 ( 4.8,  0.0252, 0.2)     at the props' footprint centres
  Bench_Spot_Mobile         (-1.6,  0.0116, 2.5)
  Lamp_Spot_Mobile          ( 1.8,  0.0366, 1.5)
```

- **Total:** 64,804 triangles and 34,603 vertices (budget ≤ ~80k triangles, ≤ ~3 MB).
- **Shared rows.** Near, Mid and Far share their boundary rows: positions, normals, colours and UVs are
  identical, so there are no cracks. Each part can be culled on its own.
- **Diagonals.** Each grid quad uses whichever diagonal best matches the true surface, which keeps ridges
  crisp.
- **Spot heights.** The spot heights are read from the *triangulated* surface, so they equal what a
  raycast against the GLB returns.

### Materials and vertex data

| Material | Used by | Setup |
|---|---|---|
| `Ground_Sand` | Near, Mid, Far, Footprints | metallic 0, roughness 0.93, `baseColorTexture` + `normalTexture` (scale 1.0), sampler **REPEAT**, trilinear; **COLOR_0** carries the sand colour |
| `Ground_Stone` | Stones | metallic 0, roughness 0.74; colour from COLOR_0 (dark warm grey with a sand dusting on top faces) |
| `Ground_Grass` | Grass | metallic 0, roughness 0.68, **doubleSided**; colour from COLOR_0 (dark stem to dry straw) |

All three materials are OPAQUE: **no MASK and no BLEND** anywhere. The grass is thin geometry.

**COLOR_0:**
- **Format:** `UNSIGNED_BYTE`, `normalized: true`, `VEC4`, linear RGB with alpha 255. Bind it as
  `vertexAttribPointer(loc, 4, gl.UNSIGNED_BYTE, true, 0, 0)`. Per glTF it **multiplies** baseColorFactor ×
  baseColorTexture. In Three.js, GLTFLoader turns on `vertexColors` automatically.
- **What it encodes:** sand albedo ≈ linear (0.60, 0.50, 0.33), with:
  - broad patches and wind streaks (±8 %);
  - a crest highlight;
  - a crest-to-trough gradient on every dune layer. Its band is sized as a fixed share of the sliver the hero
    camera sees of each layer (`0.02 × distance`), so each ridge is lit at its crest and shades into its foot,
    as the SVG layers did;
  - a slightly darker trough behind the lip;
  - baked horizon-based sky visibility (16 directions, 28 m, from a 0.3 m height raster).

  This is the only "paint". The navy in shadows comes from your lighting. COLOR_0 also darkens direct light,
  so treat it as albedo × cavity.

**Other attributes:**
- **Terrain and footprints:** POSITION, NORMAL, TANGENT (glTF convention, w = ±1, matching the normal map),
  TEXCOORD_0 and COLOR_0.
- **Stones and grass:** POSITION, NORMAL and COLOR_0 only. They have no textures, UVs or tangents, so the
  normal-map path must be skipped when TANGENT is missing (the site shader already gates it on `uHasTan`).

**Texture coordinates:**
- `TEXCOORD_0` = world (x, z) / **3.0 m**, plus a gentle warp (≤ 1 m over tens of metres), so the ripples
  bend with the dunes instead of running in ruler-straight rows;
- one UV unit is one texture repeat;
- there is no KHR_texture_transform.

### Textures

Both tile seamlessly; copies are in `textures/`.

| File | Size | Colour space | Content |
|---|---|---|---|
| `ground_sand_normal_1024.png` | 1024² RGB, 618 KB | linear | wind ripples at about 10.8 cm wavelength (21 × 18 cycles per tile), asymmetric profile (70 % gentle stoss, 30 % steep lee), crest amplitude 4.6 mm, meandering crests with amplitude breaks, a weak older cross-set, faint grain. 2.9 mm per texel. +Y = image up (OpenGL / glTF convention) |
| `ground_sand_baseColor_512.png` | 512² RGB, 203 KB | sRGB | near-white detail (≈ 0.86–1.0): heavy minerals darken the ripple troughs, plus grain speckle. It lines up with the normal map |

Use anisotropic filtering (×8) on the sand textures. The camera grazes the ground at 5–15°, and without it
the ripples blur out about 4 m from the camera.

### Recommended renderer settings (shared scene)

- **Clip planes.** near 0.1, **far ≥ 120 m**. The farthest visible ground is about 90 m from the eye; the
  old near 0.05 / far 60 cuts off the far ridges.
- **Moon shadow map.** Fit it to the **props**, not the scene bounds. The ground spans 350 m, and fitting
  to the scene would make the shadow texels decimetres wide. In the test viewer:
  - the ortho box is sized from the bench + lamp bounds plus 3 m;
  - all opaque draws, the terrain included, render into it, so the terrain receives props' shadows and
    shadows itself;
  - fragments outside the box are unshadowed.
- **Contact occlusion.** The bottom-up contact pass must exclude the ground, and the receiver must measure
  clearance relative to its own height:

  ```glsl
  float h = texture(tCont, uv).r - vPos.y;
  ```

  Fit the contact box around the props; the viewer uses 1024² over about 11 m (≈ 1 cm texels). This is
  what makes the feet read as standing *in* the sand rather than floating.
- **Sinking the props.**
  - Lamp: about 2.5 cm (its plinth is flat).
  - Bench: about **1.2 cm**. At 2.5 cm its front toe scrolls disappear into the sand and leave a dark
    "hole" dot.
  - Use the `*_Spot` node height, or your raycast; both agree.
- **Lighting.** The hero look `{moonI 1.7, rimI 0.7, env 1.0, exposure 1.27, bloom 0.4, lampK 1.6}` with
  moon dir normalize(−0.55, 0.62, 0.56) gives, at the rest camera:
  - flat sand ≈ #ADA99F–#B5B1A7;
  - lit ridge crests ≈ #BDB8AC–#C0BBAF;
  - the feet of the dune layers falling toward navy grey.

  Your bottom-edge and distance fades to #091731 then take the far layers further toward navy. No fog is
  baked.
- **Footprints.** They are overlay patches 4 mm above the sand; the dent is carried by bent normals and a
  slightly darker COLOR_0. They lead to the **desktop** bench spot, so hide `Ground_Footprints` in the mobile
  layout.
- **Performance.** In the test viewer the whole hero frame (ground + bench + lamp, MSAA, shadow, contact
  pass, bloom) takes about 9 ms at 1680×600 and about 11 ms at 800×1000 on Apple M4 / ANGLE Metal. The
  ground adds 6 draw calls.

### Renders (`renders/`)

| File | What it shows |
|---|---|
| `ground_hero_rest.jpg` | the ground alone from the rest camera, 2.8:1 |
| `ground_overview.jpg` | high oblique overview of the whole dune field |
| `ground_detail_sand.jpg`, `ground_detail_brow.jpg`, `ground_detail_left_edge.jpg` | ripples, stones, grass, the brow and the left shoulder |
| `hero_desktop_2.8x1.jpg` | ground + bench + lamp at the desktop spots, rest camera |
| `hero_parallax_left_up_3.2x1.jpg`, `hero_parallax_right_down_3.2x1.jpg` | extreme parallax at 3.2:1: no gaps |
| `hero_mobile_0.8x1.jpg` | mobile spots, camera pulled back to (0, 1.72, 15) |
| `hero_bench_feet_in_sand.jpg`, `hero_lamp_base_in_sand.jpg` | contact close-ups |

The hero composites use a light viewer-only distance haze (`viewer.set({haze})`) to suggest the site's
far fade; the ground-only renders have none. Open `viewer/index.html?scene=hero` over HTTP; moving the
cursor drives the same parallax as the site.

### Validation

`source/validate.py` passes on `ground.glb`. Beyond the checks in section 7, it now also checks:
- COLOR_0 type and normalisation (and [0, 1] range for float colours);
- alphaMode and alphaCutoff;
- sampler wrap and filter enums.

The ground has 0 degenerate and 0 flipped triangles; its only open edges are the terrain border, the grass
blades and the footprint patch borders, all by design. The build also prints the props-band maximum slope,
the lip heights, the silhouette heights and the coverage check described above.

### Limitations

- **Hero-camera only.** It is a hero-camera set, not a walkable world. Outside the ±42° fan the columns are
  coarse, so ridges look faceted there, and the fan edge is visible from far off-axis cameras. Both are
  verified out of frame for the site rig (aspect ≤ 3.2, eye ±1.4 / ±0.35) and the mobile pull-back.
- **Layer gradient is in COLOR_0.** The crest-to-trough gradient is baked into the vertex colour, so it is
  tuned to the rest camera and to dunes seen as slivers. From above (overview) the dune feet look
  "painted" darker than lighting alone would make them.
- **No sand drifts at the feet.** There are no sand drifts against the bench or lamp feet, because the props
  move between the desktop and mobile spots. Contact comes from sinking, shadows and the contact pass.
- **Footprints don't cut the terrain.** They are faked with normals: they read from a few metres away, but
  not as real holes in an extreme close-up, and the ripple normal map continues through them.
- **Normal map stops working far out.** Beyond about 15 m the normal map is below pixel size and
  mip-averages to flat; distant dunes rely on geometry and COLOR_0.
