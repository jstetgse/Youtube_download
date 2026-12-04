import { mkdirSync, writeFileSync } from 'node:fs';

const assets = new URL('../assets/', import.meta.url);
const canvas = 128;
const tile = { start: 4, size: 120, radius: 29, color: '#222b63' };
const strokes = [
  { points: [[64, 29], [64, 71]], width: 9, color: '#ffffff' },
  { points: [[47, 55], [64, 72], [81, 55]], width: 9, color: '#ffffff' },
  { points: [[35, 76], [35, 92], [93, 92], [93, 76]], width: 8, color: '#aab8ff' },
];
const hex = color => Buffer.from(color.slice(1), 'hex');
const background = hex(tile.color);
const lines = strokes.map(({ points, width, color }) => ({
  segments: points.slice(1).map((end, index) => [points[index], end]),
  radius: width / 2,
  rgb: hex(color),
}));

function segmentDistance(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function pixelAt(x, y) {
  const center = tile.start + tile.size / 2;
  const flat = tile.size / 2 - tile.radius;
  if (Math.hypot(Math.max(0, Math.abs(x - center) - flat), Math.max(0, Math.abs(y - center) - flat)) > tile.radius) return;
  for (const { segments, radius, rgb } of lines) {
    if (segments.some(([start, end]) => segmentDistance(x, y, start, end) <= radius)) return rgb;
  }
  return background;
}

function bitmap(size) {
  const pixels = size * size * 4;
  const maskStride = Math.ceil(size / 32) * 4;
  const dib = Buffer.alloc(40 + pixels + size * maskStride);
  dib.writeUInt32LE(40);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
  dib.writeUInt32LE(pixels, 20);
  const samples = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let red = 0, green = 0, blue = 0, opaque = 0;
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const color = pixelAt((x + (sx + 0.5) / samples) * canvas / size, (y + (sy + 0.5) / samples) * canvas / size);
      if (!color) continue;
      red += color[0]; green += color[1]; blue += color[2]; opaque++;
    }
    const row = size - 1 - y;
    if (!opaque) {
      dib[40 + pixels + row * maskStride + (x >> 3)] |= 0x80 >> (x % 8);
      continue;
    }
    dib.set([Math.round(blue / opaque), Math.round(green / opaque), Math.round(red / opaque),
      Math.round(255 * opaque / (samples * samples))], 40 + (row * size + x) * 4);
  }
  return dib;
}

const sizes = [256, 128, 64, 48, 32, 24, 16];
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
const bitmaps = sizes.map((size, index) => {
  const image = bitmap(size);
  const entry = 6 + index * 16;
  directory[entry] = directory[entry + 1] = size % 256;
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(image.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += image.length;
  return image;
});

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + canvas + ' ' + canvas + '">',
  `  <rect x="${tile.start}" y="${tile.start}" width="${tile.size}" height="${tile.size}" rx="${tile.radius}" fill="${tile.color}"/>`,
  ...strokes.map(({ points, width, color }) =>
    `  <polyline points="${points.map(point => point.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`),
  '</svg>',
  '',
].join('\n');

mkdirSync(assets, { recursive: true });
writeFileSync(new URL('icon.ico', assets), Buffer.concat([directory, ...bitmaps]));
writeFileSync(new URL('brand.svg', assets), svg);
