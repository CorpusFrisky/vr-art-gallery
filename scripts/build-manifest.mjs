#!/usr/bin/env node
// Scans art/ and updates gallery.json. Each folder in art/ is one room:
//   art/post_impressionism/*.png  -> the main stained-glass hall
//   art/cave/*.png                -> the cave (any folder with "cave" in its name)
//   art/byzantine/*.png           -> the Byzantine room ("byzant" in its name)
// Room names/styles and artwork titles/descriptions you've written are kept; new images get
// a title from their filename.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artDir = path.join(root, 'art');
const manifestPath = path.join(root, 'gallery.json');
const IMAGE = /\.(png|jpe?g|webp|gif|avif)$/i;

const prettify = (name) =>
  name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true });

let manifest = { title: 'The Gallery', artist: '', rooms: [] };
try {
  manifest = { ...manifest, ...JSON.parse(await readFile(manifestPath, 'utf8')) };
} catch { /* first run */ }

// Older single-room manifests: remember their artwork details (matched by filename).
const legacy = new Map((manifest.artworks || []).map((a) => [path.basename(a.file), a]));
const legacyStyle = manifest.roomStyle;
delete manifest.artworks;
delete manifest.roomStyle;

const entries = await readdir(artDir, { withFileTypes: true });
const folders = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort(byName);
const oldRooms = manifest.rooms || [];
const rooms = [];
const log = [];

// Keep existing room order, then append new folders
const order = [...oldRooms.map((r) => r.folder).filter((f) => folders.includes(f)), ...folders.filter((f) => !oldRooms.some((r) => r.folder === f))];
for (const folder of order) {
  const room = oldRooms.find((r) => r.folder === folder) || {
    folder,
    name: prettify(folder),
    style: /cave/i.test(folder) ? 'cave' : /byzant/i.test(folder) ? 'byzantine' : 'melting-glass',
    artworks: [],
  };
  const files = (await readdir(path.join(artDir, folder))).filter((f) => IMAGE.test(f)).sort(byName).map((f) => `art/${folder}/${f}`);
  const present = new Set(files);
  const known = new Set((room.artworks || []).map((a) => a.file));
  const kept = (room.artworks || []).filter((a) => present.has(a.file));
  const added = files.filter((f) => !known.has(f)).map((file) => {
    const old = legacy.get(path.basename(file));
    return old ? { ...old, file } : { file, title: prettify(path.basename(file)), year: '', description: '' };
  });
  const removed = (room.artworks || []).filter((a) => !present.has(a.file));
  if (legacyStyle && room.style !== 'cave' && !room.roomStyle && legacy.size) room.roomStyle = legacyStyle;
  room.artworks = [...kept, ...added];
  rooms.push(room);
  log.push(`  ${folder} (${room.style}): ${room.artworks.length} artworks (${added.length} added, ${removed.length} removed)`);
  for (const a of removed) log.push(`    removed missing file: ${a.file}`);
}
for (const r of oldRooms.filter((r) => !folders.includes(r.folder))) log.push(`  removed room for missing folder: ${r.folder}`);

manifest.rooms = rooms;
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`gallery.json: ${rooms.length} rooms`);
console.log(log.join('\n'));
