// Why an export did not happen, in words for the user.

export class ExportError extends Error {
  constructor(
    message: string,
    /** A smaller size may work. */
    readonly tooLarge = false
  ) {
    super(message);
  }
}

export const photoFailed = (name: string) =>
  new ExportError(
    `The photo “${name}” could not be loaded. Check your connection and try again, or hide or remove it.`
  );

/** The size of the export makes no difference: a photo is always adjusted in full. */
export const adjustFailed = (name: string) =>
  new ExportError(
    `The adjustments of the photo “${name}” could not be applied. Try again, or reset them.`
  );

export const sizeFailed = () =>
  new ExportError('This browser cannot make an image this large. Choose a smaller size.', true);
