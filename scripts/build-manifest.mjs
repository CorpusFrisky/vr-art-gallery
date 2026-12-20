#!/usr/bin/env node
// Scans art/ for images and updates gallery.json.
// Titles/descriptions you've already written are kept; new images get a title from their filename.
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

let manifest = { title: 'The Gallery', artist: '', artworks: [] };
try {
  manifest = { ...manifest, ...JSON.parse(await readFile(manifestPath, 'utf8')) };
} catch { /* first run */ }

const files = (await readdir(artDir)).filter((f) => IMAGE.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const existing = new Map((manifest.artworks || []).map((a) => [a.file, a]));
const present = new Set(files.map((f) => `art/${f}`));

// Keep the current order for known pieces, then append new ones.
const kept = (manifest.artworks || []).filter((a) => present.has(a.file));
const added = files.map((f) => `art/${f}`).filter((f) => !existing.has(f))
  .map((file) => ({ file, title: prettify(path.basename(file)), year: '', description: '' }));
const removed = (manifest.artworks || []).filter((a) => !present.has(a.file));

manifest.artworks = [...kept, ...added];
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log(`gallery.json: ${manifest.artworks.length} artworks (${added.length} added, ${removed.length} removed)`);
for (const a of removed) console.log(`  removed missing file: ${a.file}`);
