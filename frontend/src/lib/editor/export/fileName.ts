// The name of the downloaded file, from the name of the design.

/** Windows keeps these for devices, with any extension. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const MAX_LENGTH = 100;

/** Without the extension. Never empty. */
export function fileName(name: string) {
  // What Windows, macOS or Linux do not allow, and characters that are not seen. Tabs and line
  // breaks become spaces first, and the gaps that are left are closed last.
  const allowed = name
    .replace(/\s/g, ' ')
    .replace(/[<>:"/\\|?*]|\p{Cc}|\p{Cf}|\p{Cs}/gu, '')
    .replace(/ +/g, ' ');
  // A dot at the start hides a file, and Windows drops dots and spaces at the end.
  const trimmed = [...allowed.replace(/^[. ]+/, '')]
    .slice(0, MAX_LENGTH)
    .join('')
    .replace(/[. ]+$/, '');
  if (!trimmed) return 'design';
  return DEVICE.test(trimmed) ? `_${trimmed}` : trimmed;
}
