export interface WeightedWord {
  text: string;
  weight: number;
}

export interface PlacedWord extends WeightedWord {
  x: number;
  y: number;
  fontSize: number;
  width: number;
  height: number;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type MeasureText = (text: string, fontSize: number) => number;
const GAP = 4;
const MIN_FONT = 12;

function contains(a: Rect, b: Rect): boolean {
  return b.x >= a.x && b.y >= a.y &&
    b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Pack into maximal empty rectangles so small words fill gaps beside larger
 * ones. All coordinates and collision boxes are CSS pixels. */
function pack(
  words: WeightedWord[], width: number, height: number,
  largestFont: number, measure: MeasureText,
): PlacedWord[] {
  let free: Rect[] = [{ x: 0, y: 0, width, height }];
  const placed: PlacedWord[] = [];
  const maxWeight = words[0].weight;
  for (const word of words) {
    const fontSize = Math.max(MIN_FONT, largestFont * Math.sqrt(word.weight / maxWeight));
    const boxWidth = Math.ceil(measure(word.text, fontSize)) + GAP;
    const boxHeight = Math.ceil(fontSize * 1.08) + GAP;
    let best: Rect | undefined;
    let bestShort = Infinity;
    let bestLong = Infinity;
    for (const rect of free) {
      const dx = rect.width - boxWidth;
      const dy = rect.height - boxHeight;
      if (dx < 0 || dy < 0) continue;
      const short = Math.min(dx, dy);
      const long = Math.max(dx, dy);
      if (short < bestShort || (short === bestShort && long < bestLong)) {
        best = rect;
        bestShort = short;
        bestLong = long;
      }
    }
    if (!best) continue;
    const box = { x: best.x, y: best.y, width: boxWidth, height: boxHeight };
    const next: Rect[] = [];
    for (const rect of free) {
      if (!intersects(rect, box)) { next.push(rect); continue; }
      const right = rect.x + rect.width;
      const bottom = rect.y + rect.height;
      if (box.x > rect.x) next.push({ ...rect, width: box.x - rect.x });
      if (box.x + box.width < right) next.push({ ...rect, x: box.x + box.width, width: right - box.x - box.width });
      if (box.y > rect.y) next.push({ ...rect, height: box.y - rect.y });
      if (box.y + box.height < bottom) next.push({ ...rect, y: box.y + box.height, height: bottom - box.y - box.height });
    }
    free = next.filter((rect, i) => !next.some((other, j) =>
      i !== j && contains(other, rect) && (!contains(rect, other) || j < i),
    ));
    placed.push({ ...word, x: box.x + GAP / 2, y: box.y + GAP / 2,
      fontSize, width: box.width - GAP, height: box.height - GAP });
  }
  return placed;
}

export function normalizeCloudWords(words: WeightedWord[], limit = 50): WeightedWord[] {
  const unique = new Map<string, WeightedWord>();
  for (const word of words) {
    const text = word.text.trim().replace(/\s+/g, " ");
    if (!text || !Number.isFinite(word.weight) || word.weight <= 0) continue;
    const key = text.toLowerCase();
    const previous = unique.get(key);
    // Duplicate rows describe the same measure; summing inflates counts.
    if (!previous || word.weight > previous.weight) unique.set(key, { text, weight: word.weight });
  }
  return [...unique.values()].sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text)).slice(0, limit);
}

export function cloudHeight(width: number, count: number): number {
  const preferred = count <= 12 ? width * 0.23 : count <= 25 ? width * 0.3 : width * 0.38;
  return Math.round(Math.max(count <= 12 ? 150 : 210, Math.min(340, preferred)));
}

/** Find a large type scale that fits the words. Sampling and refinement handle
 * changes in the rectangle packing without assuming perfectly monotonic fit. */
export function layoutWordCloud(
  input: WeightedWord[], width: number, height: number, measure: MeasureText,
): PlacedWord[] {
  const words = normalizeCloudWords(input);
  if (!words.length || width <= GAP || height <= GAP) return [];
  let best = pack(words, width, height, MIN_FONT, measure);
  let bestScale = MIN_FONT;
  const ceiling = Math.min(height / 1.08, 240);
  for (let scale = MIN_FONT + 4; scale <= ceiling; scale += 4) {
    const candidate = pack(words, width, height, scale, measure);
    if (candidate.length > best.length || (candidate.length === best.length && candidate.length === words.length)) {
      best = candidate;
      bestScale = scale;
    }
  }
  if (best.length === words.length) {
    for (let scale = bestScale + 0.5; scale < Math.min(bestScale + 4, ceiling); scale += 0.5) {
      const candidate = pack(words, width, height, scale, measure);
      if (candidate.length === words.length) best = candidate;
    }
  }
  if (!best.length) return [];
  const left = Math.min(...best.map(w => w.x));
  const top = Math.min(...best.map(w => w.y));
  const occupiedWidth = Math.max(...best.map(w => w.x + w.width)) - left;
  const occupiedHeight = Math.max(...best.map(w => w.y + w.height)) - top;
  return best.map(word => ({ ...word,
    x: word.x - left + (width - occupiedWidth) / 2,
    y: word.y - top + (height - occupiedHeight) / 2,
  }));
}
