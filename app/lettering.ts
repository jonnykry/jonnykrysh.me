import { customUnbounded, wordmarks } from './wordmarks';

export const wordWidth = 450;
export const rowHeight = 120;
export const studies = Object.entries(wordmarks);
const params = new URLSearchParams(location.search);
const choice = params.get('type');
const selected = studies.find(([key]) => key === choice)?.[1] ?? customUnbounded;

export const lineSpacing = selected.pitch;

export function paintName(pen: CanvasRenderingContext2D, design = selected, shadow = !params.has('flat'), pitch = rowHeight) {
  for (const [i, outline] of design.paths.entries()) {
    pen.save();
    pen.translate(0, pitch * i);
    const path = new Path2D();
    path.addPath(new Path2D(outline), new DOMMatrix().scale(.1));
    if (shadow) {
      pen.save();
      pen.translate(3, 5);
      pen.fillStyle = '#72cdb0';
      pen.fill(path);
      pen.restore();
    }
    pen.fillStyle = '#052d2b';
    pen.fill(path);
    pen.restore();
  }
}
