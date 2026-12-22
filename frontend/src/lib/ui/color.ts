/** Hue 0 to 360, the rest 0 to 1. */
export type Hsva = { h: number; s: number; v: number; a: number };

/** `#rrggbb`, or `#rrggbbaa` when not opaque. Null for anything that is not a hex colour. */
export function parseHex(text: string): string | null {
  let digits = text.trim().replace(/^#/, '').toLowerCase();
  if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(digits)) return null;
  if (digits.length < 6) digits = [...digits].map((d) => d + d).join('');
  return '#' + (digits.length === 8 && digits.endsWith('ff') ? digits.slice(0, 6) : digits);
}

export function hexToHsva(hex: string): Hsva {
  const full = parseHex(hex) ?? '#000000';
  const channel = (at: number) => parseInt(full.slice(at, at + 2), 16) / 255;
  const [r, g, b] = [channel(1), channel(3), channel(5)];
  const v = Math.max(r, g, b);
  const range = v - Math.min(r, g, b);
  let h = 0;
  if (range > 0) {
    if (v === r) h = (g - b) / range;
    else if (v === g) h = (b - r) / range + 2;
    else h = (r - g) / range + 4;
  }
  return {
    h: (h * 60 + 360) % 360,
    s: v === 0 ? 0 : range / v,
    v,
    a: full.length === 9 ? channel(7) : 1
  };
}

export function hsvaToHex({ h, s, v, a }: Hsva): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  const hex = [channel(5), channel(3), channel(1), a]
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
  return parseHex(hex) ?? '#000000';
}
