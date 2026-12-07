import { test, expect, type Page, type Locator } from '@playwright/test';

/**
 * Does everything fit on a phone? For a range of real phone screens, in English and in a
 * right-to-left language, these tests check that:
 *  - every control is on screen, not covered by anything, and big enough to tap;
 *  - the fixed parts of the page (top bar, legend, timeline, panel...) don't overlap;
 *  - with a country open, enough of the globe stays free to tap the women inside it.
 */

const PHONES = [
  { name: 'small Android 360×640', width: 360, height: 640 },
  { name: 'iPhone SE 375×667', width: 375, height: 667 },
  { name: 'iPhone 390×844', width: 390, height: 844 },
  { name: 'large iPhone 430×932', width: 430, height: 932 },
];
const LANGS = [
  { id: 'en', hash: '' },
  { id: 'fa', hash: 'lang=fa' },
];

/** The smallest tap target allowed, in CSS pixels (a bit under the 44pt guideline, as dense map UIs do). */
const MIN_TAP = 28;
/** With a panel open, at least this share of the screen's height must be free globe. */
const MIN_FREE_GLOBE = 0.35;

async function open(page: Page, hash: string) {
  await page.goto(`./${hash ? `#${hash}` : ''}`);
  await expect(page.locator('#loading')).toHaveClass(/done/, { timeout: 45_000 });
  await page.waitForTimeout(400); // the panel and sheet animations
}

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (l: Locator): Promise<Box> => (await l.boundingBox())!;
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Visible, wholly inside the viewport, and the thing a tap at its centre would actually hit. */
async function expectUsable(page: Page, l: Locator, what: string) {
  await expect(l, `${what} should be visible`).toBeVisible();
  const b = await boxOf(l);
  const vp = page.viewportSize()!;
  expect(b.x, `${what} starts off the left edge`).toBeGreaterThanOrEqual(-0.5);
  expect(b.y, `${what} starts above the top`).toBeGreaterThanOrEqual(-0.5);
  expect(b.x + b.width, `${what} runs off the right edge`).toBeLessThanOrEqual(vp.width + 0.5);
  expect(b.y + b.height, `${what} runs off the bottom`).toBeLessThanOrEqual(vp.height + 0.5);
  const hit = await l.evaluate(el => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!top && (el === top || el.contains(top) || top.contains(el));
  });
  expect(hit, `${what} is covered by another element`).toBe(true);
}

async function expectTappable(page: Page, l: Locator, what: string) {
  await expectUsable(page, l, what);
  const b = await boxOf(l);
  expect(Math.min(b.width, b.height), `${what} is too small to tap (${Math.round(b.width)}×${Math.round(b.height)})`).toBeGreaterThanOrEqual(MIN_TAP);
}

/** None of the visible blocks overlap one another (a pixel of anti-aliasing allowed). */
async function expectNoOverlaps(page: Page, selectors: string[]) {
  const boxes: [string, Box][] = [];
  for (const s of selectors) {
    const l = page.locator(s).first();
    if (await l.isVisible()) boxes.push([s, await boxOf(l)]);
  }
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      expect(overlap(boxes[i][1], boxes[j][1]), `${boxes[i][0]} overlaps ${boxes[j][0]}`).toBeLessThanOrEqual(2);
}

const TOP_PARTS = ['.brand', '.light-switch', '.layers', '.lang-switch', '#selection'];

for (const phone of PHONES) {
  for (const lang of LANGS) {
    test.describe(`${phone.name}, ${lang.id}`, () => {
      test.use({ viewport: { width: phone.width, height: phone.height } });

      test('the world view: every control fits and can be tapped', async ({ page }) => {
        await open(page, lang.hash);
        await page.locator('#intro-close').click();
        for (const b of await page.locator('.light-switch button').all()) await expectTappable(page, b, 'a lighting button');
        for (const b of await page.locator('.layers .chip').all()) await expectTappable(page, b, 'a layer chip');
        for (const b of await page.locator('.lang-switch button').all()) await expectTappable(page, b, 'a language button');
        for (const b of await page.locator('.map-mode button').all()) await expectTappable(page, b, 'the Laws/Vote switch');
        await expectUsable(page, page.locator('.tl-law-label'), 'the law-year marker');
        await expectUsable(page, page.locator('.tl-from'), 'the timeline start handle');
        await expectUsable(page, page.locator('.tl-to'), 'the timeline end handle');
        await expectNoOverlaps(page, [...TOP_PARTS, '.legend', '.timeline', '.credits-link']);
        // The top bar keeps to two rows.
        const top = await boxOf(page.locator('.topbar'));
        expect(top.height, 'the top bar is taller than two rows').toBeLessThanOrEqual(110);
      });

      test('the intro fits between the top bar and the legend', async ({ page }) => {
        await open(page, lang.hash);
        await expectTappable(page, page.locator('#intro-close'), 'the intro close button');
        await expectTappable(page, page.locator('[data-select="ENG,AFG"]'), 'the intro button');
        await expectNoOverlaps(page, [...TOP_PARTS, '.intro', '.legend', '.timeline']);
      });

      test('a country open: the sheet leaves room to pick women on the globe', async ({ page }) => {
        await open(page, ['c=FRA', lang.hash].filter(Boolean).join('&'));
        const vp = page.viewportSize()!;
        const panel = await boxOf(page.locator('#panel'));
        const top = await boxOf(page.locator('.topbar'));
        const free = panel.y - (top.y + top.height);
        expect(free / vp.height, `only ${Math.round(free)}px of globe is free between the top bar and the panel`).toBeGreaterThanOrEqual(MIN_FREE_GLOBE);
        await expectTappable(page, page.locator('#panel-close'), 'the panel close button');
        await expectTappable(page, page.locator('#sheet-grip'), 'the sheet grip');
        await expectTappable(page, page.locator('.sel-chip button'), 'the remove-country button');
        await expectNoOverlaps(page, [...TOP_PARTS, '#panel']);
      });

      test('the sheet opens fully from the grip and drops back when the globe is touched', async ({ page }) => {
        await open(page, ['c=FRA', lang.hash].filter(Boolean).join('&'));
        const peek = (await boxOf(page.locator('#panel'))).height;
        await page.locator('#sheet-grip').tap();
        await page.waitForTimeout(400);
        const full = await boxOf(page.locator('#panel'));
        expect(full.height, 'the sheet did not grow').toBeGreaterThan(peek + 100);
        await expectNoOverlaps(page, [...TOP_PARTS, '#panel']);
        await expectUsable(page, page.locator('.law-range'), 'the law-year slider in the panel');
        // Touch the globe in the strip left above the sheet.
        const top = await boxOf(page.locator('.topbar'));
        await page.locator('#globe').dispatchEvent('pointerdown', { clientX: 20, clientY: Math.min(full.y - 4, top.y + top.height + 2) });
        await page.waitForTimeout(400);
        expect((await boxOf(page.locator('#panel'))).height).toBeLessThan(peek + 2);
      });

      test('comparing two countries fits too', async ({ page }) => {
        await open(page, ['c=ENG,AFG', lang.hash].filter(Boolean).join('&'));
        const vp = page.viewportSize()!;
        const panel = await boxOf(page.locator('#panel'));
        const top = await boxOf(page.locator('.topbar'));
        expect((panel.y - (top.y + top.height)) / vp.height).toBeGreaterThanOrEqual(MIN_FREE_GLOBE * 0.8);
        for (const b of await page.locator('.sel-chip button').all()) await expectTappable(page, b, 'a remove-country button');
        await expectNoOverlaps(page, [...TOP_PARTS, '#panel']);
      });
    });
  }
}
