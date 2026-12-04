#!/usr/bin/env node
// Cut one large map image into a WebP tile pyramid for the interactive-map
// section, so visitors download only the tiles they look at.
//
//   node scripts/build-map-tiles.mjs <source-image> <out-dir> [--tile 256] [--quality 72]
//
// Writes <out-dir>/{z}/{x}/{y}.webp for z = 0..maxZoom (maxZoom = native size,
// each lower level halves it until the image fits in one tile), plus
// <out-dir>/preview.webp (max 512px, for the first paint and no-JS fallback).
// Prints the `image` block to paste into the interactive-map-static/1 JSON.
// Keep the source image out of public/: only tiles are served.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const [source, outDir, ...rest] = process.argv.slice(2);
if (!source || !outDir) {
  console.error("usage: node scripts/build-map-tiles.mjs <source-image> <out-dir> [--tile 256] [--quality 72]");
  process.exit(2);
}
const option = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? Number(rest[i + 1]) : fallback;
};
const tile = option("tile", 256);
const quality = option("quality", 72);

const { width, height } = await sharp(source).metadata();
let maxZoom = 0;
while (Math.max(width, height) / 2 ** maxZoom > tile) maxZoom++;

await rm(outDir, { recursive: true, force: true });
let files = 0;
let bytes = 0;
for (let z = 0; z <= maxZoom; z++) {
  const scale = 2 ** (z - maxZoom);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const level = await sharp(source).resize(w, h, { kernel: "lanczos3" }).raw().toBuffer({ resolveWithObject: true });
  for (let x = 0; x * tile < w; x++) {
    await mkdir(join(outDir, String(z), String(x)), { recursive: true });
    for (let y = 0; y * tile < h; y++) {
      const tw = Math.min(tile, w - x * tile);
      const th = Math.min(tile, h - y * tile);
      // Leaflet draws every tile at tileSize: pad edge tiles (transparent,
      // anchored top-left) instead of letting the browser stretch them.
      const piece = await sharp(level.data, { raw: level.info })
        .extract({ left: x * tile, top: y * tile, width: tw, height: th })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const info = await sharp(piece.data, { raw: piece.info })
        .extend({ right: tile - tw, bottom: tile - th, background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality, effort: 5, alphaQuality: 60 })
        .toFile(join(outDir, String(z), String(x), `${y}.webp`));
      files++;
      bytes += info.size;
    }
  }
}
const preview = await sharp(source).resize({ width: 512, height: 512, fit: "inside" }).webp({ quality: 70 }).toFile(join(outDir, "preview.webp"));
console.error(`${files} tiles, ${(bytes / 1024 / 1024).toFixed(2)} MB; preview ${(preview.size / 1024).toFixed(0)} KB`);
console.log(JSON.stringify({ width, height, tileSize: tile, maxZoom }, null, 2));
