import type { CoverRect } from './types';

const span = 24;
const colorDistance = (a: readonly number[], b: readonly number[]) =>
  Math.max(...a.map((value, index) => Math.abs(value - b[index])));

// Input is an opaque BGRA bitmap sampled without changing its aspect ratio.
export function albumBounds(data: Buffer, width: number, height: number): CoverRect | undefined {
  if (width < 40 || height < 40 || data.length !== width * height * 4) return;
  const pixel = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return [data[at], data[at + 1], data[at + 2]];
  };
  function axis(horizontal: boolean) {
    const length = horizontal ? width : height;
    const breadth = horizontal ? height : width;
    const read = (coordinate: number, slice: number) => {
      const cross = Math.round((slice + 2) * (breadth - 1) / (span + 3));
      return horizontal ? pixel(coordinate, cross) : pixel(cross, coordinate);
    };
    function side(reverse: boolean) {
      const at = (index: number, slice: number) => read(reverse ? length - 1 - index : index, slice);
      const min = Math.max(4, Math.ceil(length * .035));
      let best: { edge: number; score: number } | undefined;
      for (let edge = min; edge <= Math.floor(length * .33); edge++) {
        let agreeing = 0;
        let details = 0;
        let score = 0;
        for (let i = 0; i < span; i++) {
          const outside = at(edge - 2, i);
          const contrast = colorDistance(outside, at(edge + 1, i));
          const transition = colorDistance(at(edge - 1, i), at(edge, i));
          const quiet = Math.max(colorDistance(outside, at(edge - 4, i)),
            colorDistance(outside, at(Math.max(0, edge - 8), i)));
          // A soft background is allowed if the boundary is much stronger than its texture.
          if (contrast >= 19 && transition >= 11 && quiet <= Math.max(9, contrast * .35)) {
            agreeing++;
            score += transition;
          }
          if (quiet > 24) details++;
        }
        if (agreeing >= 17 && details <= 4 && (!best || score > best.score)) best = { edge, score };
      }
      if (!best) return;
      // Reject strips with strong artwork or text edges elsewhere inside the proposed margin.
      let busy = 0;
      for (let i = 0; i < span; i++) {
        for (let x = 2; x < best.edge - 3; x++) {
          if (colorDistance(at(x - 1, i), at(x, i)) > 33) { busy++; break; }
        }
      }
      return busy <= 2 ? best.edge : undefined;
    }
    const first = side(false), last = side(true);
    return first !== undefined && last !== undefined && Math.abs(first - last) <= Math.max(3, length * .035)
      ? [first, last] : [0, 0];
  }
  const [left, right] = axis(true);
  const [top, bottom] = axis(false);
  const w = width - left - right, h = height - top - bottom;
  // A near-square result substantially reduces false positives on ordinary video thumbnails.
  if (!(left || top) || w / h < .90 || w / h > 1.11) return;
  return { x: left, y: top, width: w, height: h };
}

export function boundedRect(value: unknown, width: number, height: number) {
  if (!value || typeof value !== 'object') return;
  const { x, y, width: w, height: h } = value as CoverRect;
  if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1 ||
    w > width - x || h > height - y) return;
  return { x, y, width: w, height: h };
}

export function squareBounds(width: number, height: number): CoverRect {
  const size = Math.min(width, height);
  return { x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), width: size, height: size };
}
