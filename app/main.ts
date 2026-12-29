const page = document.querySelector('main')!;
const canvas = document.querySelector('canvas')!;
const effects = document.querySelector<HTMLElement>('#effects')!;
const links = document.querySelector('nav')!;

function fallback(error?: unknown) {
  if (error) console.warn('WebGPU unavailable, using the original homepage.', error);
  page.classList.remove('stage');
  document.documentElement.classList.remove('loading');
  links.hidden = false;
  canvas.hidden = effects.hidden = true;
  void import('./fallback');
}

async function start() {
  if (!navigator.gpu) return fallback();
  const { createRenderer } = await import('./renderer');
  const renderer = await createRenderer(canvas, document.querySelector('h1')!.textContent);
  if (!document.documentElement.classList.contains('loading')) {
    renderer.destroy();
    return fallback();
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let effect = 'replay';
  let startTime = performance.now();
  let duration = motion.matches ? 0 : 2700;
  let frame = 0;
  let pointer = [-1000, -1000];
  let strength = 0;
  let touching = false;
  const events = new AbortController();
  const options = { signal: events.signal };

  function fail(error: unknown) {
    if (events.signal.aborted) return;
    events.abort();
    cancelAnimationFrame(frame);
    renderer.destroy();
    fallback(error);
  }

  function requestFrame() {
    if (!frame && !events.signal.aborted) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    const progress = duration ? Math.min(1, Math.max(0, (now - startTime) / duration)) : 1;
    strength = touching ? 1 : strength * .84;
    if (strength < .005) strength = 0;
    try {
      renderer.draw(effect, progress, pointer[0], pointer[1], strength);
    } catch (error) {
      fail(error);
      return;
    }
    if (progress === 1) {
      links.hidden = effects.hidden = false;
      effects.querySelector('[data-active]')?.removeAttribute('data-active');
    }
    if (progress < 1 || (!touching && strength)) requestFrame();
  }

  function resize() {
    page.style.setProperty('--below-name', `${renderer.resize()}px`);
    requestFrame();
  }

  effects.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    effects.querySelector('[data-active]')?.removeAttribute('data-active');
    button.setAttribute('data-active', '');
    effect = button.dataset.effect!;
    duration = effect === 'replay' ? 2700 : 1800;
    startTime = performance.now();
    requestFrame();
  }, options);
  function interact(event: PointerEvent) {
    if (motion.matches) return;
    touching = true;
    pointer = [event.clientX, event.clientY];
    requestFrame();
  }
  canvas.addEventListener('pointermove', interact, options);
  canvas.addEventListener('pointerdown', interact, options);
  for (const type of ['pointerleave', 'pointerup', 'pointercancel']) {
    canvas.addEventListener(type, () => {
      touching = false;
      requestFrame();
    }, options);
  }
  motion.addEventListener('change', () => {
    duration = strength = 0;
    touching = false;
    requestFrame();
  }, options);
  window.addEventListener('resize', resize, options);
  window.addEventListener('pageshow', requestFrame, options);
  renderer.device.lost.then(fail);
  renderer.device.addEventListener('uncapturederror', fail, options);
  page.classList.add('stage');
  links.hidden = true;
  canvas.hidden = false;
  resize();
  document.documentElement.classList.remove('loading');
}

start().catch(fallback);
