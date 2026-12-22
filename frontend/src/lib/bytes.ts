const UNITS = ['KB', 'MB', 'GB', 'TB'];

/** A size for people, such as "1.5 MB". One KB is 1024 bytes, as the server counts. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes / 1024;
  let unit = 0;
  // 1023.95 and up would be shown as "1024".
  while (value >= 1023.95 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${Math.round(value * 10) / 10} ${UNITS[unit]}`;
}
