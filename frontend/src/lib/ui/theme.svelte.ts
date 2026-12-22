export type Theme = 'system' | 'light' | 'dark';

const KEY = 'theme';

function stored(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // Storage can be blocked. Follow the system then.
  }
  return 'system';
}

function apply(theme: Theme) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

const initial = stored();
let current = $state<Theme>(initial);
apply(initial);

export const theme = {
  get value(): Theme {
    return current;
  },
  set value(next: Theme) {
    current = next;
    apply(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // The choice then lasts until the page is closed.
    }
  }
};
