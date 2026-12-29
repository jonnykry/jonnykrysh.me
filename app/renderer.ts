import { d, std, tgpu } from 'typegpu';

// Each particle carries a small piece of the original letter outline.
const tile = 3;
const resolution = 4;
const rowHeight = 120;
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

  const { data } = pen.getImageData(0, 0, mask.width, mask.height);
  const alpha = new Uint8Array(mask.width * mask.height);
  const occupied = new Set<number>();
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = data[i * 4 + 3];
    if (alpha[i]) {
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
  return { points, width, alpha };
}

const photoSize = 512;

async function samplePortrait(image: HTMLImageElement) {
  await image.decode();
  const crop = document.createElement('canvas');
  crop.width = crop.height = photoSize;
  const ctx = crop.getContext('2d')!;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
    side, side, 0, 0, photoSize, photoSize);
  const { data } = ctx.getImageData(0, 0, photoSize, photoSize);
  return Uint8Array.from({ length: photoSize ** 2 }, (_, i) => data[i * 4]);
}

export async function createRenderer(canvas: HTMLCanvasElement, name: string, image: HTMLImageElement) {
  const [{ points, width, alpha }, portrait] = await Promise.all([sampleName(name), samplePortrait(image)]);
  // Assign a complete square grid of photo fragments to random parts of the name.
  const grid = Math.floor(Math.sqrt(points.length));
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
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
  texture.write(alpha);
  const mask = texture.createView();
  const photo = root.createTexture({ size: [photoSize, photoSize], format: 'r8unorm' }).$usage('sampled');
  photo.write(portrait);
  const face = photo.createView();
  const sampler = root.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const varying = { light: d.f32, ripple: d.vec2f, joined: d.f32, uv: d.vec2f, local: d.vec2f, photoUV: d.vec2f, dissolve: d.f32 };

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
    let fill = d.f32(1);
    let dissolve = d.f32(1);
    let photoUV = d.vec2f(0);
    let moveX = d.f32(0);
    let moveY = d.f32(0);
    let ripple = d.vec2f(0);
    const mode = animation.$.y;
    const cx = x + u * tile * scale;
    const cy = y + v * tile * scale;
    if (mode === effects.intro && t < 1) {
      const index = d.f32(id);
      const column = index % grid;
      const row = std.floor(index / grid);
      photoUV = d.vec2f((column + u + 0.5) / grid, (row + v + 0.5) / grid);
      const diameter = std.min(292, std.min(viewport.$.x, viewport.$.y) * 0.56);
      const delay = 0.31 + 0.12 * seed + 0.12 * column / grid;
      const travel = std.smoothstep(delay, delay + 0.36, t);
      dissolve = std.smoothstep(delay, delay + 0.11, t);
      fill = std.smoothstep(delay + 0.36, delay + 0.45, t);
      spread = 0.28 * std.sin(travel * 3.14159265);
      const startX = viewport.$.x * 0.5 + ((column + 0.5) / grid - 0.5) * diameter;
      const startY = viewport.$.y * 0.5 + ((row + 0.5) / grid - 0.5) * diameter;
      moveX = (startX - x) * (1 - travel);
      moveY = (startY - y) * (1 - travel);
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
    const push = dissolve * pointer.$.z * (1 - std.smoothstep(0, 74, std.sqrt(dx * dx + dy * dy)));
    const twist = angle + 2.6 * spread;
    const px = x + std.cos(twist) * radius * spread * viewport.$.x + push * (dx + 14 * std.cos(angle)) + moveX;
    const py = y + std.sin(twist) * radius * spread * viewport.$.y + push * (dy + 14 * std.sin(angle)) + moveY;
    const joined = fill * (1 - std.smoothstep(0, 0.15, push));
    const photoTile = std.min(292, std.min(viewport.$.x, viewport.$.y) * 0.56) / grid;
    const side = std.mix(photoTile, std.mix(2.4 + seed, d.f32(tile), joined) * scale, dissolve);
    return {
      position: d.vec4f(2 * (px + u * side) / viewport.$.x - 1, 1 - 2 * (py + v * side) / viewport.$.y, 0, 1),
      light: std.min(1, spread + push) * (0.55 + seed * 0.45),
      ripple,
      joined,
      photoUV,
      dissolve,
      local: d.vec2f(u, v),
      uv: d.vec2f((dot.x + u * tile) / width + 0.5, (dot.y + v * tile) / (2 * rowHeight) + 0.5 + dot.z * 0.25),
    };
  });

  const fragment = tgpu.fragmentFn({ in: varying, out: d.vec4f })(({ light, ripple, joined, local, uv, photoUV, dissolve }) => {
    'use gpu';
    const ink = std.textureSample(mask.$, sampler.$, uv).x;
    const drop = 1 - std.smoothstep(0.28, 0.5, std.length(local));
    const opacity = std.mix(drop, ink, joined);
    const green = std.mix(0.17 + light * 0.59, 0.76, ripple.x);
    const blue = std.mix(0.13 + light * 0.43, std.mix(0.83, 0.32, ripple.y), ripple.x);
    const letter = d.vec4f(0.02 * opacity, green * opacity, blue * opacity, opacity);
    if (dissolve < 1) {
      const gray = std.textureSampleLevel(face.$, sampler.$, photoUV, 0).x;
      const distance = std.length(d.vec2f(photoUV.x - 0.5, photoUV.y - 0.5));
      const coverage = (1 - std.smoothstep(0.495, 0.5, distance)) * std.smoothstep(0, 0.1, animation.$.x);
      const shade = gray * coverage;
      return std.mix(d.vec4f(shade, shade, shade, coverage), letter, dissolve);
    }
    return letter;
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
      pipeline.withColorAttachment({ view: context, clearValue: [0, 0, 0, 0] }).draw(4, points.length);
    },
  };
}
