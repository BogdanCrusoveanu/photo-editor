// The fonts that were chosen last, which the list shows on top. Kept in the browser.

const KEY = 'recent-fonts';
const LIMIT = 4;

function stored(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((f) => typeof f === 'string').slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

let list = $state(stored());

export const recentFonts = {
  get list(): string[] {
    return list;
  },
  add(key: string) {
    list = [key, ...list.filter((other) => other !== key)].slice(0, LIMIT);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      // Kept until the page is closed.
    }
  }
};
