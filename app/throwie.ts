// Hand-lettered outlines and reflected highlights in an 80 × 92 design grid.
const letters = {
  J: [
    'M26 34C-4 33 4 2 29 1C61 -2 78 2 75 24L71 57C68 86 49 94 26 91C-9 87 -5 46 13 42Q23 39 29 50L32 34Z',
    'M15 17Q18 9 34 9M9 61Q9 55 13 52',
  ],
  O: [
    'M39 1C89 -4 91 88 41 91C-12 96 -12 6 39 1ZM39 33C33 33 32 60 39 60C46 60 46 32 39 33Z',
    'M13 30Q17 15 30 11M37 9L40 9',
  ],
  N: [
    'M3 71L3 26C3 1 26 -6 38 10L47 26C42 -5 77 -8 77 19L76 72C76 96 53 96 44 82L32 61C39 100 1 100 3 71Z',
    'M11 27Q11 13 22 10M55 18Q55 12 60 10',
  ],
  Y: [
    'M18 54C-22 9 12 -16 29 12L39 31L49 11C65 -16 99 9 57 55L56 71C56 99 14 98 17 70Z',
    'M9 24Q7 14 14 11M54 20L59 11',
  ],
  K: [
    'M3 73L3 19C3 -5 34 -6 33 19L33 33L48 9C64 -12 87 7 65 30L52 43L69 65C88 90 58 102 44 81L33 61L33 74C32 98 2 97 3 73Z',
    'M11 25Q10 12 20 10M50 20Q56 10 61 10',
  ],
  R: [
    'M3 71L3 25Q3 0 36 1C81 -1 87 35 61 49C99 83 66 107 47 80L34 61L34 73C34 98 2 97 3 71ZM34 26L34 39C48 38 48 23 34 26Z',
    'M11 26Q12 11 29 10M36 9L40 9',
  ],
  S: [
    'M40 1C82 -2 85 32 60 31L39 28C38 35 77 32 76 61C76 81 58 93 32 91C-7 89 -6 56 16 60L39 64C40 58 1 60 2 30C3 11 20 2 40 1Z',
    'M11 30Q11 15 30 10M37 9L42 9M10 73L12 70',
  ],
  H: [
    'M3 72L3 19C3 -5 35 -6 35 18L35 32L45 31L45 18C45 -6 78 -6 78 19L77 73C77 98 45 97 45 74L45 59L35 60L35 73C35 98 2 98 3 72Z',
    'M11 25Q10 12 19 10M53 22Q52 12 61 10',
  ],
};

export const wordWidth = 360;
export const rowHeight = 120;

export function paintName(pen: CanvasRenderingContext2D, name: string) {
  const ink = '#052e29';
  pen.lineJoin = pen.lineCap = 'round';
  for (const [row, word] of name.toUpperCase().split(' ').entries()) {
    const shapes = [...word].map(char => {
      const [outline, shine] = letters[char as keyof typeof letters];
      return [new Path2D(outline), new Path2D(shine)];
    });
    // Draw the shared extrusion first, then overlap the faces like wet paint.
    for (const depth of [true, false]) {
      shapes.forEach(([outline, shine], i) => {
        pen.save();
        const x = row === 1 && i === 1 ? 119 : 49 + i * 65;
        pen.translate(x, row * rowHeight + 56 + [0, 3, -2, 2, -1][i]);
        pen.transform(1, 0, -.09, 1, 0, 0);
        pen.rotate([-.07, .05, -.04, .06, -.04][i]);
        pen.translate(-40, -46);
        pen.strokeStyle = ink;
        if (depth) {
          pen.translate(2, 6);
          pen.lineWidth = 10;
          pen.fillStyle = ink;
          pen.stroke(outline);
          pen.fill(outline);
        } else {
          const color = pen.createLinearGradient(0, 0, 10, 94);
          color.addColorStop(0, '#caff92');
          color.addColorStop(.38, '#64fca8');
          color.addColorStop(.75, '#16d69b');
          color.addColorStop(1, '#00947d');
          pen.lineWidth = 9;
          pen.stroke(outline);
          pen.fillStyle = color;
          pen.fill(outline, 'evenodd');
          pen.save();
          pen.clip(outline, 'evenodd');
          pen.translate(-2, -5);
          pen.lineWidth = 5;
          pen.strokeStyle = '#006d6955';
          pen.stroke(outline);
          pen.restore();
          pen.strokeStyle = '#f6ffed';
          pen.lineWidth = 4.5;
          pen.stroke(shine);
        }
        pen.restore();
      });
    }
  }
}
