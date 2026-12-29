# A place for your memories

No real couple photos have been bundled. The files `memory-01.webp` through `memory-09.webp` are original, clearly labelled **memory placeholders**. They contain generated artwork, not photographs of the couple or another person.

For photos intentionally included with the website, put optimized copies in this folder and fill `manifest.json` explicitly:

```json
[
  { "src": "./photos/us-01.webp", "alt": "Our first New Year together" },
  { "src": "./photos/us-02.webp", "alt": "A sunset walk" }
]
```

Use 9–12 files, JPEG/WebP, roughly 1600 px or less on the long edge. Quantities above 12 are bounded by the game. Include meaningful `alt` descriptions; build here after editing. Use `example-manifest.json` as a template, not as the active list.

Anything in `public/` will be copied into the public website by the build. Original personal files and photos held in other computer folders are **not discovered automatically**. If using a git repository, keep unapproved private images outside `public/` too.

Gallery screenshots are local browser records, never merged into this curated heart sequence automatically. No download ZIP, automatic hotspot-password upload or third-party image upload exists in the game.
