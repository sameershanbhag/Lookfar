// Stats window: today's numbers as tiles, two 7-day charts (one series each, so no legend),
// hover/focus tooltips, and a table view with every value.
import { DaySummary, niceMax } from '../shared/stats-summary';

interface StatsPayload {
  days: DaySummary[];
  minPerMinute: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT_H = 130;
const TOP = 20;
const AXIS_BAND = 22;
const LEFT = 30;
const RIGHT = 10;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent.appendChild(node);
  return node;
}

const asDate = (key: string) => new Date(`${key}T12:00:00`);
const weekday = (key: string) => asDate(key).toLocaleDateString(undefined, { weekday: 'short' });
const longDay = (key: string) =>
  asDate(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const rate = (v: number | null) => (v === null ? '–' : v.toFixed(1));

// ---- tooltip ---------------------------------------------------------------------------

const tooltip = document.getElementById('tooltip')!;

function showTooltip(
  anchor: { x: number; y: number },
  value: string,
  label: string,
  detail: string,
) {
  const row = document.createElement('div');
  row.className = 'row';
  const key = document.createElement('span');
  key.className = 'key';
  const strong = document.createElement('strong');
  strong.textContent = value;
  const name = document.createElement('span');
  name.textContent = label;
  row.append(key, strong, name);
  const sub = document.createElement('div');
  sub.className = 'muted';
  sub.textContent = detail;
  tooltip.replaceChildren(row, sub);
  tooltip.hidden = false;
  const box = tooltip.getBoundingClientRect();
  const x = Math.min(window.innerWidth - box.width - 8, Math.max(8, anchor.x - box.width / 2));
  const y = anchor.y - box.height - 10 < 8 ? anchor.y + 14 : anchor.y - box.height - 10;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

function hideTooltip() {
  tooltip.hidden = true;
}

/** Tooltip anchor: the pointer when there is one, else the top centre of the focused element. */
function anchorFor(event: Event, target: Element): { x: number; y: number } {
  if (event instanceof PointerEvent) return { x: event.clientX, y: event.clientY };
  const r = target.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + 8 };
}

// ---- shared axis -------------------------------------------------------------------------

interface Frame {
  svg: SVGSVGElement;
  width: number;
  band: number;
  cx: (i: number) => number;
  y: (v: number) => number;
}

function frame(container: HTMLElement, days: DaySummary[], max: number, label: string): Frame {
  container.replaceChildren();
  const width = Math.max(280, container.clientWidth);
  const height = TOP + PLOT_H + AXIS_BAND;
  const svg = svgEl(
    'svg',
    { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': label },
    container,
  );
  const band = (width - LEFT - RIGHT) / days.length;
  const y = (v: number) => TOP + PLOT_H - (v / max) * PLOT_H;
  const cx = (i: number) => LEFT + band * i + band / 2;

  const ticks = Number.isInteger(max / 2) ? [0, max / 2, max] : [0, max];
  for (const t of ticks) {
    if (t > 0)
      svgEl('line', { class: 'grid', x1: LEFT, x2: width - RIGHT, y1: y(t), y2: y(t) }, svg);
    const text = svgEl('text', { x: LEFT - 6, y: y(t) + 4, 'text-anchor': 'end' }, svg);
    text.textContent = String(t);
  }
  days.forEach((d, i) => {
    const text = svgEl('text', { x: cx(i), y: TOP + PLOT_H + 16, 'text-anchor': 'middle' }, svg);
    text.textContent = i === days.length - 1 ? 'Today' : weekday(d.date);
  });
  return { svg, width, band, cx, y };
}

function baseline(f: Frame) {
  svgEl(
    'line',
    { class: 'baseline', x1: LEFT, x2: f.width - RIGHT, y1: f.y(0), y2: f.y(0) },
    f.svg,
  );
}

/** A focusable band over one day: the hover and keyboard target, bigger than the mark. */
function hitBand(
  f: Frame,
  i: number,
  label: string,
  on: (e: Event, el: Element) => void,
  off: () => void,
) {
  const hit = svgEl(
    'rect',
    {
      class: 'hit',
      x: LEFT + f.band * i,
      y: TOP,
      width: f.band,
      height: PLOT_H,
      tabindex: 0,
      role: 'img',
      'aria-label': label,
    },
    f.svg,
  );
  hit.addEventListener('pointerenter', (e) => on(e, hit));
  hit.addEventListener('pointermove', (e) => on(e, hit));
  hit.addEventListener('focus', (e) => on(e, hit));
  hit.addEventListener('pointerleave', off);
  hit.addEventListener('blur', off);
}

// ---- charts ------------------------------------------------------------------------------

/** Column with a 4px rounded top and a square base. */
function columnPath(x: number, top: number, w: number, base: number): string {
  const r = Math.min(4, w / 2, base - top);
  return `M${x},${base} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + w - r},${top} Q${x + w},${top} ${x + w},${top + r} L${x + w},${base} Z`;
}

function drawBreaks(container: HTMLElement, days: DaySummary[]) {
  const max = niceMax(Math.max(...days.map((d) => d.breaksTaken)));
  const total = days.reduce((a, d) => a + d.breaksTaken, 0);
  const f = frame(container, days, max, `Breaks taken per day, last 7 days: ${total} in all.`);
  const w = Math.min(24, f.band * 0.5);
  const columns: (SVGPathElement | null)[] = days.map((d, i) =>
    d.breaksTaken > 0
      ? svgEl(
          'path',
          { class: 'column', d: columnPath(f.cx(i) - w / 2, f.y(d.breaksTaken), w, f.y(0)) },
          f.svg,
        )
      : null,
  );
  baseline(f);

  const today = days.length - 1;
  if (days[today].breaksTaken > 0) {
    const label = svgEl(
      'text',
      {
        class: 'value-label',
        x: f.cx(today),
        y: f.y(days[today].breaksTaken) - 6,
        'text-anchor': 'middle',
      },
      f.svg,
    );
    label.textContent = String(days[today].breaksTaken);
  }

  days.forEach((d, i) => {
    hitBand(
      f,
      i,
      `${longDay(d.date)}: ${d.breaksTaken} breaks taken`,
      (e, el) => {
        columns[i]?.classList.add('active');
        showTooltip(
          anchorFor(e, el),
          String(d.breaksTaken),
          d.breaksTaken === 1 ? 'break taken' : 'breaks taken',
          `${longDay(d.date)} · ${d.breaksShown} shown, ${d.breaksSkipped} skipped, ${d.breaksSnoozed} snoozed`,
        );
      },
      () => {
        columns[i]?.classList.remove('active');
        hideTooltip();
      },
    );
  });
}

function drawBlinks(container: HTMLElement, days: DaySummary[], threshold: number) {
  const values = days.map((d) => d.blinkPerMinute);
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) {
    container.replaceChildren();
    const p = document.createElement('p');
    p.className = 'subtitle';
    p.textContent = 'No blink samples yet. Turn on Blink Check in the Lookfar menu.';
    container.append(p);
    return;
  }
  const max = niceMax(Math.max(threshold, ...known) * 1.15);
  const f = frame(
    container,
    days,
    max,
    `Average blinks per minute per day, last 7 days. Nudge threshold ${threshold}.`,
  );
  baseline(f);

  // Reference line: full width, under the data line. Its label goes where the last point is not.
  const refY = f.y(threshold);
  svgEl('line', { class: 'reference', x1: LEFT, x2: f.width - RIGHT, y1: refY, y2: refY }, f.svg);
  let lastIndex = -1;
  values.forEach((v, i) => {
    if (v !== null) lastIndex = i;
  });
  const lastY = f.y(values[lastIndex]!);
  const close = Math.abs(lastY - refY) < 18;
  const refLabelBelow = close && lastY < refY;
  const valueLabelBelow = close && lastY >= refY;
  const refLabel = svgEl(
    'text',
    { x: f.width - RIGHT, y: refLabelBelow ? refY + 13 : refY - 5, 'text-anchor': 'end' },
    f.svg,
  );
  refLabel.textContent = `Nudge below ${threshold}`;

  // The line, broken where a day has no samples.
  let d = '';
  values.forEach((v, i) => {
    if (v === null) return;
    d += `${i > 0 && values[i - 1] !== null ? 'L' : 'M'}${f.cx(i)},${f.y(v)} `;
  });
  svgEl('path', { class: 'line', d: d.trim() }, f.svg);
  values.forEach((v, i) => {
    if (v !== null) svgEl('circle', { class: 'marker', cx: f.cx(i), cy: f.y(v), r: 4 }, f.svg);
  });
  const end = svgEl(
    'text',
    {
      class: 'value-label',
      x: f.cx(lastIndex),
      y: valueLabelBelow ? lastY + 18 : lastY - 9,
      'text-anchor': 'middle',
    },
    f.svg,
  );
  end.textContent = rate(values[lastIndex]);

  const crosshair = svgEl(
    'line',
    { class: 'crosshair', x1: 0, x2: 0, y1: TOP, y2: TOP + PLOT_H, visibility: 'hidden' },
    f.svg,
  );
  days.forEach((day, i) => {
    hitBand(
      f,
      i,
      `${longDay(day.date)}: ${day.blinkPerMinute === null ? 'no samples' : `${rate(day.blinkPerMinute)} blinks per minute`}`,
      (e, el) => {
        crosshair.setAttribute('x1', String(f.cx(i)));
        crosshair.setAttribute('x2', String(f.cx(i)));
        crosshair.setAttribute('visibility', 'visible');
        showTooltip(
          anchorFor(e, el),
          rate(day.blinkPerMinute),
          'blinks/min',
          `${longDay(day.date)} · ${day.blinkSamples} sample${day.blinkSamples === 1 ? '' : 's'}, ${day.nudges} nudge${day.nudges === 1 ? '' : 's'}`,
        );
      },
      () => {
        crosshair.setAttribute('visibility', 'hidden');
        hideTooltip();
      },
    );
  });
}

// ---- tiles and table ---------------------------------------------------------------------

function setText(id: string, text: string) {
  document.getElementById(id)!.textContent = text;
}

function render(data: StatsPayload) {
  const today = data.days[data.days.length - 1];
  setText('taken', String(today.breaksTaken));
  setText('taken-note', `of ${today.breaksShown} reminder${today.breaksShown === 1 ? '' : 's'}`);
  setText('skipped', String(today.breaksSkipped));
  setText('skipped-note', `${today.breaksSnoozed} snoozed`);
  setText('blinks', today.blinkPerMinute === null ? '–' : String(Math.round(today.blinkPerMinute)));
  setText(
    'blinks-note',
    today.blinkSamples === 0
      ? 'no samples yet'
      : `${today.blinkSamples} sample${today.blinkSamples === 1 ? '' : 's'}`,
  );

  drawBreaks(document.getElementById('breaks-chart')!, data.days);
  drawBlinks(document.getElementById('blink-chart')!, data.days, data.minPerMinute);

  const body = document.getElementById('table-body')!;
  body.replaceChildren(
    ...data.days.map((d) => {
      const tr = document.createElement('tr');
      for (const cell of [
        longDay(d.date),
        d.breaksShown,
        d.breaksTaken,
        d.breaksSkipped,
        d.breaksSnoozed,
        rate(d.blinkPerMinute),
        d.nudges,
      ]) {
        const td = document.createElement('td');
        td.textContent = String(cell);
        tr.append(td);
      }
      return tr;
    }),
  );
}

const toggle = document.getElementById('toggle-table') as HTMLButtonElement;
const tableWrap = document.getElementById('table-wrap')!;
toggle.addEventListener('click', () => {
  tableWrap.hidden = !tableWrap.hidden;
  toggle.setAttribute('aria-expanded', String(!tableWrap.hidden));
  toggle.textContent = tableWrap.hidden ? 'Show as table' : 'Hide table';
});

let last: StatsPayload | null = null;
async function refresh() {
  last = await window.lookfar.invoke<StatsPayload>('stats:get');
  render(last);
}

window.addEventListener('focus', () => void refresh());
window.addEventListener('resize', () => last && render(last));
setInterval(() => void refresh(), 60_000);
void refresh();
