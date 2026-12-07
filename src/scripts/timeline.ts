/**
 * The timeline: a range slider along the bottom of the screen.
 *
 * It starts at "all time". Drag either handle to narrow the window (down to `minSpan` years),
 * drag the window itself to scrub through history, or click the track to jump there.
 * Behind it, a filled curve shows women's share of the people Wikidata records as born in each
 * decade; the dashed line is parity, 50%. A raw count would only rise with the size of the
 * record, while the share shows who was remembered. Hovering the track reads out that decade.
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
import { t, fmt, fmtYear, digits } from './i18n';
export { fmtYear };

export type Span = { from: number; to: number; all: boolean };

/** Women's share (0–1) of the people on Wikidata born in each decade; null where too few are
 *  recorded. `reliable` is false where the share is a rough estimate pooled from nearby decades. */
export type Share = { from: number; step: number; share: (number | null)[]; people: number[]; reliable: boolean[] };

const SHARE_TOP = 0.6; // the share line's scale: 0 at the bottom of the track, 60% at the top

const K = 60; // log offset in years: how much the most recent decades are spread out


/** What the ▼ marker stands for: the years it can take, its label, and who hears it move. */
export type Marker = { from: number; to: number; onChange: (year: number | null) => void; label?: (y: number) => string; aria?: string };

export function createTimeline(root: HTMLElement, opts: {
  min: number;
  max: number;
  minSpan: number;
  share: Share;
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
      <svg class="tl-hist" aria-hidden="true"><path class="tl-share-fill"/><line class="tl-parity" x1="0"/><path class="tl-share"/><path class="tl-share-thin"/></svg>
      <div class="tl-hover"></div>
      <span class="tl-parity-label" aria-hidden="true">${digits('50%')}</span>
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

  // Women's share of the people on Wikidata born each decade: a filled curve. Where the record
  // is thin the line is dashed (a rough estimate); where it's too thin to say, there's a gap.
  // It's drawn in real pixels and redrawn when the track resizes. (A 1×1 drawing stretched to
  // the track's width lost pieces of itself whenever the browser repainted part of it.)
  const shareY = (v: number) => 1 - Math.min(v, SHARE_TOP) / SHARE_TOP;
  const hist = q<SVGSVGElement>('.tl-hist');
  hist.insertAdjacentHTML('afterbegin', `<title>${t("Women's share of the people on Wikidata born in each decade")}</title>`);
  q<HTMLElement>('.tl-parity-label').style.top = `${shareY(0.5) * 100}%`;
  /** The curve's points as fractions of the track: [x, y, reliable], null for a gap. */
  const sharePts: ([number, number, boolean] | null)[] = (() => {
    const { from, step, share, reliable } = opts.share;
    return share.map((v, i) => {
      const y = from + i * step + step / 2;
      return v === null || y < min || y > max ? null : [xOf(y), shareY(v), reliable[i]];
    });
  })();
  let drawnW = 0, drawnH = 0;
  const drawShare = () => {
    const W = track.clientWidth, H = track.clientHeight;
    if (!W || !H || (W === drawnW && H === drawnH)) return;
    drawnW = W; drawnH = H;
    hist.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const P = (x: number, y: number) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`;
    let fill = '', run: string[] = [], x0 = 0, x1 = 0;
    const line = { solid: '', dashed: '' };
    // The line is built from runs of one kind. A stretch between two decades is solid only if
    // both stand on their own; otherwise it's dashed.
    let seg: string[] = [], segKind: keyof typeof line = 'solid', prevOk = false;
    const endSeg = () => { if (seg.length > 1) line[segKind] += 'M' + seg.join('L'); seg = []; };
    const flush = () => {
      if (run.length) fill += `M${P(x0, 1)}L${run.join('L')}L${P(x1, 1)}Z`;
      run = [];
      endSeg();
    };
    for (const p of sharePts) {
      if (!p) { flush(); continue; }
      const [x, y, ok] = p, pt = P(x, y);
      if (!run.length) x0 = x;
      x1 = x;
      run.push(pt);
      if (seg.length) {
        const kind: keyof typeof line = prevOk && ok ? 'solid' : 'dashed';
        if (seg.length > 1 && kind !== segKind) { const last = seg[seg.length - 1]; endSeg(); seg = [last]; }
        segKind = kind;
      }
      seg.push(pt);
      prevOk = ok;
    }
    flush();
    q('.tl-share').setAttribute('d', line.solid);
    q('.tl-share-thin').setAttribute('d', line.dashed);
    q('.tl-share-fill').setAttribute('d', fill);
    const par = q('.tl-parity'), py = (shareY(0.5) * H).toFixed(1);
    par.setAttribute('x2', String(W));
    par.setAttribute('y1', py);
    par.setAttribute('y2', py);
  };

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
      law.style.setProperty('--x', String(xOf(next))); // keeps the label inside the track at the ends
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
      if (isAll()) { const w = Math.max(minSpan, 100); from = clamp(y - w / 2, min, max - w); to = from + w; }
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
  // Hover: a hairline, and the numbers for that decade in place of the window's summary.
  // The hairline is a plain element over the graph, not part of the SVG: changing the SVG on
  // every mouse move made browsers repaint the stretched graph in pieces, erasing parts of it.
  const hover = q<HTMLElement>('.tl-hover');
  let countText = '';
  const decadeText = (y: number) => {
    const d = Math.floor(y / 10) * 10;
    const s = opts.share;
    const i = Math.floor((d - s.from) / s.step);
    const sh = s.share[i], n = fmt(s.people[i] ?? 0);
    const p = sh == null ? '' : digits(`${Math.round(sh * 100)}%`);
    const text = !s.people[i]
      ? t('Wikidata records no one born in these years')
      : sh == null
      ? t('Wikidata records only {n} people born in these years, too few to tell the share', { n })
      : s.reliable[i]
        ? t('Women are {p} of the {n} people on Wikidata born in these years', { p, n })
        : t('Women are roughly {p} of the people on Wikidata born around then. Wikidata records only {n} born in these years, too few to be sure', { p, n });
    return `${fmtYear(d)}–${fmtYear(d + 9)} · ${text}`;
  };
  track.addEventListener('pointermove', e => {
    if (drag || lawDrag || e.pointerType === 'touch') return;
    const x = Math.min(1, Math.max(0, xAt(e)));
    hover.style.left = `${x * 100}%`;
    hover.style.display = 'block';
    count.textContent = decadeText(yearAt(x));
    count.classList.add('hovering');
  });
  track.addEventListener('pointerleave', () => {
    hover.style.display = 'none';
    count.textContent = countText;
    count.classList.remove('hovering');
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
  new ResizeObserver(() => { placeTicks(); drawShare(); }).observe(track);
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
    setCount(text: string) { countText = text; if (!count.classList.contains('hovering')) count.textContent = text; },
  };
}
