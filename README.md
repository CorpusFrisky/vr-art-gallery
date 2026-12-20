# VR Art Gallery

**Live:** https://corpusfrisky.github.io/vr-art-gallery/ (to view it in VR, open this link in your headset's browser)

A virtual gallery hall for your artwork. It works in a desktop browser, on a phone, and in VR headsets through WebXR (Quest, Vision Pro, and others). It's a static site with no build step and no dependencies, using three.js from a CDN.

## Add your art

Each folder in `art/` is a room:

- `art/post_impressionism/` is the main stained-glass hall.
- `art/cave/` is the cave, reached through the archway in the hall's entrance wall. Any folder with "cave" in its name gets the cave style.

To add art:

1. Put images (`.png .jpg .webp .gif .avif`) in a room's folder.
2. Run `npm run manifest` (or `node scripts/build-manifest.mjs`).
3. Edit `gallery.json` to set the gallery `title` and `artist`, each room's `name` (shown on the plaque over the archway), and each piece's `title`, `year` and `description`. If you run the script again, it keeps your edits.

In the hall, the **first** artwork is the featured piece on the far wall. The rest alternate between the left and right walls, and the hall gets longer to fit them. In the cave, the paintings sit around the rock walls, with torches between them. Images larger than 2048px are downscaled in the browser.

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
