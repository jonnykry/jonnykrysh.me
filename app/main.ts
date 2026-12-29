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
  const renderer = await createRenderer(
    canvas,
    document.querySelector('h1')!.textContent,
    document.querySelector<HTMLImageElement>('.portrait')!,
  );
  if (!document.documentElement.classList.contains('loading')) {
    renderer.destroy();
    return fallback();
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let effect = 'intro';
  let startTime = performance.now();
  let duration = motion.matches ? 0 : 3800;
  let twistDirection = -1;
  let twistStart = 0;
  let twist = 0;
  let frame = 0;
  let pointer = [-1000, -1000];
  let strength = 0;
  let touching = false;
  const events = new AbortController();
  const options = { signal: events.signal };

  function fail(error: unknown) {
    if (events.signal.aborted) return;
    events.abort();
    canvasObserver.disconnect();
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
    if (effect === 'twist' && progress < 1) {
      // Ease from the last visible turn to the new peak, then unwind.
      const pulse = Math.sin(Math.PI * progress) ** 2;
      twist = twistDirection * pulse + (progress < .5 ? twistStart * (1 - pulse) : 0);
    } else {
      twist = 0;
    }
    strength = touching ? 1 : strength * .84;
    if (strength < .005) strength = 0;
    try {
      renderer.draw(effect, progress, pointer[0], pointer[1], strength, twist);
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
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    page.style.setProperty('--below-name', `${renderer.resize()}px`);
    requestFrame();
  }

  // WebKit can initially report the default 300×150 canvas before applying
  // the fullscreen styles. That correction doesn't trigger a window resize.
  const canvasObserver = new ResizeObserver(resize);

  effects.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    effects.querySelector('[data-active]')?.removeAttribute('data-active');
    button.setAttribute('data-active', '');
    effect = button.dataset.effect!;
    if (effect === 'twist') {
      twistStart = twist;
      twistDirection *= -1;
    }
    duration = effect === 'twist' ? 3600 : 1800;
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
  window.addEventListener('pageshow', resize, options);
  renderer.device.lost.then(fail);
  renderer.device.addEventListener('uncapturederror', fail, options);
  page.classList.add('stage');
  links.hidden = true;
  canvas.hidden = false;
  canvasObserver.observe(canvas);
  document.documentElement.classList.remove('loading');
}

start().catch(fallback);
