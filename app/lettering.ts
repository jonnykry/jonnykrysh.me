import { paths } from './kanit';

export const wordWidth = 450;
// Each word is sampled in its own 120px-high strip, then stacked at its type-designed pitch.
export const rowHeight = 120;
export const lineSpacing = 104;

export function paintName(pen: CanvasRenderingContext2D) {
  for (const [i, outline] of paths.entries()) {
    pen.save();
    pen.translate(0, rowHeight * i);
    const path = new Path2D();
    path.addPath(new Path2D(outline), new DOMMatrix().scale(.1));
    pen.save();
    pen.translate(3, 5);
    pen.fillStyle = '#72cdb0';
    pen.fill(path);
    pen.restore();
    pen.fillStyle = '#052d2b';
    pen.fill(path);
    pen.restore();
  }
}
