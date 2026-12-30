/** A half-open span of time [start, end) in epoch milliseconds. */
export interface Range {
  start: number;
  end: number;
}

export const MINUTE = 60_000;

/** Half open, so 10:00–11:00 does not overlap 11:00–12:00. */
export const overlaps = (a: Range, b: Range): boolean => a.start < b.end && b.start < a.end;

export const contains = (outer: Range, inner: Range): boolean => outer.start <= inner.start && inner.end <= outer.end;

/** Sorts and joins ranges that touch or overlap. */
export function merge(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

export function subtract(from: readonly Range[], cuts: readonly Range[]): Range[] {
  let left = merge(from);
  for (const cut of merge(cuts)) {
    left = left.flatMap((r) => {
      if (!overlaps(r, cut)) return [r];
      const parts: Range[] = [];
      if (r.start < cut.start) parts.push({ start: r.start, end: cut.start });
      if (cut.end < r.end) parts.push({ start: cut.end, end: r.end });
      return parts;
    });
  }
  return left;
}
