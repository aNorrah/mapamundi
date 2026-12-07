/**
 * The timeline: a range slider along the bottom of the screen.
 *
 * It starts at "all time". Drag either handle to narrow the window (down to `minSpan` years),
 * drag the window itself to scrub through history, or click the track to jump there.
 * Behind it, a histogram shows how many women Wikidata remembers alive in each decade.
 *
 * A small marker (▼) above the track shows which year the map is coloured for: the year of laws,
 * or of the vote (setMarker switches). It can be dragged on its own, anywhere that data exists
 * inside the window; the window's edges push it.
 *
 * Thin pink lines mark events for the selected countries (the year women won the vote).
 *
 * The axis is logarithmic in "years before now", so recent centuries get room: on a straight
 * line, 4,500 years would squeeze the whole 20th century into a few pixels.
 */
import { t, fmtYear } from './i18n';
export { fmtYear };

export type Span = { from: number; to: number; all: boolean };

type Histogram = { from: number; step: number; alive: number[] };

const K = 60; // log offset in years: how much the most recent decades are spread out


/** What the ▼ marker stands for: the years it can take, its label, and who hears it move. */
export type Marker = { from: number; to: number; onChange: (year: number | null) => void; label?: (y: number) => string; aria?: string };

export function createTimeline(root: HTMLElement, opts: {
  min: number;
  max: number;
  minSpan: number;
  histogram: Histogram;
  onChange: (span: Span) => void;
  /** Years with law data, and what to do when the law year changes (null: none in the window). */
  law: Marker;
}) {
  const { min, max, minSpan } = opts;
  let marker: Marker = opts.law;
  const markLabel = (y: number) => (marker.label ? marker.label(y) : t('Laws {y}', { y }));
  const L0 = Math.log(K), L1 = Math.log(max - min + K);
  /** Year → position on the track, 0 (oldest) to 1 (now). */
  const xOf = (y: number) => 1 - (Math.log(max - y + K) - L0) / (L1 - L0);
  const yearAt = (x: number) => max + K - Math.exp(L0 + (1 - Math.min(1, Math.max(0, x))) * (L1 - L0));

  // Time runs left to right in every language, so the track keeps its direction in Dari and Pashto.
  root.innerHTML = `
    <div class="tl-head">
      <span class="tl-label" aria-live="polite"></span>
      <span class="tl-count"></span>
      <button class="tl-reset" type="button" hidden>${t('Show all time')}</button>
    </div>
    <div class="tl-track" dir="ltr">
      <div class="tl-law" role="slider" tabindex="0" aria-label="${t('Year of laws shown on the map')}"><span class="tl-law-label"></span></div>
      <div class="tl-marks" aria-hidden="true"></div>
      <svg class="tl-hist" preserveAspectRatio="none" aria-hidden="true"><path class="tl-hist-all"/></svg>
      <div class="tl-window">
        <div class="tl-handle tl-from" role="slider" tabindex="0" aria-label="${t('Start year')}"></div>
        <div class="tl-handle tl-to" role="slider" tabindex="0" aria-label="${t('End year')}"></div>
      </div>
    </div>
    <div class="tl-ticks" dir="ltr" aria-hidden="true"></div>`;
  const q = <T extends Element>(s: string) => root.querySelector(s) as T;
  const track = q<HTMLElement>('.tl-track'), win = q<HTMLElement>('.tl-window');
  const hFrom = q<HTMLElement>('.tl-from'), hTo = q<HTMLElement>('.tl-to');
  const law = q<HTMLElement>('.tl-law'), lawLabel = q<HTMLElement>('.tl-law-label');
  const label = q<HTMLElement>('.tl-label'), count = q<HTMLElement>('.tl-count'), reset = q<HTMLButtonElement>('.tl-reset');

  // Histogram: women alive per decade, on a log scale so the thin early centuries still show.
  {
    const { from, step, alive } = opts.histogram;
    const top = Math.log10(1 + Math.max(...alive));
    let d = 'M0,1';
    alive.forEach((n, i) => {
      const y = from + i * step;
      if (y < min || y > max) return;
      d += `L${xOf(y).toFixed(4)},${(1 - Math.log10(1 + n) / top).toFixed(4)}`;
    });
    d += 'L1,1Z';
    const svg = q<SVGSVGElement>('.tl-hist');
    svg.setAttribute('viewBox', '0 0 1 1');
    q('.tl-hist-all').setAttribute('d', d);
    svg.insertAdjacentHTML('afterbegin', `<title>${t('Women on Wikidata alive in each decade (log scale)')}</title>`);
  }

  // Ticks, thinned so labels never collide.
  const ticks = q<HTMLElement>('.tl-ticks');
  const placeTicks = () => {
    const w = track.clientWidth;
    let last = -Infinity;
    ticks.innerHTML = [-2000, -1000, -500, 0, 500, 1000, 1500, 1700, 1800, 1900, 1950, 2000]
      .filter(y => y > min && y < max)
      .map(y => ({ y, px: xOf(y) * w }))
      .filter(k => (k.px - last >= 64 ? ((last = k.px), true) : false))
      .map(k => `<span style="left:${k.px}px">${fmtYear(k.y)}</span>`)
      .join('');
  };

  let from = min, to = max;
  const isAll = () => from <= min + 0.5 && to >= max - 0.5;

  // ---- law year marker ----
  let lawYear: number | null = marker.to;
  /** Law years available inside the window, or null if the window has none. */
  const lawRange = (): [number, number] | null => {
    const a = Math.max(marker.from, Math.ceil(from)), b = Math.min(marker.to, Math.floor(to));
    return a <= b ? [a, b] : null;
  };
  function placeLaw(year: number | null, notify = true) {
    const r = lawRange();
    const next = r ? Math.min(r[1], Math.max(r[0], Math.round(year ?? r[1]))) : null;
    law.hidden = next === null;
    if (next !== null) {
      law.style.left = `${xOf(next) * 100}%`;
      lawLabel.textContent = markLabel(next);
      law.setAttribute('aria-valuenow', String(next));
    }
    if (next !== lawYear) {
      lawYear = next;
      if (notify) marker.onChange(lawYear);
    }
  }

  let frame = 0;
  function update(notify = true) {
    win.style.left = `${xOf(from) * 100}%`;
    win.style.width = `${(xOf(to) - xOf(from)) * 100}%`;
    const all = isAll();
    root.classList.toggle('narrowed', !all);
    label.textContent = all ? t('All time') : `${fmtYear(from)} – ${to >= max - 0.5 ? t('today') : fmtYear(to)}`;
    reset.hidden = all;
    hFrom.setAttribute('aria-valuenow', String(Math.round(from)));
    hFrom.setAttribute('aria-valuetext', fmtYear(from));
    hTo.setAttribute('aria-valuenow', String(Math.round(to)));
    hTo.setAttribute('aria-valuetext', fmtYear(to));
    placeLaw(lawYear ?? marker.to, notify); // the window's edges push the marker along
    if (notify && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        opts.onChange({ from: Math.round(from), to: Math.round(to), all: isAll() });
      });
    }
  }

  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  function setFrom(y: number) { from = clamp(y, min, to - minSpan); }
  function setTo(y: number) { to = clamp(y, from + minSpan, max); }
  /** Move the window, keeping its length in years. */
  function moveTo(start: number) {
    const span = to - from;
    from = clamp(start, min, max - span);
    to = from + span;
  }

  const xAt = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    return (e.clientX - r.left) / r.width;
  };
  let drag: null | { kind: 'from' | 'to' | 'move'; grab: number } = null;
  track.addEventListener('pointerdown', e => {
    const t = e.target as HTMLElement;
    const y = yearAt(xAt(e));
    if (t === hFrom) drag = { kind: 'from', grab: 0 };
    else if (t === hTo) drag = { kind: 'to', grab: 0 };
    else {
      // From "all time", a click on the track starts a 100-year window there; otherwise the
      // window jumps to centre on the click (or is grabbed where it was clicked).
      if (isAll()) { from = clamp(y - minSpan / 2, min, max - minSpan); to = from + minSpan; }
      else if (t !== win) moveTo(y - (to - from) / 2);
      drag = { kind: 'move', grab: y - from };
      update();
    }
    track.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  track.addEventListener('pointermove', e => {
    if (!drag) return;
    const y = yearAt(xAt(e));
    if (drag.kind === 'from') setFrom(y);
    else if (drag.kind === 'to') setTo(y);
    else moveTo(y - drag.grab);
    update();
  });
  // The law marker drags on its own (and doesn't start a window drag underneath).
  let lawDrag = false;
  law.addEventListener('pointerdown', e => {
    lawDrag = true;
    law.setPointerCapture(e.pointerId);
    e.stopPropagation();
    e.preventDefault();
  });
  law.addEventListener('pointermove', e => { if (lawDrag) placeLaw(yearAt(xAt(e))); });
  law.addEventListener('pointerup', () => { lawDrag = false; });
  law.addEventListener('keydown', e => {
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (d && lawYear !== null) { placeLaw(lawYear + d); e.preventDefault(); }
  });
  const end = () => { drag = null; };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);

  // Keyboard: arrows on a handle move that end by a tenth of the window (min 10 years).
  for (const [h, set] of [[hFrom, setFrom], [hTo, setTo]] as const) {
    h.addEventListener('keydown', e => {
      const step = Math.max(10, (to - from) / 10) * (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0);
      if (!step) return;
      set((h === hFrom ? from : to) + step);
      update();
      e.preventDefault();
    });
  }

  reset.onclick = () => { from = min; to = max; update(); };
  new ResizeObserver(placeTicks).observe(track);
  update(false);

  return {
    /** Set the law year from elsewhere (the country panel). If it's outside the window, the
     *  window slides to include it. */
    setLawYear(year: number) {
      const y = Math.min(marker.to, Math.max(marker.from, Math.round(year)));
      if (y < from || y > to) { moveTo(y < from ? y : y - (to - from)); update(); }
      placeLaw(y); // announces the change if the year moved
    },
    get lawYear() { return lawYear; },
    /** Make the marker stand for something else (laws or the vote), starting at `year`.
     *  Returns the year it settled on (null if none fits the window). Doesn't call onChange. */
    setMarker(m: Marker, year: number | null) {
      marker = m;
      law.setAttribute('aria-label', m.aria ?? t('Year of laws shown on the map'));
      placeLaw(year, false);
      return lawYear;
    },
    /** Set the window (e.g. from a shared link). */
    setSpan(a: number, b: number) {
      from = clamp(Math.min(a, b), min, max - minSpan);
      to = clamp(Math.max(b, from + minSpan), from + minSpan, max);
      update();
    },
    /** Mark years on the axis (e.g. when women won the vote in the selected countries). */
    setMarks(marks: { year: number; label: string }[]) {
      q<HTMLElement>('.tl-marks').innerHTML = marks
        .filter(m => m.year >= min && m.year <= max)
        .map((m, i) => `<span class="tl-mark${i % 2 ? ' alt' : ''}" style="left:${xOf(m.year) * 100}%" title="${m.label.replace(/"/g, '&quot;')}"><b>${m.label.replace(/</g, '&lt;')}</b></span>`)
        .join('');
    },
    /** Show how many of something are in the window, next to the years. */
    setCount(text: string) { count.textContent = text; },
  };
}
