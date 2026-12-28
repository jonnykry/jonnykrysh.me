const heading = document.querySelector('h1')!;
const controls = document.querySelector<HTMLElement>('#controls')!;
const toggle = document.querySelector<HTMLButtonElement>('#toggle')!;
const repeat = document.querySelector<HTMLButtonElement>('#repeat')!;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const name = heading.textContent;
heading.setAttribute('aria-label', name);
const characters = Array.from(name, character => {
  const span = document.createElement('span');
  span.textContent = character;
  if (character === ' ') span.className = 'space';
  return span;
});
heading.replaceChildren(...characters);
const letters = characters.filter(span => !span.className);

const effects = [
  { transform: 'translateY(-30px)', color: '#00c18e', stagger: 50 },
  { transform: 'rotateY(180deg)', color: '#0bd968', stagger: 0 },
  { transform: 'rotateX(180deg)', color: '#00c18e', stagger: 200, center: true },
  { transform: 'rotate(-360deg)', color: '#0bd6d9', stagger: 200 },
  { transform: 'translateY(25px) rotate(360deg)', color: '#0bd968', stagger: 200, center: true },
  { transform: 'rotate(360deg)', color: '#0bd968', stagger: 200 },
];

let next = 0;
let animations: Animation[] = [];
let paused = false;

function icon(button: HTMLButtonElement, shape: string, action: string) {
  button.className = shape;
  button.setAttribute('aria-label', `${action} name animation`);
}

function stop() {
  for (const animation of animations) animation.cancel();
  animations = [];
  paused = false;
  icon(toggle, 'play', 'Play');
  icon(repeat, 'repeat', 'Repeat');
}

function play(loop: boolean) {
  const effect = effects[next++ % effects.length];
  animations = letters.map((letter, index) => {
    const step = effect.center ? Math.abs(index - (letters.length - 1) / 2) : index;
    return letter.animate([
      { transform: 'none', color: '#1d1d1d' },
      { transform: effect.transform, color: effect.color },
    ], {
      duration: 2000,
      direction: 'alternate',
      iterations: 2,
      easing: 'ease-in-out',
      delay: step * effect.stagger,
    });
  });
  icon(toggle, 'pause', 'Pause');
  icon(repeat, 'square', 'Stop');
  // The last letter always has the longest delay, including center-out effects.
  const last = animations[animations.length - 1];
  last.onfinish = () => {
    if (!animations.includes(last)) return;
    if (loop) play(true);
    else stop();
  };
}

toggle.onclick = () => {
  if (!animations.length) return play(false);
  paused = !paused;
  for (const animation of animations) {
    if (animation.playState === 'finished') continue;
    if (paused) animation.pause();
    else animation.play();
  }
  if (paused) icon(toggle, 'play', 'Resume');
  else icon(toggle, 'pause', 'Pause');
};
repeat.onclick = () => animations.length ? stop() : play(true);
controls.hidden = false;
reducedMotion.onchange = () => { if (reducedMotion.matches) stop(); };
if (!reducedMotion.matches) play(true);
