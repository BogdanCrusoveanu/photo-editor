import { parseHex } from './color.ts';

const KEY = 'recent-colors';
const LIMIT = 8;

function stored(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((c) => typeof c === 'string' && parseHex(c) === c).slice(0, LIMIT);
  } catch {
    return [];
  }
}

let list = $state(stored());

export const recentColors = {
  get list(): string[] {
    return list;
  },
  add(color: string) {
    list = [color, ...list.filter((c) => c !== color)].slice(0, LIMIT);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      // Kept until the page is closed.
    }
  }
};
