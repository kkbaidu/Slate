import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
const block = (selector: string): Record<string, string> => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} in tokens.css`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};

/** WCAG 2 relative luminance. */
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const shops = ['tangerine', 'teal', 'berry'];
const looks = shops.flatMap((accent) => [false, true].map((dark) => {
  const colours = {
    ...block(':root'),
    ...(accent === 'tangerine' ? {} : block(`[data-accent=${accent}]`)),
    ...(dark ? block('[data-theme=dark]') : {}),
    ...(dark && accent !== 'tangerine' ? block(`[data-theme=dark][data-accent=${accent}]`) : {}),
  };
  return { name: `${accent}, ${dark ? 'dark' : 'light'}`, colours };
}));

// [text, background] pairs the components use.
const TEXT = [['ink', 'bg'], ['ink', 'card'], ['ink', 'tint'], ['soft', 'bg'], ['soft', 'card'], ['on-accent', 'accent'],
  ['accent-text', 'accent-wash'], ['accent-text', 'card'], ['danger', 'card'], ['danger', 'bg'], ['good-text', 'good-wash']] as const;

describe.each(looks)('$name', ({ colours }) => {
  it.each(TEXT)('%s on %s passes WCAG AA for text', (text, ground) => {
    expect(ratio(colours[text]!, colours[ground]!)).toBeGreaterThanOrEqual(4.5);
  });
  it('has a focus ring that shows against the page', () => {
    expect(ratio(colours['accent-text']!, colours.bg!)).toBeGreaterThanOrEqual(3);
  });
});
