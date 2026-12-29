import { d, std, tgpu } from 'typegpu';

// Each particle carries a small piece of the original letter outline.
const tile = 3;
const resolution = 4;
const rowHeight = 120;
const burstTime = 0.46;
const trailCount = 160;
const effects = { intro: 0, scatter: 1, ripple: 2, twist: 3, bounce: 4 };

async function sampleName(name: string) {
  const font = '144px Staatliches, sans-serif';
  await document.fonts.load(font, name);
  const mask = document.createElement('canvas');
  const pen = mask.getContext('2d', { willReadFrequently: true })!;
  const words = name.toUpperCase().split(' ');
  pen.font = font;
  const widest = Math.max(...words.map(word => pen.measureText(word).width));
  const width = Math.ceil(widest / tile) * tile + 2 * tile;
  mask.width = width * resolution;
  mask.height = rowHeight * words.length * resolution;
  pen.scale(resolution, resolution);
  pen.font = font;
  pen.textAlign = 'center';
  for (const [index, word] of words.entries()) {
    const metrics = pen.measureText(word);
    const baseline = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
    pen.fillText(word, width / 2, (index + .5) * rowHeight + baseline);
  }

  function readAlpha() {
    const { data } = pen.getImageData(0, 0, mask.width, mask.height);
    const alpha = new Uint8Array(mask.width * mask.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return alpha;
  }
  const original = readAlpha();
  // Give the stacked J a cap aligned with the K below it.
  const first = pen.measureText(words[0]);
  const baseline = (rowHeight + first.actualBoundingBoxAscent - first.actualBoundingBoxDescent) / 2;
  const left = (width - first.width) / 2;
  pen.textAlign = 'left';
  const j = pen.measureText('J');
  pen.fillRect(left + 7, baseline - j.actualBoundingBoxAscent, j.actualBoundingBoxRight - 14, 16);
  const stackedAlpha = readAlpha();
  const occupied = new Set<number>();
  for (let i = 0; i < stackedAlpha.length; i++) {
    if (stackedAlpha[i]) {
      const column = Math.floor((i % mask.width) / (tile * resolution));
      const row = Math.floor(i / (mask.width * tile * resolution));
      occupied.add(row * (width / tile) + column);
    }
  }
  const points = [];
  for (const index of occupied) {
    const x = (index % (width / tile) + .5) * tile;
    const y = (Math.floor(index / (width / tile)) + .5) * tile;
    points.push(d.vec4f(x - width / 2, y % rowHeight - rowHeight / 2, y < rowHeight ? -1 : 1, Math.random()));
  }
  if (!points.length) throw new Error('Unable to sample the heading');
  return { points, width, original, stackedAlpha };
}

export async function createRenderer(canvas: HTMLCanvasElement, name: string) {
  const { points, width, original, stackedAlpha } = await sampleName(name);
  const root = await tgpu.init();
  const context = root.configureContext({ canvas, alphaMode: 'premultiplied' });
  const homes = root.createReadonly(d.arrayOf(d.vec4f, points.length), points);
  const viewport = root.createUniform(d.vec4f);
  const offset = root.createUniform(d.vec2f);
  const animation = root.createUniform(d.vec3f);
  const pointer = root.createUniform(d.vec3f);
  const texture = root.createTexture({
    size: [width * resolution, 2 * rowHeight * resolution],
    format: 'r8unorm',
  }).$usage('sampled');
  let wasStacked: boolean | undefined;
  const mask = texture.createView();
  const sampler = root.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const varying = { light: d.f32, ripple: d.vec2f, joined: d.f32, uv: d.vec2f, local: d.vec2f, fade: d.f32 };

  const vertex = tgpu.vertexFn({
    in: { corner: d.builtin.vertexIndex, id: d.builtin.instanceIndex },
    out: { position: d.builtin.position, ...varying },
  })(({ corner, id }) => {
    'use gpu';
    const dot = homes.$[id];
    const scale = viewport.$.z;
    const x = viewport.$.x * 0.5 + (dot.x + dot.z * offset.$.x) * scale;
    const y = viewport.$.w + (dot.y + dot.z * offset.$.y) * scale;
    const u = d.f32(corner % 2) - 0.5;
    const v = d.f32(corner >= 2 ? 1 : 0) - 0.5;
    const t = animation.$.x;
    const seed = dot.w;
    const angle = seed * 6.2831853;
    const radius = 0.2 + 0.7 * std.fract(seed * 127.31);
    let spread = d.f32(0);
    let size = d.f32(1);
    let fill = d.f32(1);
    let fade = d.f32(1);
    let spark = d.f32(0);
    let moveX = d.f32(0);
    let moveY = d.f32(0);
    let ripple = d.vec2f(0);
    const mode = animation.$.y;
    const cx = x + u * tile * scale;
    const cy = y + v * tile * scale;
    if (mode === effects.intro && t < 1) {
      const peak = viewport.$.w;
      const center = viewport.$.x * 0.5;
      if (t < burstTime) {
        // Each trailing spark follows the rocket's decelerating path a little later.
        const age = d.f32(id) / trailCount;
        const flight = std.max(0, t / burstTime - age * 0.32);
        const rise = (viewport.$.y * 0.92 - peak) * (1 - flight) ** 2;
        moveX = center - x + std.sin(flight * 6.2831853) * 5 + std.sin(angle) * age * 15;
        moveY = peak - y + rise + age * (16 + seed * 24);
        fade = std.smoothstep(0, 0.14, flight) * (1 - age) ** 2;
        size = (id === 0 ? 11 : 1.6 + 3.2 * (1 - age)) / (scale * (2.4 + seed));
        spark = 0.45 + seed * 0.5;
        fill = 0;
      } else {
        // A starburst of distinct rays. The same sparks arc down and land on the glyphs.
        const elapsed = (t - burstTime) / (1 - burstTime);
        const ray = std.floor(seed * 36);
        const direction = ray * (6.2831853 / 36) + 0.055 * std.sin(ray * 7.3)
          + 0.042 * (std.fract(seed * 157) - 0.5);
        const reach = std.min(viewport.$.x * 0.46, peak * 0.92);
        const speed = 0.68 + 0.32 * std.cos(ray * 3.7);
        const travel = 1 - (1 - std.min(1, elapsed * 2.1)) ** 3;
        const distance = reach * travel * speed * (0.18 + 0.82 * std.fract(seed * 93));
        const delay = 0.24 + 0.25 * std.fract(seed * 53.7);
        const drift = 1 - std.smoothstep(delay, delay + 0.42, elapsed);
        moveX = (center - x + std.cos(direction) * distance) * drift;
        moveY = (peak - y + std.sin(direction) * distance + reach * elapsed * elapsed * 0.72) * drift;
        fill = std.smoothstep(delay + 0.42, delay + 0.51, elapsed);
        spark = drift * (0.48 + 0.52 * std.fract(seed * 173));
        size = 1 - drift * (0.15 + 0.47 * seed);
      }
    } else {
      if (mode === effects.scatter) {
        fill = 1 - std.smoothstep(0, 0.1, std.min(t, 1 - t));
        const flight = std.clamp((t - 0.1) / 0.8, 0, 1);
        spread = std.sin(flight * 3.14159265) ** 2 * 0.7;
      } else if (mode === effects.ripple) {
        // Adjacent tiles share the same displacement and color at their edges.
        const phase = cx / viewport.$.x + cy / viewport.$.y * 0.35 - t * 2.5 + 0.55;
        const band = 1 - std.smoothstep(0.05, 0.48, std.abs(phase));
        moveY = std.cos(phase * 12) * band * 22 * scale;
        ripple = d.vec2f(band, std.smoothstep(-0.22, 0.18, phase));
      } else if (mode === effects.twist) {
        // Twist inside the name's aspect ratio to keep the tagline clear.
        const aspect = offset.$.y > 0 ? 1.5 : 5.5;
        const rx = cx - viewport.$.x * 0.5;
        const ry = (cy - viewport.$.w) * aspect;
        const distance = std.sqrt(rx * rx + ry * ry) / scale;
        const pulse = std.abs(animation.$.z);
        const turn = animation.$.z * 5 * std.exp(-distance / 110);
        const shrink = 1 - 0.25 * std.smoothstep(0, 0.65, pulse);
        moveX = (rx * std.cos(turn) - ry * std.sin(turn)) * shrink - rx;
        moveY = ((rx * std.sin(turn) + ry * std.cos(turn)) * shrink - ry) / aspect;
        ripple = d.vec2f(pulse, std.fract(distance / 160));
      } else if (mode === effects.bounce) {
        const localTime = std.clamp((t - 0.32 * cx / viewport.$.x) / 0.68, 0, 1);
        const lift = std.abs(std.sin(localTime * 9.424778)) * (1 - localTime) ** 2;
        moveY = -lift * std.min(76 * scale, viewport.$.w * 0.45);
        ripple = d.vec2f(lift * 1.3, 0.9);
      }
    }
    const dx = x - pointer.$.x;
    const dy = y - pointer.$.y;
    const push = pointer.$.z * (1 - std.smoothstep(0, 74, std.sqrt(dx * dx + dy * dy)));
    const twist = angle + 2.6 * spread;
    const px = x + std.cos(twist) * radius * spread * viewport.$.x + push * (dx + 14 * std.cos(angle)) + moveX;
    const py = y + std.sin(twist) * radius * spread * viewport.$.y + push * (dy + 14 * std.sin(angle)) + moveY;
    const joined = fill * (1 - std.smoothstep(0, 0.15, push));
    const side = size * std.mix(2.4 + seed, d.f32(tile), joined) * scale;
    return {
      position: d.vec4f(2 * (px + u * side) / viewport.$.x - 1, 1 - 2 * (py + v * side) / viewport.$.y, 0, 1),
      light: std.min(1, spark + (spread + push) * (0.55 + seed * 0.45)),
      fade,
      ripple,
      joined,
      local: d.vec2f(u, v),
      uv: d.vec2f((dot.x + u * tile) / width + 0.5, (dot.y + v * tile) / (2 * rowHeight) + 0.5 + dot.z * 0.25),
    };
  });

  const fragment = tgpu.fragmentFn({ in: varying, out: d.vec4f })(({ light, ripple, joined, local, uv, fade }) => {
    'use gpu';
    const ink = std.textureSample(mask.$, sampler.$, uv).x;
    const drop = 1 - std.smoothstep(0.28, 0.5, std.length(local));
    const opacity = std.mix(drop, ink, joined) * fade;
    const green = std.mix(0.17 + light * 0.59, 0.76, ripple.x);
    const blue = std.mix(0.13 + light * 0.43, std.mix(0.83, 0.32, ripple.y), ripple.x);
    return d.vec4f(0.02 * opacity, green * opacity, blue * opacity, opacity);
  });
  const pipeline = root.createRenderPipeline({
    vertex, fragment,
    primitive: { topology: 'triangle-strip' },
    targets: {
      format: navigator.gpu.getPreferredCanvasFormat(),
      blend: {
        color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      },
    },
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
      if (stacked !== wasStacked) {
        texture.write(stacked ? stackedAlpha : original);
        wasStacked = stacked;
      }
      const height = stacked ? 218 : 104;
      const spaceBelow = stacked && w <= 528 ? 280 : 208;
      const scale = Math.max(.4, Math.min(1.85, w * .84 / (stacked ? width : width * 2 + 28), (h - spaceBelow - 20) / height));
      const center = Math.max(32, (h - spaceBelow) / 2);
      viewport.write(d.vec4f(w, h, scale, center));
      offset.write(stacked ? d.vec2f(0, 58) : d.vec2f(width / 2 + 14, 0));
      return center + height * scale / 2 + Math.min(36, h * .05);
    },
    draw(effect: string, progress: number, x: number, y: number, strength: number, twist: number) {
      animation.write(d.vec3f(progress, effects[effect as keyof typeof effects], twist));
      pointer.write(d.vec3f(x, y, strength));
      const count = effect === 'intro' && progress < burstTime ? trailCount : points.length;
      pipeline.withColorAttachment({ view: context, clearValue: [0, 0, 0, 0] }).draw(4, count);
    },
  };
}
