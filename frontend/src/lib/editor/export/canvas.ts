/**
 * A canvas that is larger than the browser allows stays blank, whatever is drawn on it, without an
 * error. So one pixel is painted and read back, which also tells it from a picture that is empty.
 */
export function isUsable(canvas: HTMLCanvasElement) {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const x = canvas.width - 1;
    const y = canvas.height - 1;
    const before = ctx.getImageData(x, y, 1, 1);
    // Paint that has arrived says enough, and writing it back could shift a see-through colour.
    if (before.data[3]! > 0) return true;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, 1, 1);
    ctx.restore();
    const painted = ctx.getImageData(x, y, 1, 1).data[3] === 255;
    ctx.putImageData(before, x, y);
    return painted;
  } catch {
    return false;
  }
}
