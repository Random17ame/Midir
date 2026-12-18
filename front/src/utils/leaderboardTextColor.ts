// Display-only palette for the dark leaderboard. Use a conservative background
// brighter than the normal rows to allow for row hover and small text.
const background = [48, 58, 72];
const minimumContrast = 4.5;
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map(value => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const backgroundLuminance = luminance(background);
function readable(rgb: number[]): boolean {
  return (luminance(rgb) + 0.05) / (backgroundLuminance + 0.05) >= minimumContrast;
}
function hex(rgb: number[]): string {
  return '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('');
}

/** Retain the configured hue and saturation, raising HSL lightness only as needed.
 * The settings picker emits hex; support short and alpha hex as well. Text is
 * intentionally opaque. Invalid legacy values fall back to a readable neutral.
 */
export function leaderboardTextColor(color: string): string {
  let value = color.trim().replace(/^#/, '');
  if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return '#d2dbe6';
  if (value.length <= 4) value = [...value].map(c => c + c).join('');
  const rgb = [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16));
  if (readable(rgb)) return hex(rgb);
  const channels = rgb.map(v => v / 255);
  const min = Math.min(...channels), max = Math.max(...channels);
  const chroma = max - min, lightness = (min + max) / 2;
  const saturation = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * lightness - 1));
  // This is the same HSL hue expressed as normalized RGB channel positions.
  const hue = channels.map(v => chroma === 0 ? 0 : (v - min) / chroma);
  for (let step = 1; step <= 100; step++) {
    const l = lightness + (1 - lightness) * step / 100;
    const c = (1 - Math.abs(2 * l - 1)) * saturation;
    const candidate = hue.map(v => Math.round((l - c / 2 + c * v) * 255));
    if (readable(candidate)) return hex(candidate);
  }
  return '#ffffff';
}
