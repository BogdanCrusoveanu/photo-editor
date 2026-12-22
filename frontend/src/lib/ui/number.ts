export type Limits = { min?: number; max?: number; precision?: number };

export function fitNumber(n: number, { min = -Infinity, max = Infinity, precision = 2 }: Limits) {
  const factor = 10 ** precision;
  return Math.min(max, Math.max(min, Math.round(n * factor) / factor));
}

/**
 * Reads a number or a simple sum such as `1080/2`. Accepts a decimal comma and the unit suffix.
 * Returns null for anything else. Does not apply limits.
 */
export function parseNumber(text: string, unit = ''): number | null {
  let source = text.trim();
  if (unit && source.toLowerCase().endsWith(unit.toLowerCase())) {
    source = source.slice(0, -unit.length);
  }
  const tokens = source.replaceAll(',', '.').match(/\d+\.?\d*|\.\d+|[-+*/]|\S/g) ?? [];
  let at = 0;

  function factor(): number {
    const token = tokens[at++];
    if (token === '-') return -factor();
    if (token === '+') return factor();
    return token !== undefined && /\d/.test(token) ? Number(token) : NaN;
  }

  function term(): number {
    let result = factor();
    while (tokens[at] === '*' || tokens[at] === '/') {
      result = tokens[at++] === '*' ? result * factor() : result / factor();
    }
    return result;
  }

  let result = term();
  while (tokens[at] === '+' || tokens[at] === '-') {
    result = tokens[at++] === '+' ? result + term() : result - term();
  }
  return at === tokens.length && Number.isFinite(result) ? result : null;
}
