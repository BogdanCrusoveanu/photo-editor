// Whether the PNG creator looks for the subject by itself. Kept in the browser.

const KEY = 'suggest-automatically';

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

let on = $state(stored());

export const autoSuggest = {
  get on(): boolean {
    return on;
  },
  set on(next: boolean) {
    on = next;
    try {
      localStorage.setItem(KEY, next ? 'on' : 'off');
    } catch {
      // Kept until the page is closed.
    }
  }
};
