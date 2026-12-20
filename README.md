# VR Art Gallery

**Live:** https://corpusfrisky.github.io/vr-art-gallery/ (to view it in VR, open this link in your headset's browser)

A virtual gallery hall for your artwork. It works in a desktop browser, on a phone, and in VR headsets through WebXR (Quest, Vision Pro, and others). It's a static site with no build step and no dependencies, using three.js from a CDN.

## Add your art

You start in the **lobby** (built in `lobby.js`). It has a ticket kiosk, a roped-off staircase up to a level that's coming soon, and a glass wall looking out on a park you can't walk to. Each folder in `art/` is a room:

- `art/byzantine/` is the Byzantine room (`byzantine.js`), through the archway behind the lobby. Any folder with "byzant" in its name gets this style. It has three or more domed bays and adds bays as you add pieces, two per bay. Pieces with `"featured": true` hang largest.
- `art/cave/` is the cave, down the tunnel at the lobby's other end. Any folder with "cave" in its name gets the cave style.
- `art/post_impressionism/` is the stained-glass hall, through a second tunnel out the cave's north wall.

To add art:

1. Put images (`.png .jpg .webp .gif .avif`) in a room's folder.
2. Run `npm run manifest` (or `node scripts/build-manifest.mjs`).
3. Edit `gallery.json` to set the gallery `title` and `artist`, each room's `name` (shown on the plaques over the archways), and each piece's label fields. If you run the script again, it keeps your edits. Each piece has these fields:
   - `title`: prompt-style, shown on the wall label.
   - `medium`: the model chain, such as `SDXL 1.0 → Hyperspeed Melting Zone pass`.
   - `year`.
   - `specs`: settings, shown in monospace.
   - `description`: the analysis. Separate paragraphs with a blank line. It appears on the large label when you pick a piece up, and in the full-screen view's **About** panel.

In the hall, the **first** artwork is the featured piece on the far wall. The rest alternate between the left and right walls, and the hall gets longer to fit them. In the cave, the paintings sit around the rock walls, with torches between them. Images larger than 2048px are downscaled in the browser.

## The museum map

The ticket machine in the lobby hands out a map. After that, the **🗺 Map** button (or **M**) opens map mode, where you can click anywhere, or on a numbered artwork, to go there. In VR, the map rides on your left controller.

The map is drawn from the live layout, so it updates on its own as the museum grows. Artwork positions come from the scene. Each room's builder registers its footprint, doorways and features with `addToMap()` from `map.js` (see `buildLobby`, `buildCave` and the hall in `buildGallery`). A new room only needs to do the same.

## Run locally

```sh
npm run serve        # → http://localhost:8000
```

The site has to be served over HTTP. Opening `index.html` directly from disk won't load `gallery.json`.

## Controls

- **Desktop:** click *Enter gallery*. Move with WASD or the arrow keys, look with the mouse, and hold Shift to run. Press Esc to pause.
- **Phone:** drag to look around. Hold ▲/▼ to walk.
- **VR:** press *Enter VR*. Point a controller at the floor and pull the trigger to teleport. Flick the thumbstick left or right to snap-turn.

To see a piece's title and description, look at it. The info also appears on the placard next to every piece.

## Publish it online

WebXR needs HTTPS, so for headsets use a real host. Any static host works:

- **GitHub Pages:** push this folder to a repo, then turn on Pages under Settings → Pages.
- **Netlify / Cloudflare Pages / Vercel:** drag and drop the folder, or connect the repo. There's no build command, and the output directory is `/`.

Then open the URL in your headset's browser.
