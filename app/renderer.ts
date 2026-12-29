import { d, std, tgpu } from 'typegpu';

// Record each dot relative to its word's center so the same buffer works
// for a single line on desktop and two lines in portrait orientation.
async function sampleName(name: string) {
  const font = '144px Staatliches, sans-serif';
  await document.fonts.load(font, name);
  const mask = document.createElement('canvas');
  const pen = mask.getContext('2d', { willReadFrequently: true })!;
  const points = [];
  let width = 0;
  for (const [index, word] of name.toUpperCase().split(' ').entries()) {
    pen.font = font;
    const metrics = pen.measureText(word);
    mask.width = Math.ceil(metrics.width);
    mask.height = Math.ceil(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent);
    pen.font = font;
    pen.fillText(word, 0, metrics.actualBoundingBoxAscent);
    width = Math.max(width, mask.width);
    const { data } = pen.getImageData(0, 0, mask.width, mask.height);
    for (let y = 0; y < mask.height; y += 3) {
      for (let x = 0; x < mask.width; x += 3) {
        if (data[(y * mask.width + x) * 4 + 3] < 128) continue;
        points.push(d.vec4f(x - mask.width / 2, y - mask.height / 2, index * 2 - 1, Math.random()));
      }
    }
  }
  if (!points.length) throw new Error('Unable to sample the heading');
  return { points, width };
}

export async function createRenderer(canvas: HTMLCanvasElement, name: string) {
  const { points, width } = await sampleName(name);
  const root = await tgpu.init();
  const context = root.configureContext({ canvas, alphaMode: 'premultiplied' });
  const homes = root.createReadonly(d.arrayOf(d.vec4f, points.length), points);
  const viewport = root.createUniform(d.vec4f);
  const offset = root.createUniform(d.vec2f);
  const animation = root.createUniform(d.vec2f);
  const pointer = root.createUniform(d.vec3f);

  const vertex = tgpu.vertexFn({
    in: { corner: d.builtin.vertexIndex, id: d.builtin.instanceIndex },
    out: { position: d.builtin.position, light: d.f32 },
  })(({ corner, id }) => {
    'use gpu';
    const dot = homes.$[id];
    const scale = viewport.$.z;
    const x = viewport.$.x * 0.5 + (dot.x + dot.z * offset.$.x) * scale;
    const y = viewport.$.w + (dot.y + dot.z * offset.$.y) * scale;
    const t = animation.$.x;
    const seed = dot.w;
    const angle = seed * 6.2831853;
    const radius = 0.2 + 0.7 * std.fract(seed * 127.31);
    const delay = 0.32 * std.fract(seed * 53.7) + 0.14 * x / viewport.$.x;
    const arrival = std.smoothstep(delay, delay + 0.54, t);
    let spread = 1 - arrival;
    let size = std.smoothstep(delay, delay + 0.13, t);
    let wave = d.f32(0);
    if (animation.$.y > 0.5) {
      size = 1;
      spread = std.sin(t * 3.14159265) ** 2 * 0.7;
      if (animation.$.y > 1.5) {
        spread = 0;
        const phase = x / viewport.$.x + y / viewport.$.y * 0.35 - t * 2.5 + 0.55;
        wave = std.cos(phase * 12) * (1 - std.smoothstep(0, 0.5, std.abs(phase)));
      }
    }
    const dx = x - pointer.$.x;
    const dy = y - pointer.$.y;
    const push = pointer.$.z * (1 - std.smoothstep(0, 74, std.sqrt(dx * dx + dy * dy)));
    const twist = angle + 2.6 * spread;
    const px = x + std.cos(twist) * radius * spread * viewport.$.x + push * (dx + 14 * std.cos(angle));
    const py = y + std.sin(twist) * radius * spread * viewport.$.y + push * (dy + 14 * std.sin(angle)) + wave * 22 * scale;
    const side = size * 2.72 * scale;
    const u = d.f32(corner % 2) - 0.5;
    const v = d.f32(corner >= 2 ? 1 : 0) - 0.5;
    return {
      position: d.vec4f(2 * (px + u * side) / viewport.$.x - 1, 1 - 2 * (py + v * side) / viewport.$.y, 0, 1),
      light: std.min(1, spread + std.abs(wave) + push) * (0.55 + seed * 0.45),
    };
  });

  const fragment = tgpu.fragmentFn({ in: { light: d.f32 }, out: d.vec4f })(({ light }) => {
    'use gpu';
    return d.vec4f(0.02, 0.17 + light * 0.59, 0.13 + light * 0.43, 1);
  });
  const pipeline = root.createRenderPipeline({
    vertex, fragment,
    primitive: { topology: 'triangle-strip' },
    targets: { format: navigator.gpu.getPreferredCanvasFormat() },
  });
  await pipeline.initAsync();

  return {
    device: root.device,
    destroy: () => root.destroy(),
    resize() {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const ratio = Math.min(devicePixelRatio, 2, root.device.limits.maxTextureDimension2D / Math.max(w, h));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      const stacked = h > w && w < 900;
      const height = stacked ? 218 : 104;
      const scale = Math.min(1.85, w * .84 / (stacked ? width : width * 2 + 28), (h - 156) / height);
      const center = (h - 144) / 2;
      viewport.write(d.vec4f(w, h, scale, center));
      offset.write(stacked ? d.vec2f(0, 58) : d.vec2f(width / 2 + 14, 0));
      return center + height * scale / 2 + Math.min(36, h * .05);
    },
    draw(effect: string, progress: number, x: number, y: number, strength: number) {
      animation.write(d.vec2f(progress, effect === 'ripple' ? 2 : effect === 'scatter' ? 1 : 0));
      pointer.write(d.vec3f(x, y, strength));
      pipeline.withColorAttachment({ view: context, clearValue: [0, 0, 0, 0] }).draw(4, points.length);
    },
  };
}
