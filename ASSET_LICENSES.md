# Asset provenance and licenses

## Realistic avatars and shared clips

Bundled under `public/models/`, selected from **Microsoft Rocketbox** and converted by the community **rocketbox-threejs** project, release **v0.3.0**, upstream commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`.

- Girl: `Female_Party_01.low.glb` (692,892 bytes).
- Boy: `Business_Male_02.low.glb` (449,492 bytes).
- Each selected avatar uses its corresponding shared animation GLB. Each animation library provides **25** clips in the inspected bundle; browser checks exercise active rig motion, not just GLTF JSON counts.
- Substantive preparation: selected-pair extraction, GLB scale/normalization, locomotion pole/root drift handling and application animation mappings. No photograph or scan of the user was used.

Upstream references:

- [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
- [rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs)
- [v0.3.0 release](https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.3.0)

The complete **MIT** license texts are distributed beside the files:

- `public/models/LICENSE-ROCKETBOX.md`: Copyright (c) 2020 Microsoft.
- `public/models/CONVERTER_LICENSE.txt`: Copyright (c) 2026 bassem chagra.
- `public/models/CREDITS.md`: optional research citation retained from the converter.

Microsoft does not endorse this game; it is a personal, not affiliated, work.

## Original and procedural assets

Town landscape, clock tower, water shader, boat/balloon, UI illustrations, fireworks, and original music and synthesized effects are authored in this project. The nine placeholder WebP images were generated locally by a checked-in script.

- `scripts/generate-placeholders.js` creates the placeholder artwork and uses Playwright only for local SVG-to-image conversion.
- `public/photos/manifest.json` intentionally contains no personal photos.
- The gallery is capture-local and private to its hosting origin; it never automatically becomes public curated art.

## Reproducibility and replacements

`scripts/fetch-models.ps1` records the upstream release URLs and archive allow-list. Assets are already bundled: normal build/test needs no external media download. Re-fetching uses a temporary download cache, not machine account credentials.

To replace private assets, follow `public/photos/README.md` and update `public/island-config.json`. No voice recording or third-party commercial song is present.

The model and animation license notices must remain included in redistributed builds. The excluded Ferris wheel and extra Version 2 features are not represented as shipped assets.
