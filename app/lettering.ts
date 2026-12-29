import { wordmarks } from './wordmarks';

export const wordWidth = 450;
export const rowHeight = 120;
export const studies = Object.entries(wordmarks);
const choice = new URLSearchParams(location.search).get('type');
const selected = studies.find(([key]) => key === choice)?.[1] ?? wordmarks.unbounded;

export function paintName(pen: CanvasRenderingContext2D, design = selected, flat = false) {
  for (const [i, outline] of design.paths.entries()) {
    pen.save();
    pen.translate(0, rowHeight * i);
    const path = new Path2D();
    path.addPath(new Path2D(outline), new DOMMatrix().scale(.1));
    if (flat) {
      pen.fillStyle = '#052d2b';
      pen.fill(path);
      pen.restore();
      continue;
    }
    const gradient = pen.createLinearGradient(0, 10, 0, 96);
    gradient.addColorStop(0, '#24695a');
    gradient.addColorStop(.36, '#0e423c');
    gradient.addColorStop(.8, '#052d2b');
    gradient.addColorStop(1, '#126052');
    // Cast light from the bottom edge, then build up the sidewalls.
    pen.save();
    pen.translate(0, 9);
    pen.shadowColor = '#00e6a8';
    pen.shadowBlur = 9 * pen.getTransform().a;
    pen.fillStyle = '#47ffce';
    pen.fill(path);
    pen.restore();
    for (const [depth, color] of ['#1af0bc', '#00bb91', '#00977c', '#006457', '#00413c', '#002622', '#001d1a', '#001d1a'].entries()) {
      pen.save();
      pen.translate(0, 8 - depth);
      pen.fillStyle = color;
      pen.fill(path);
      pen.restore();
    }
    pen.fillStyle = gradient;
    pen.fill(path);
    pen.clip(path);
    pen.lineWidth = 2.6;
    pen.strokeStyle = '#61edbd77';
    pen.stroke(path);
    pen.restore();
  }
}
