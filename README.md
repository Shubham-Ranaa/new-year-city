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

You can choose Boy or Shubhiii and switch first-/third-person views on one device. The other character follows and joins activities. This is **not online multiplayer**.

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

Software-rendered automation does **not** prove 30 FPS on a particular phone, nor real audio audibility, iOS Safari behavior or public hosting. These must be verified separately on real hardware. Do not mistake a successful build for that device certification.

## Code map

- `src/main.js`: game state and lifecycle
- `src/scene.js`, `src/island.js`: render environment, skyline, town and collision map
- `src/characters.js`, `src/controls.js`: real rigs, gait, movement and input ownership
- `src/boat.js`, `src/balloon.js`, `src/letter.js`, `src/dance.js`: activities
- `src/tower.js`, `src/fireworks.js`, `src/heartPhotos.js`: New Year moment
- `src/camera.js`, `src/photoStore.js`: rendering capture and local gallery
- `src/audio.js`: original instrumental/effects, no voice
- `src/save.js`: bounded, versioned progress/settings
- `src/content.js`, `src/ui.js`: copy and HTML overlay orchestration

See **`ASSET_LICENSES.md`** for third-party asset provenance, selected model hashes and license notices.
