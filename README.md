# Our New Year Island

A private browser-based New Year island, made for **Shubhiii**, from **shubham**.

Realistic Rocketbox characters; a warm sunset town; boat, balloon, bench-letter and dance activities; local photo capture/gallery; an original instrumental; and a clock-led midnight celebration. No voice message, commercial song, external personal-photo service or account is included.

## Play locally

Requirements: a current browser with WebGL, and Node.js for the local development server.

```sh
npm install
npm run dev
```

Open the URL Vite prints (normally **http://localhost:5173**). For your phone, use the PC's HTTPS development tunnel or host the production site. The camera records the rendered 3D scene, not your device's physical camera; it requests no camera or microphone permission. Raw `file://` URLs are unsupported: models and JSON require HTTP(S). A secure HTTPS host is recommended for sharing and best browser compatibility.

Guest clicks/taps are required before original Web Audio music can begin; the game handles browser audio-policy rejection without blocking play.

### Production

```sh
npm run build
npm run preview
```

Upload **`dist/`** to a static HTTPS host such as Netlify/Vercel or a GitHub Pages project site. `vite.config.js` uses relative asset URLs for subdirectory hosting. Do not overwrite the copied `models/`, `photos/` or the included third-party notices. No server-side application or build secret is necessary.

`dist` is generated; it is intentionally not committed to this non-git supplied workspace. The production host is not deployed automatically.

### Play together, live (two phones)

The game includes a small **Socket.IO** live mode so Shubham and Shubhiii can play together in real time — moving on the same island, chatting for real and sending reactions.

- **Development:** `npm run dev` mounts the live server on Vite's own port (5173), so live play works straight away.
- **Production:** `npm run build`, then `npm start` (serves `dist/` and Socket.IO from one server on port 8080, or `PORT=...`). Open the printed link on both phones; both phones must reach the same server address.
- On one phone tap **♥** in the header (*Saath khelo*) → **Room banao** → share the 4-character code or the **Link copy karo** link. On the other phone open that link (or type the code and press **Join**).
- Each person gets their own character (Shubhiii / Shubham); the partner's character is driven live by their phone — position, walking/running/jumping pose, chat messages, typing dots and reactions.
- Open **Chat** to talk for real: messages travel through Socket.IO with a typing indicator and unread badge. The scripted companion replies are used only when playing solo.
- A static-only host (Netlify/Vercel/GitHub Pages) cannot run Socket.IO. Host the `npm start` server (any Node host that supports WebSockets) for live mode; solo play keeps working on a static host.

## How to play

| Action | Desktop | Mobile |
|---|---|---|
| Move | WASD / arrow keys | Left joystick |
| Camera | Drag scene | Drag right side of scene |
| Zoom | Mouse wheel | Pinch gesture |
| Interact / sit / ride | E or on-screen action | Contextual action button |
| Jump | Space | Jump button |
| Photo | C or camera button | Camera button |
| Return / cancel an action | Escape | Exit / cross button |
| First-/third-person and Boy/Girl selection | POV button; switch character in Settings | Same |
| Balloon flight | Hold **W/A/S/D** or arrow keys for forward/back and left/right; **R** rises, **Q** lowers; or hold the six on-screen buttons | Hold **Aage/Peeche**, **Left/Right**, **Upar/Neeche** buttons |

The minimap offers **quick travel** between activity spots. Destination travel moves to the location, but boarding/sitting is deliberately a second action. During boat/balloon travel, only the appropriate driving controls are accepted; Return/Dock/Land safely restores walking/camera. Boarding the balloon keeps it on the ground until you hold a flight control—there is no automatic takeoff or drift. Letting go stops the balloon; a quick tap gives one small step. **Land here** gently descends and puts both characters back beside it.

You can choose Boy or Shubhiii and switch first-/third-person views on one device. The other character follows and joins activities. Solo play is local; for real-time two-phone play use the **♥ Saath khelo** live room over Socket.IO (see *Play together, live* above).

## Personalize it

### Names

Current approved names are in **`public/island-config.json`**. Change this file to update girlfriend `girlfriend`, sender `signature`, game `title`, and the short opening `intro`. No preview values are read from personal folders or the host computer's user account.

### Letter

Edit the JSON at **`letter.json`** without changing game code. Each item has `text` and optional `pauseMs` (0–10000); `typingMs` controls the letter-by-letter reveal. `signature`, `signOff`, and optional `englishLines` are supported.

### Couple photos for midnight

Put your own local files in `public/photos/`, optimized to JPEG/WebP and roughly 1600 px or less on the long edge. Then edit `public/photos/manifest.json`:

```json
[
  { "src": "/photos/us-01.webp", "alt": "Our first New Year together" },
  { "src": "/photos/us-02.webp", "alt": "A sunset walk" }
]
```

Use **9–12 unique local images**. Paths may be `./photos/…` (recommended for subdirectory hosting) or `/photos/…`. Keep only images you have permission to include. Run `npm run build` again after adding personalized media before deployment.

An empty manifest uses nine **original, clearly labelled placeholder phrases**, not somebody else's stock personal photos. The heart sequence is based on the requested parametric heart curve. Captured screenshots in the private in-game Gallery are deliberately **not** added to the heart sequence automatically: private gameplay capture is separate from your curated couple-photo manifest.

All local media stays in this browser/device and the chosen production website. There is no search or automatic discovery of photos elsewhere on the computer, and no personal-media upload API.

## Photo capture and local gallery

Camera mode offers orbit/move/vertical framing and a shutter. After rendering, the game captures a PNG **Blob** immediately. A download attempt is made even if game-local saving fails. Gallery photos use IndexedDB records with local object URLs: only the blob bytes and metadata are stored, not a remote URL or a base64-filled localStorage.

- Gallery persists across reloads if the browser permits storage.
- Camera PNG download is initiated for each approved shutter action.
- Snapshots over **5 MiB** are not retained after reopening the gallery; use a smaller graphics/framing size for lasting captures.
- Gallery keeps at most **96** captures, removing the oldest by capture metadata/order.
- Quota/private mode failure is explained and does not erase earlier photographs.
- Use the confirmed **Reset my little world** action to clear game progress and local photo records.
- Safari/iOS memory pressure and OS download policies may restrict exports; test on the intended device.

## Settings and save

Music, sound-effects volume, quality, camera sensitivity, joystick size, POV and progress have safe local defaults. Reduced-motion preference reduces camera/particle motion. Active activities are not blindly restored from a saved position; resume takes a safe roam location instead.

The clock itself uses the device's clock, with **Asia/Kolkata** calendar fields (not the browser's displayed timezone or local UTC offset). UTC tests include the exact 2027 New Year transition. The last 60 seconds of 31 December are explicit; on returning/loading on 1 January, the celebration is offered through the clock state rather than waiting for an exact 00:00:00 frame.

Use **Preview our midnight** in Settings to rehearse early. Preview never marks the real celebration as seen. Actual fireworks and heart photos can be returned from, or skipped using Escape.

## Verification

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Tests cover pure world geometry, actual clock/letter/balloon/boat timing helpers, corrupt save recovery, local IndexedDB persistence and real browser entry/roam/camera/midnight checks. Photo position, orientation, animation settling and camera framing are asserted separately: a nonzero clip/photo count alone is not treated as visual validation.

### Procedural HDRI sky and image-based lighting (IBL)

`src/environment.js` drives both the visible sky and all PBR reflections from one analytic sunset shader — no large external HDR download:

- **Shared sky shader:** sunset-to-zenith gradient, warm horizon band around the sun, wide + tight sun halo, and a four-octave value-noise **sunset cloud layer** (warm orange near the sun, dusky pink/purple away, fading toward midnight). The visible dome and the baked environment use the same GLSL.
- **PMREM environment probe:** at startup the same sky (plus a hot HDR sun core `ENV_MAP` term and a ground-bounce lower hemisphere) is rendered through `THREE.PMREMGenerator.fromScene()` into a prefiltered CubeUV environment map (`96³` low / `128³` high cube face budget) assigned to `scene.environment`. Every `MeshStandardMaterial` — island props, gold/metal trims, lamp posts, boat rails, and the skinned Rocketbox characters — now gets sky-tinted ambient irradiance and roughness-aware reflections.
- **Light balance:** hemisphere fill is reduced because the probe now supplies ambient light; the directional key still casts the long soft shadows. **IBL intensity** stays on at every time of day (`environmentIntensity(night) = 0.62 + (1 - night) × 0.62` → ~0.97 at dusk, ~0.66 at midnight).
- **Water sky reflection:** the ocean shader adds a Fresnel-weighted reflection of the same sunset sky palette plus a soft sun glint, so the sea visibly mirrors the sky.
- If WebGL2/PMREM is unavailable the probe is skipped and hemisphere lighting carries the scene (no crash).

`window.__island.getState().ibl` reports `{ enabled, source, size, intensity, night, prefiltered }`. Verify with `node scripts/verify-ibl.mjs` while the server is running: it captures desktop low/high + mobile screenshots, a tilted sky-facing shot, and pixel-diffs them against the pre-IBL AO screenshots.

### Fractal trees and alpha-masked leaf cards

The island's trees are no longer two stacked icosahedrons — `src/trees.js` grows real branching trees on both mobile and desktop:

- **Recursive fractal branching:** each variant starts from a leaning trunk, splits into 3 limbs, then 2 children per limb for three levels (`depth 3`) with limb length × 0.7, radius × 0.6 and a deterministic golden-angle azimuth jitter. Every limb is a tapered, open-ended cylinder; all segments of a prototype are merged into one `BufferGeometry`.
- **Instanced forest:** 4 seeded variants are built once and stamped over the same 66 island tree placements with 2 draw calls per variant (branches + leaves = 8 draws total instead of 3 shared meshes before, still instanced). Bark reuses the `wood` procedural PBR pattern.
- **Alpha-masked leaves:** each tree emits clustered leaf anchors near its tips, rendered as instanced quads textured with a procedurally painted 256² leaf-cluster canvas. The quad uses `alphaTest 0.42` (cutout, not transparency sorting), `DoubleSide`, and a matching `MeshDepthMaterial` with the same map + alphaTest so the cut-out leaf shape casts the shadow instead of a solid square. Transparent corners (verified by the pure `leafAlphaAt` / `leafCoverage` helpers) keep the silhouette irregular.
- `window.__island.getState().trees` (also `instancing.trees`) reports `{ variants, trees, branches, leaves, leafTexture }`. Verify with `node scripts/verify-trees.mjs` while the server is running (desktop low/high, mobile low, alpha-mask material checks, and a pixel diff against the previous icosahedron-crown release; report in `test-results/trees-verification.json`).
- **Measured (Chromium software rendering, spawn view):** 66 trees across 4 variants, 88 branch segments, **3827 instanced leaf cards** (low and high share the same prototypes); versus the previous icosahedron crowns **4.6% pixels changed (desktop low) / 5.0% (desktop high)**, mean absolute luminance diff 3.64 / 2.78; scene draws 204 (low and high) and 192 on mobile; leaf cutout `alphaTest 0.42` with depth mask; zero page errors. Screenshots `test-results/screenshots/trees-desktop-low.png`, `trees-desktop-high.png`, `trees-mobile-low.png`.

### Inverse kinematics (foot planting + look-at)

`src/ik.js` solves the characters' Rocketbox skeleton after every animation update, and `src/ground.js` provides the analytic walkable-surface height it aims at.

- **Foot planting (analytic two-bone leg IK):** each leg (`Bip01_L/R_Thigh → Calf → Foot`) is solved in world space so the ankle reaches `groundHeightAt(x, z) + rest ankle clearance` (the clearance is measured once per actor from the load-time rest pose). The island's walkable surfaces sit above the rig origin — approach road 0.08 m, town road 0.083 m, plaza 0.105 m, dock deck 0.24 m — so animated feet previously sank into roads and planks; now they are lifted up to `FOOT_IK.maxLift` (0.26 m) with the knee keeping its animated bend plane. Feet already lifted by the walk cycle are above the target and never dragged down, wading/swimming and ride poses are skipped, and `weight` ramps with the lift so transitions stay smooth.
- **Ground query (`groundHeightAt`):** mirror of the island discs — dock 0.24, plaza 0.105, town road 0.083, approach road 0.08, ring road 0.073, lawn 0.035, beach −0.11, shallows −0.34 (where wading lowers the rig). No raycasts needed.
- **Look-at (aim IK):** while standing still, neck (`Bip01_Neck`, 42 %) and head (`Bip01_Head`, 58 %) turn toward the partner's head with a clamped, eased aim (yaw ±31.5°, pitch ±17°, 14 m range, 3.2 / 5.5 s⁻¹ fade in/out), applied as world-space deltas on top of the animated pose. Walk/run/jump/swim and rides withdraw the glance.
- **Frame-local by design:** both the clips (idle/walk animate thigh, calf, foot, neck and head quaternions) and IK write the same bone quaternions after each `mixer.update()`, so corrections never accumulate; nothing is allocated per frame (shared scratch vectors).
- **A/B switch + diagnostics:** `?ik=off` or `window.__islandDebug.setIK(false)` disables both solvers without reloading; `window.__island.getState().ik` reports `{ enabled, frames, maxLift, actors: { girl|boy: { legs, hasLookBones, clearance, lift, feetCorrected, lookAt } } }`. Verify with `node scripts/verify-ik.mjs` while the server is running (spawn view on/off, zoomed close-up, dock-deck teleport, desktop high, mobile low, `?ik=off`; report in `test-results/ik-verification.json`).
- **Measured (Chromium software rendering, 1024×640, low, spawn view = approach road 0.08 m):** both actors loaded 2 leg chains + neck/head bones (rest ankle clearance girl 0.095 m, boy 0.102 m); on the road foot planting lifts feet **0.073–0.077 m** and look-at settles to **0.93–0.99**; on the dock deck (0.24 m) lifts reach **0.237–0.244 m** (clamped at 0.26 m); same-run IK off vs on changes **8.0–10.6% of spawn-view pixels** and **20.1% of the dock character crop** (mean abs luminance diff 4.38–4.99 spawn, 12.71 dock crop), zoomed close-up **2.4%**; `?ik=off` boots with `enabled:false`, lift/lookAt 0; desktop high and mobile low active with zero page errors. Screenshots `test-results/screenshots/ik-on.png`, `ik-off.png`, `ik-close-on.png`, `ik-close-off.png`, `ik-dock-on.png`, `ik-dock-off.png`, `ik-mobile-low.png`; report `test-results/ik-verification.json`.

### High-poly detailed geometry

The island's structures are no longer plain boxes: `src/instancing.js` adds two shared detail primitives and `src/island.js` builds a full architectural detail layer on top of them.

- **Chamfered box (`UNIT_GEOMETRY.chamferBox`, `createChamferBoxGeometry`):** a closed 44-triangle bevelled unit cube (6 inset faces + 12 edge chamfers + 8 corner planes, flat face normals, outward winding). Chamfers catch the key light, so mouldings read as crafted stone/wood instead of raw blocks; every instance still scales one shared geometry.
- **Torus rings (`UNIT_GEOMETRY.torus`):** cached unit-radius rings with the tube ratio quantised to 0.01 steps, so bezels, rails, ladder hoops and rims share a handful of geometries. Ring, chamfer and beam helpers in `island.js` build and count the detail layer (`instancing.details`).
- **What got detailed:** tower (stepped plinths, 3 string courses, corner pilasters with bases/capitals, dentil frieze, eave brackets, gilded spire ribs, dressed windows with sills/lintels, carved plaque, weather vane, clock bezel rings); 10 houses (chamfered stone plinths, staggered corner quoins, belt course, eave fascia + rafter tails, roof hip ridges + apex finial, window sills/lintels/shutters, door jambs + step, flower boxes, corbelled cornices, capped chimneys, shop posts + lanterns); 18 street lamps (cast-iron bases, collars, scroll braces, lantern cages); dock (stringers, edge trims, rope coils, diagonal braces, mooring bollards, boarding ladder, lamp bases); bench (chamfered slats, iron feet, armrest knobs); dance floor (stepped stone drum, moulded kerb, column bases/capitals, finials); boat (mast, boom, bowsprit, stays, life ring, cleats); balloon (basket rim, corner guards, burner frame, envelope band + suspension lines, crown ring); plaza/road kerbs and 12 roadside bollards; distant islands with secondary peaks and cliffs; signs with framed boards and gold finials.
- **Measured (Chromium, desktop low, spawn view):** **1053 detail pieces** — 619 chamfers, 22 rings, 85 beams — collapsed with the rest of the scene by `instanceStatic` into **89 batches / 1424 instanced meshes** (65 loose meshes + 100 instanced meshes / 5543 instances total incl. trees and particle sources); scene draws 284, triangles 204,236 (low) / 216,140 (high), 270 / 201,402 on mobile; **12.8% pixels changed (desktop low) / 14.1% (desktop high)** versus the previous release, mean absolute luminance diff 6.92 / 6.33; zero page errors. Report `test-results/detail-verification.json`, screenshots `test-results/screenshots/detail-desktop-low.png`, `detail-desktop-high.png`, `detail-mobile-low.png`.

### Displacement mapping (parallax occlusion)

Every procedural pattern in `src/proceduralTextures.js` now carries a physical `displace` depth (metres), and the triplanar shader marches it:

- **Parallax-occlusion march:** `triParallax()` steps the pattern's height map along the view ray (6 fixed steps with early exit, step length clamped to 0.085 tile UV) plus one linear refinement step. The visible surface point shifts in the dominant triplanar axis (`triP.zy`, `triP.xz` or `triP.xy`), so albedo, roughness, bump and parallax all read the same shifted texel — cobblestone domes, roof tile lips, plank gaps and stone blocks show real depth instead of a flat bump illusion.
- **View vector in triplanar space:** the vertex stage computes the camera position in mesh-local space (`inverse( modelMatrix ) * cameraPosition`) and passes `vTriView` in the same axes as the triplanar sample coordinates, for both instanced anchors and non-instanced meshes (terrain, plaza, rotors).
- **Per-pattern depth:** plaster 0.012 m, wood 0.016, paving 0.018, sand 0.020, foliage 0.022, roof 0.028, stone 0.040, grass 0.045, cobble 0.050, metal 0.006. 46 patterned materials were compiled with the displacement uniform in the desktop scene (33 on mobile).
- **Runtime toggle without recompiles:** each material owns one shared uniform (`displacementUniformFor`) tracked by `setDisplacement(enabled, scale)`; `?displacement=off` disables at boot. Diagnostics via `window.__island.getState().displacement` (`enabled`, `scale`, `steps`, `compiledMaterials`, per-pattern metres). A/B with `node scripts/verify-displacement.mjs` while the server is running.
- **Measured (Chromium software rendering, 1024×640, low, spawn view, same-run on/off):** **28.2% pixels changed** (20.3% brighter, 11.9% darker), mean absolute luminance diff **8.98**; desktop high + mobile low active; `?displacement=off` verified off; zero page errors. Report `test-results/displacement-verification.json`, screenshots `test-results/screenshots/displacement-on.png`, `displacement-off.png`, `displacement-desktop-low.png`, `displacement-desktop-high.png`, `displacement-mobile-low.png`.

### Colour grading and night falls

`src/grade.js` adds a cinematic colour grade pass and `src/tower.js` drives the world through a real New Delhi day/night cycle:

- **Colour grade (`grade` ShaderPass):** sits between god rays and output in the linear HDR chain (`render → ao → bloom → godrays → grade → output`). It applies saturation around linear luminance, a gentle S-curve contrast around the 0.18 pivot, warm-highlight / cool-shadow split toning that follows `night`, a subtle cool night cast, and an aspect-aware vignette that darkens corners while leaving the centre untouched. `low`: saturation 1.16, contrast 1.10, vignette 0.34, warmth 0.075; `high`: 1.22 / 1.14 / 0.40 / 0.09. `?grade=off` (or `engine.setGrade(false)`) disables the pass for same-build A/B screenshots.
- **Night falls:** the target night factor is no longer a fixed dusk value. `nightfallTarget(now)` interpolates `NIGHTFALL_KEYS` in Asia/Kolkata local time — bright afternoon (~0.30), golden hour, night falling through the evening (≈0.46 at 17:00 → 0.58 at 18:30 → 0.70 at 19:45 → 0.84 at 21:00), deep night around midnight (~0.95), then dawn. The engine still lerps smoothly toward this target, so the sky, sun, stars, fog, IBL, water, fireflies, halos, god rays and colour grade all darken together as night falls. Phases: `day`, `night-falls`, `night`, `dawn`. `?nightfall=<0..1>` pins the target for A/B screenshots/tests.
- The midnight finale keeps overriding toward deep night (`max(0.93, environmentNight)`), and the trailer stays at its fixed dusk (0.42).

`window.__island.getState()` exposes `nightfall` (`hour`, `night`, `phase`, `override`, `target`, `current`) and `postfx.grade` (`enabled`, `night`, `saturation`, `contrast`, `vignette`, `warmth`, `aspect`, `quality`). Verify with `node scripts/verify-grade.mjs` while the server is running (grade off/on diff, afternoon vs deep night, high, mobile; report in `test-results/grade-verification.json`).

**Measured (Chromium software rendering, 1024×640, low, spawn view):** grade off vs on — **24.7% of pixels changed**, mean absolute luminance diff 7.10, 24.8% darker (vignette + S-curve); afternoon (`?nightfall=0.32`) vs deep night (`?nightfall=0.95`) — **85.9% of pixels changed**, **87.3% darker**, mean luminance 134.27 → 101.09; god-ray strength drops 0.76 → 0.29 toward midnight. Night lighting was also deepened slightly (sun 4.4 − 2.7×night, IBL base 0.54 + (1−night)×0.58) so deep night reads as cool blue with warm glowing windows instead of dusk.

### God rays, volumetric lamp halos and shoreline mist

`src/atmosphere.js` adds the air itself — rays, halos and mist — on both mobile and desktop:

- **God rays (screen-space sun shafts):** a `ShaderPass` in the HDR chain between bloom and output (`render → ao → bloom → godrays → output`). Each pixel marches toward the projected sun disk, sampling scene luminance and masking the bright sunset halo (`smoothstep` threshold) while an upper band bound excludes super-bright emissive lamps so lamp heads do not paint shafts of their own. Strength follows sun visibility (fades when the sun leaves the frame, zero when behind the camera) and daylight (`0.25 + 0.75 × day`), so shafts glow at sunset and fade toward midnight. `low` uses 12 samples, `high` 24 with a wider decay/density and heavier weight.
- **Volumetric lamp halos:** additive soft sprites at the 18 street-lamp heads and 2 dock lamps, gentle flicker, stronger as night falls.
- **Ground mist:** large, very soft translucent sprites drifting slowly over the shoreline ring (26 low / 44 high), warm cream at sunset cooling to blue at midnight; reduced motion keeps them nearly still.
- `?atmosphere=off` (or `engine.setAtmosphere(false)`) hides halos/mist and zeroes the god-ray strength for same-build A/B screenshots.

`window.__island.getState().atmosphere` reports `{ mode, enabled, quality, night, godRays: {enabled, samples, density, decay, threshold, weight}, halos, mist }`; `postfx.godrays` adds live `strength` and `sunScreen`. Verify with `node scripts/verify-atmosphere.mjs` while the server is running (desktop low off/on diff, desktop high, mobile low; report in `test-results/atmosphere-verification.json`).

**Measured (Chromium software rendering, 1024×640, low, spawn view, same-run off/on):** **4.1% of pixels changed**, mean absolute luminance diff 3.15, **4.6% pixels brighter**; god-ray strength 0.66 while the sun sits in view; 20 lamp halos + 26 mist sprites on low (44 on high). First pass (weight 1.0, halo intensity 0.6) washed the frame out (45.7% changed, 53.9% brighter) and was dialled down to the tuned values above.

### Ambient particles and reaction bursts

`src/particles.js` adds four point-sprite layers (4 draw calls in total, sharing two shaders) that bring the island to life on both mobile and desktop:

- **Fireflies:** warm HDR specks (110 low / 190 high) wandering over the lawns and trees with a blinking glow; brightness ramps up as night falls (`fireflyAlpha`).
- **Petals:** soft rotating petals (72 low / 130 high) falling from tree canopies and drifting over the plaza; each respawns above a canopy once it reaches the ground.
- **Dust motes:** fine sunlit sparkles (110 low / 170 high) floating in the air around town; stronger in the sunset light, dimmer at midnight.
- **Reaction bursts:** sending a live reaction (heart/smile/sparkle/dance) spawns a short HDR burst at the sender's head through the `ReactionSystem.onPerform` hook, tinted per reaction; companion replies spawn smaller bursts.
- Point sizes are specified in world metres and scaled by the drawing-buffer height, so they read the same on phones and desktops. Reduced motion slows their drift instead of hiding them; `?particles=off` hides every layer for same-build A/B screenshots.

`window.__island.getState().particles` reports `{ mode, quality, layers, draws, fireflies, petals, motes, bursts, burstMax, capacity }`. Verify with `node scripts/verify-particles.mjs` while the server is running (desktop low/high, mobile low, reaction burst, and a `?particles=off` pixel diff saved to `test-results/particles-verification.json`).

**Measured (Chromium software rendering, 1024×640, low):** same-run particle layers off vs on — **4.1% of pixels changed** (mean absolute luminance diff 3.81, 3.1% brighter from glowing particles). Four particle draws total; desktop low 110 fireflies / 72 petals / 110 motes, high 190 / 130 / 170. A `react('heart')` spawns 26 burst particles at the character's head.

### Gerstner ocean, planar reflection and flow-map foam

The ocean (`src/water.js`) is a living surface on both mobile and desktop:

- **Gerstner (trochoidal) waves:** layered long swell trains (190 m / 120 m / 78 m, plus a 52 m train on high) displace the ocean vertically *and* horizontally with analytic normals. The sea is a **polar disc** — dense rings near the island and progressively coarser rings toward the horizon (low: 96×64, high: 144×84, ~12k/24k triangles) so the wavelengths stay well sampled without a huge uniform grid. Wave amplitudes stay below the beach ring so the shoreline never floods. Toggle with `?water=legacy` to compare against the previous ripple-only shader.
- **Planar reflection:** before each frame the scene is rendered from a mirrored camera across the water plane (oblique near-plane clip, HDR half-float target). The ocean samples that reflection projectively with a soft 4-tap blur, wave-normal distortion and Fresnel weighting, so the town, sunset sky, lamps and fireworks mirror in the water. The reflection pass runs through the normal renderer (including its shadow pass) — suppressing shadow-map updates during the mirror pass once caused materials to compile without shadow samplers and produce sampler/texture mismatches, hiding the whole island behind failed draws. Target sizes: half-res on `low` (1024 px cap), 0.75× on `high` (1600 px cap).
- **Flow map:** a deterministic 128² tileable flow texture (`RG` current direction, `B` foam seed) is generated at runtime. Two advected samples blend across phases for moving foam streaks; the same map drives small ripple normals.
- **Foam + glint:** animated shoreline bands, subtle wave-crest caps streamed by the flow map, and a warm sun glint on wave facets complete the look.
- If the reflection target cannot be created (no float render targets), the shader falls back to the analytic sky reflection so the scene still renders.

`window.__island.getState().water` reports `{ mode, gerstnerWaves, planarReflection, reflectionSize, flowMap, waveAmplitude, foam, segments, quality, reflectionDraws }`. Verify with `node scripts/verify-water.mjs` while the server is running: it checks desktop low/high, mobile low and the `?water=legacy` control, then pixel-diffs the sea-facing harbour view (`test-results/water-verification.json`).

**Measured (Chromium software rendering, 1024×640, low):** sea-facing harbour view, legacy vs new — **17.3% of water-region pixels changed** (mean luminance diff 7.03); scene draw calls 188 (95,924 triangles) low / 188 (107,828) high, plus ~33 reflection draws and 87 post draws. A regression found during verification: suppressing shadow-map updates inside the planar reflection pass made materials compile without shadow samplers and produced `GL_INVALID_OPERATION` sampler mismatches that hid the whole island; the reflection pass now runs through the normal renderer shadow pass and the island stays visible.

### Ambient occlusion and soft shadows

Grounding and depth cues are always on for both mobile and desktop:

- **Ground-truth ambient occlusion (GTAO)** runs inside the post-processing chain as `render → ao → bloom → output`. It darkens crevices, wall bases, eaves, tree roots, props and character contact areas using the scene depth + normal buffers. Profiles in `src/postfx.js`:
  - `low` (mobile-first default): AO buffers at **half resolution**, 8 GTAO samples, world-space radius `1.6 m`, `scale 2.0`, `blendIntensity 1.75`.
  - `high`: AO buffers at **0.75× resolution**, 16 samples, radius `2.2 m`, `scale 2.3`, `blendIntensity 1.95` for deeper, sharper contact shading.
  - The AO pass reuses the shadow map rendered by the beauty pass (its normal/depth override render ignores shadows, so shadow maps are not rebuilt twice per frame).
- **Soft directional shadows** use `PCFSoftShadowMap` and are enabled on **both** quality profiles — previously they were high-only. Low uses a **1024²** shadow map; high uses **2048²** with a wider shadow frustum (±72 m). Switching quality recreates the shadow map at the new resolution live.
- The directional key light is stronger relative to the hemisphere fill so cast shadows read clearly instead of being washed out, and the sun sits behind the town (low sunset direction) so long shadows fall toward the default camera view.
- **Measured visual diff against the pre-AO build** (same camera/settings, 1024×640 desktop / 390×844 mobile): 15–23% of pixels changed noticeably, mean absolute luminance shift 12.4–14.7, and 12–16% of pixels darkened by cast shadows/AO. Post-processing adds ~87 draws on desktop (AO + bloom + output) on top of the scene pass.

`window.__island.getState()` exposes `postfx.ao`, `postfx.passOrder` and `shadows` (`enabled`, `type`, `mapSize`, `quality`). Verify with `node scripts/verify-ao.mjs` while the server is running: it captures low, high and mobile screenshots and computes a pixel-level before/after diff against the pre-AO bloom screenshots.

### Emissive glow and bloom

Evening and midnight lights use an HDR bloom chain in `src/postfx.js`:

- The scene renders linearly into a **half-float, 2× MSAA** render target (values above 1.0 are preserved). `UnrealBloomPass` extracts only pixels brighter than the bloom threshold, blurs them across five mip levels, and adds them back. `OutputPass` then applies the renderer's **ACES filmic tone mapping** and sRGB conversion once for the whole frame.
- Emissive surfaces (house windows, tower windows, street-lamp globes, dock lamps, dance-floor bulbs, boat lantern, balloon burner flame and HDR fireworks particles) sit above the threshold, so they get a soft halo while ordinary diffuse surfaces stay clean.
- **Mobile-first default (`low` quality):** gentler bloom (strength 0.42, radius 0.42, threshold 0.90). **High quality:** richer glow (strength 0.82, radius 0.62, threshold 0.85). Both profiles keep bloom on; quality switching updates the pass live.
- Sky and water custom shaders linearise their display-referred palette before writing to the HDR target so `OutputPass` keeps their original look.
- If a device cannot render to float targets (`EXT_color_buffer_float` / `EXT_color_buffer_half_float` missing), the engine falls back to direct rendering without bloom instead of a black screen; `postfx.enabled` reports this.

The bloom chain adds roughly **14 full-screen pass draws** on top of the scene draw count. `window.__island.getState()` reports `postfx` configuration and `render` totals: `calls`/`triangles` are scene-only, while `totalCalls`/`bloomCalls` include the post-processing passes. Verify with `node scripts/verify-bloom.mjs` while the server is running (desktop low, desktop high, mobile low, midnight preview).

### Procedural PBR-ready material maps

Surfaces are textured at runtime from deterministic seeded noise in `src/proceduralTextures.js` — no downloaded texture packs or image files:

- Ten tileable pattern sets: **plaster** (house walls, trim), **roof** (clay tiles), **wood** (planks: dock, bench, boat deck, doors, basket), **stone** (tower, posts, plaza base), **cobble** (roads), **paving** (plaza, dance floor), **grass**, **sand**, **metal** (rails, lamp posts), and **foliage** (tree crowns).
- Each set generates three 256×256 maps: **base colour** (sRGB variation — mostly brightness, with warm/cool hue shifts built into grass and foliage), **roughness**, and **height**. Per-channel linear brightness is compensated so surfaces keep the original colour palette instead of turning dark. Grass mixes lush deep-green clumps with sunlit dry patches; tree foliage has dark leafy cavities and bright yellow-green tips with stronger bump.
- Textures are sampled with **triplanar projection in anchor-local space** inside the standard material shader: consistent texel density on differently scaled instanced meshes, no UV stretching on shared unit geometry, and patterns stay attached to the moving boat/balloon. Height maps add a subtle bump-derived normal.
- Generated maps are cached and shared by every material using that pattern (10 sets, 30 small textures total) and are always on for both mobile and desktop, including the default battery-friendly quality — they do not depend on shadows or high quality.

`window.__island.getState().instancing.materials` reports the applied patterns and generated set count. Verify with `node scripts/verify-textures.mjs` (desktop 1440×960 + touch mobile 390×844) while the server is running.

### Geometry instancing

Repeated island geometry uses GPU instancing rather than one draw call per primitive:

- `src/instancing.js` shares unit box, cylinder-profile and icosahedron geometries and batches repeated static meshes into one `THREE.InstancedMesh` per geometry + material. Tower, houses, street lights, dock, bench, dance floor and signs are batched at the island root.
- Boat and balloon meshes are batched **inside their moving groups**, so steering and flight transforms still carry their interiors. Individually animated parts (clock hands, boat wake, balloon flame) stay separate.
- Balloon gore panels, tree trunks/crowns/tops, flowers and dance bulbs use dedicated instance buffers with per-instance colors/transforms.
- Unique geometry, textured sign faces, skinned characters and individually animated photo cards are intentionally not merged; their material/animation data differs.

`window.__island.getState()` exposes renderer draw calls and `instancing` / `renderables` counts. With the local server running, `node scripts/measure-render.mjs <label>` records a low-quality spawn-view snapshot in `test-results/`.

**Measured (Chromium software rendering, 1440×960, low quality, spawn view):** 217 → 76 draw calls (−141, −65%) after instancing 405 static meshes into 43 batches. Render triangles changed 47,171 → 49,911 (+2,740, +5.8%) because each instanced batch uses one shared bounding sphere. High quality measured 76 draw calls / 83,061 triangles. These are draw-call measurements, not hardware FPS claims; screenshots before/after are in `test-results/screenshots/instancing-before.png` and `instancing-after.png`.

Software-rendered automation does **not** prove 30 FPS on a particular phone, nor real audio audibility, iOS Safari behavior or public hosting. These must be verified separately on real hardware. Do not mistake a successful build for that device certification.

## Code map

- `src/main.js`: game state and lifecycle
- `src/scene.js`, `src/island.js`: render environment, skyline, town and collision map
- `src/instancing.js`: shared unit geometries, static/moving-anchor instancing collector and renderable stats
- `src/characters.js`, `src/controls.js`: real rigs, gait, movement and input ownership
- `src/boat.js`, `src/balloon.js`, `src/letter.js`, `src/dance.js`: activities
- `src/tower.js`, `src/fireworks.js`, `src/heartPhotos.js`: New Year moment
- `src/camera.js`, `src/photoStore.js`: rendering capture and local gallery
- `src/audio.js`: original instrumental/effects, no voice
- `src/save.js`: bounded, versioned progress/settings
- `src/content.js`, `src/ui.js`: copy and HTML overlay orchestration

See **`ASSET_LICENSES.md`** for third-party asset provenance, selected model hashes and license notices.
