import assert from 'node:assert/strict';
import { test } from 'node:test';
import { albumBounds, boundedRect, squareBounds } from '../src/cover-crop';
import { youtubeThumbnail } from '../src/tools';

function canvas(w: number, h: number, color: (x: number, y: number) => number[]) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    data.set([...color(x, y), 255], (x + y * w) * 4);
  }
  return data;
}

const panel = (x: number, y: number) => Math.abs(x - 160) < 44 && Math.abs(y - 90) < 25 ? [240, 249, 240] : [9, 132, 10];

test('retains the complete graphic when removing dark green, black or softly blurred side bars', () => {
  for (const margin of [
    () => [16, 47, 19],
    () => [0, 0, 0],
    (x: number, y: number) => [18 + Math.round(5 * Math.sin(x / 15)), 53 + Math.round(10 * Math.sin(y / 20)), 24],
  ]) {
    const input = canvas(320, 180, (x, y) => x >= 70 && x < 250 ? panel(x, y) : margin(x, y));
    const bounds = albumBounds(input, 320, 180);
    assert.deepEqual(bounds, { x: 70, y: 0, width: 180, height: 180 });
  }
});

test('handles top and bottom bars with an intact square', () => {
  const input = canvas(180, 320, (x, y) => y >= 70 && y < 250 ? panel(y, x) : [0, 0, 0]);
  assert.deepEqual(albumBounds(input, 180, 320), { x: 0, y: 70, width: 180, height: 180 });
});

test('leaves uncertain full-frame and margin text untouched', () => {
  const full = canvas(320, 180, (x, y) => [x % 251, y % 251, (x + y) % 255]);
  assert.equal(albumBounds(full, 320, 180), undefined);
  const textInMargin = canvas(320, 180, (x, y) => {
    if (x >= 70 && x < 250) return panel(x, y);
    return x > 20 && x < 49 && y > 35 && y < 116 ? [243, 244, 242] : [16, 47, 19];
  });
  assert.equal(albumBounds(textInMargin, 320, 180), undefined);
});

test('clips no user-selected area implicitly and preserves low resolution', () => {
  assert.deepEqual(squareBounds(160, 90), { x: 35, y: 0, width: 90, height: 90 });
  assert.deepEqual(boundedRect({ x: 30, y: 2, width: 20, height: 30 }, 160, 90), { x: 30, y: 2, width: 20, height: 30 });
  assert.equal(boundedRect({ x: 150, y: 0, width: 20, height: 30 }, 160, 90), undefined);
});

test('accepts only the video CDN and the exact YouTube Music square artwork pattern', () => {
  const id = 'Z0fL8G5OnC8';
  const artwork = '/A01234567890123456789ABC=w544-h544-l90-rj';
  assert.ok(youtubeThumbnail('https://yt3.googleusercontent.com' + artwork, id));
  assert.ok(youtubeThumbnail('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', id));
  for (const url of ['https://malicious.example' + artwork, 'https://yt3.googleusercontent.com' + artwork + '?extra=1',
    'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg', 'https://user@yt3.googleusercontent.com' + artwork]) {
    assert.equal(youtubeThumbnail(url, id), undefined);
  }
});
