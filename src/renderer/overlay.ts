// Break overlay: counts down, then reports 'done'. Skip (button or Esc) and Snooze report back
// immediately. Every display shows one; the main process closes them all on the first report.

const params = new URLSearchParams(location.search);
const total = Math.max(1, Number(params.get('seconds') ?? 20));
const snoozeMinutes = Number(params.get('snoozeMinutes') ?? 5);
const startedAt = Number(params.get('startedAt') ?? Date.now());
const primary = params.get('primary') === '1';

const count = document.getElementById('count')!;
const progress = document.querySelector<SVGCircleElement>('.progress')!;
const title = document.getElementById('title')!;
const sub = document.getElementById('sub')!;
const actions = document.getElementById('actions')!;
const snooze = document.getElementById('snooze') as HTMLButtonElement;
const skip = document.getElementById('skip') as HTMLButtonElement;

const circumference = 2 * Math.PI * 54;
progress.style.strokeDasharray = String(circumference);
snooze.textContent = `Snooze ${snoozeMinutes} min`;
if (!primary) actions.classList.add('secondary');

let reported = false;
function report(action: 'done' | 'skip' | 'snooze'): void {
  if (reported) return;
  reported = true;
  void window.lookfar.invoke('break:action', action);
}

snooze.addEventListener('click', () => report('snooze'));
skip.addEventListener('click', () => report('skip'));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') report('skip');
});

function frame(): void {
  const elapsed = (Date.now() - startedAt) / 1000;
  const left = Math.max(0, total - elapsed);
  count.textContent = String(Math.ceil(left));
  progress.style.strokeDashoffset = String(circumference * (elapsed / total));
  if (left > 0) {
    requestAnimationFrame(frame);
    return;
  }
  count.textContent = '✓';
  title.textContent = 'Nice. Back to it.';
  sub.textContent = '';
  actions.classList.add('hidden');
  document.body.classList.add('finished');
  setTimeout(() => report('done'), 1200);
}

requestAnimationFrame(frame);
