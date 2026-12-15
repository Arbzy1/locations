/** WCAG 2 contrast maths for theme tests. Colours are "#rrggbb". */
export type Rgb = [number, number, number];

export const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** `amount` of `top` painted over `behind`, like a 10% tint. */
export const mix = (top: Rgb, behind: Rgb, amount: number): Rgb =>
  top.map((v, i) => v * amount + behind[i] * (1 - amount)) as Rgb;

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
