export type ChangeEvents<T> = {
  /** While the value is changing. */
  onpreview?: (value: T) => void;
  /** Once, when the change is finished. */
  oncommit?: (value: T) => void;
  /** After the old value is back. `onpreview` has been called with it. */
  oncancel?: () => void;
};

/**
 * One user change, from the first preview to commit or cancel. Every preview is followed by exactly
 * one of the two, so the editor can map them to one undo entry.
 */
export function createGesture<T>(
  read: () => T,
  write: (value: T) => void,
  events: () => ChangeEvents<T>
) {
  let start: { value: T } | null = null;

  return {
    /** `always` also reports the value that is there, for when it stands for several that differ. */
    preview(value: T, always = false) {
      if (value === read() && !always) return;
      start ??= { value: read() };
      write(value);
      events().onpreview?.(value);
    },
    commit() {
      if (!start) return;
      start = null;
      events().oncommit?.(read());
    },
    cancel() {
      if (!start) return;
      const { value } = start;
      start = null;
      write(value);
      events().onpreview?.(value);
      events().oncancel?.();
    },
    get active() {
      return start !== null;
    }
  };
}
