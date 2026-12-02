import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const icon = readFileSync(new URL('assets/icon.ico', root));
const image = icon.readUInt32LE(18);
const sourceSize = icon.readInt32LE(image + 4);
const width = 150;
const height = 57;
const stride = Math.ceil(width * 3 / 4) * 4;
const bmp = Buffer.alloc(54 + stride * height);
bmp.write('BM');
bmp.writeUInt32LE(bmp.length, 2);
bmp.writeUInt32LE(54, 10);
bmp.writeUInt32LE(40, 14);
bmp.writeInt32LE(width, 18);
bmp.writeInt32LE(height, 22);
bmp.writeUInt16LE(1, 26);
bmp.writeUInt16LE(24, 28);
bmp.writeUInt32LE(stride * height, 34);

const size = 39;
const left = 97;
const top = 9;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const target = 54 + (height - 1 - y) * stride + x * 3;
    let channels = [255, 255, 255];
    if (x >= left && x < left + size && y >= top && y < top + size) {
      const sx = Math.floor((x - left) * sourceSize / size);
      const sy = Math.floor((y - top) * sourceSize / size);
      const source = image + 40 + ((sourceSize - 1 - sy) * sourceSize + sx) * 4;
      const alpha = icon[source + 3] / 255;
      channels = channels.map((background, channel) => Math.round(icon[source + channel] * alpha + background * (1 - alpha)));
    }
    bmp.set(channels, target);
  }
}
mkdirSync(fileURLToPath(new URL('build/', root)), { recursive: true });
writeFileSync(new URL('build/installer-header.bmp', root), bmp);
