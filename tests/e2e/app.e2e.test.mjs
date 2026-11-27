// End-to-end: real browsers against the local static server.
// Profiles: desktop Chrome, Android (Pixel 7, Chrome), iPhone 13 (WebKit = the engine behind Chrome on iOS).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdirSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright-core';
import { startServer } from '../serve.mjs';
import * as C from '../../core.js';
import { synthDeck, SYNTH_PROJECT, deps, synthPortrait } from '../helpers/fixtures.mjs';
import { validatorAvailable, validatePptx } from '../helpers/validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '../out');
const REAL = process.env.REAL_PPTX || '';            // optional private deck, never stored in the repo
const REAL_MANIFEST = process.env.REAL_MANIFEST || '';
const TMP = mkdtempSync(join(tmpdir(), 'oct-e2e-'));
const T = 240_000;
mkdirSync(OUT, { recursive: true });

// headless Chrome has no GPU: give it software WebGL (MediaPipe's segmenter needs a WebGL context)
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const PROFILES = [
  { name: 'desktop-chrome', engine: chromium, launch: { channel: 'chrome', args: GL }, ctx: { viewport: { width: 1366, height: 900 } } },
  { name: 'android-pixel7-chrome', engine: chromium, launch: { channel: 'chrome', args: GL }, ctx: { ...devices['Pixel 7'] } },
  { name: 'iphone13-webkit', engine: webkit, launch: {}, ctx: { ...devices['iPhone 13'] } },
].filter(p => !process.env.E2E_PROFILE || process.env.E2E_PROFILE.split(',').includes(p.name));

let server, base, synthFile, D, photoFiles;
before(async () => {
  server = await startServer(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  synthFile = join(TMP, 'synthetic.pptx');
  writeFileSync(synthFile, await synthDeck());
  photoFiles = [0, 1, 2].map(i => { const f = join(TMP, `face${i}.png`); writeFileSync(f, synthPortrait({ hue: i, opaque: i === 1 })); return f; });
  D = await deps();
});
after(() => server?.close());

// The app's CSP forbids eval, so Playwright's waitForFunction (which evals) can't run: poll with evaluate instead.
async function waitFor(page, fn, arg, { timeout = 30000, polling = 200 } = {}) {
  const t0 = Date.now();
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() - t0 > timeout) throw new Error(`waitFor timed out after ${timeout}ms: ${fn.toString().slice(0, 120)}`);
    await new Promise(r => setTimeout(r, polling));
  }
}

const IGNORED_CONSOLE = /XNNPACK|^INFO:|Graph successfully started/;
const allDone = (page, expected) => waitFor(page, (n) => {
  const ppl = window.App.state.slides.flatMap(s => s.people);
  return ppl.length === n && ppl.every(p => /^(Xong|Lỗi)/.test(p.status)) && !window.App.isBusy();
}, expected, { timeout: T * 0.8, polling: 250 });   // shorter than the test timeout, so the failing step is named

// click/tap auto-scroll and re-resolve the element, so re-rendered lists don't cause 'detached' flakes
async function press(page, locator, touch) { return touch ? locator.tap() : locator.click(); }

for (const P of PROFILES) {
  describe(`e2e · ${P.name}`, { timeout: T * 4 }, () => {
    let browser, ctx, page, errors = [], requests = [], touch = !!P.ctx.hasTouch, skipReason = null;
    before(async () => {
      try { browser = await P.engine.launch({ headless: true, ...P.launch }); }
      catch (e) { skipReason = `cannot launch ${P.name}: ${e.message.split('\n')[0]}`; return; }
      ctx = await browser.newContext({ ...P.ctx, acceptDownloads: true });
      page = await ctx.newPage();
      page.on('console', m => { if (m.type() === 'error' && !IGNORED_CONSOLE.test(m.text())) errors.push(m.text()); });
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('dialog', d => d.accept());
      page.on('request', r => requests.push({ url: r.url(), method: r.method(), body: r.postData() }));
    });
    after(async () => { await browser?.close(); });
    const guard = (t) => { if (skipReason) { t.skip(skipReason); return true; } return false; };

    test('loads with no errors and no horizontal scroll', { timeout: T }, async (t) => {
      if (guard(t)) return;
      await page.goto(base);
      await page.waitForSelector('body[data-ready="1"]');
      const { sw, vw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
      assert.ok(sw <= vw + 1, `page is ${sw}px wide in a ${vw}px viewport`);
      const exportBtn = await page.locator('#btnExport').boundingBox();
      assert.ok(exportBtn && exportBtn.x >= 0 && exportBtn.x + exportBtn.width <= vw + 1, 'export button visible without scrolling');
      if (touch) {
        const small = await page.evaluate(() => [...document.querySelectorAll('header button, header .btn')].filter(b => b.getBoundingClientRect().height < 40).length);
        assert.equal(small, 0, 'touch targets >= 40px');
        const fs = await page.evaluate(() => getComputedStyle(document.querySelector('#slideTitle')).fontSize);
        assert.equal(fs, '16px', 'inputs >= 16px (no iOS zoom on focus)');
      }
      assert.deepEqual(errors, []);
    });

    test('in-browser self-test passes', { timeout: T }, async (t) => {
      if (guard(t)) return;
      await page.goto(base + '?selftest=1');
      await page.waitForSelector('body[data-selftest]', { timeout: T });
      const rows = await page.$$eval('[data-testid=selftest-row]', els => els.map(e => ({ ok: e.dataset.ok === 'true', text: e.innerText.replace(/\s+/g, ' ') })));
      const failed = rows.filter(r => !r.ok);
      assert.equal(failed.length, 0, failed.map(f => f.text).join('\n'));
      assert.equal(rows.length, 9, 'all self-test rows ran');
      await page.locator('#btnTestClose').click();
    });

    test('import a PPTX: every slide, person and portrait comes through', { timeout: T }, async (t) => {
      if (guard(t)) return;
      await page.goto(base);
      await page.setInputFiles('#filePptx', synthFile);
      const total = SYNTH_PROJECT.slides.flatMap(s => s.people).length;
      await allDone(page, total);
      assert.equal(await page.locator('[data-testid=slide-item]').count(), SYNTH_PROJECT.slides.length);
      const state = await page.evaluate(() => window.App.state.slides.map(s => ({ title: s.title, hasLeader: s.hasLeader, names: s.people.map(p => p.name), ok: s.people.every(p => p.status.startsWith('Xong')) })));
      state.forEach((s, i) => {
        assert.equal(s.title, SYNTH_PROJECT.slides[i].title);
        assert.equal(s.hasLeader, SYNTH_PROJECT.slides[i].hasLeader);
        assert.deepEqual(s.names, SYNTH_PROJECT.slides[i].people.map(p => C.normName(p.name)));
        assert.ok(s.ok, `slide ${i + 1}: all portraits processed`);
      });
      assert.equal(await page.locator('[data-testid=person]').count(), SYNTH_PROJECT.slides[0].people.length);
      assert.equal(await page.locator('img[data-testid=stage-photo]').count(), SYNTH_PROJECT.slides[0].people.length);
      assert.equal(await page.locator('#slideWarn').innerText(), '');
    });

    test('portraits are 900px with an exact gray background', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const res = await page.evaluate(async () => {
        const out = [];
        const gray = window.App.C.resolveBg(window.App.state.settings.bg).colors[0].match(/\w\w/g).map(h => parseInt(h, 16));
        for (const p of window.App.state.slides.flatMap(s => s.people)) {
          const im = await createImageBitmap(p.out.blob), c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
          const g = c.getContext('2d'); g.drawImage(im, 0, 0);
          const corners = [[3, 3], [im.width - 4, 3]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]);
          out.push({ w: im.width, h: im.height, ok: corners.every(px => px.every((v, i) => Math.abs(v - gray[i]) <= 3)), corners });
        }
        return out;
      });
      for (const r of res) { assert.equal(r.w, 900); assert.equal(r.h, 900); assert.ok(r.ok, `corners ${JSON.stringify(r.corners)}`); }
    });

    test('edit name, reorder, toggle leader and adjust a portrait — preview follows', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const first = page.locator('[data-testid=person]').first();
      await first.locator('.f-name').fill('Mr. Đã Đổi Tên');
      await waitFor(page, () => document.querySelector('#stage').innerText.includes('Mr. Đã Đổi Tên'));
      const second = page.locator('[data-testid=person]').nth(1);
      const secondName = await second.locator('.f-name').inputValue();
      await press(page, second.locator('.b-down'), touch);
      assert.equal(await page.locator('[data-testid=person]').nth(2).locator('.f-name').inputValue(), secondName);
      await press(page, page.locator('[data-testid=slide-item]').nth(2), touch);
      assert.equal(await page.locator('#slideLeader').isChecked(), false);
      await press(page, page.locator('#slideLeader'), touch);
      assert.equal(await page.evaluate(() => window.App.state.slides[2].hasLeader), true);
      await press(page, page.locator('[data-testid=slide-item]').nth(0), touch);
      const card = page.locator('[data-testid=person]').first();
      const before = await card.locator('.thumb').getAttribute('src');
      await press(page, card.locator('.adj > summary'), touch);
      await card.locator('.a-zoom').fill('1.4');
      await waitFor(page, (b) => document.querySelector('[data-testid=person] .thumb').getAttribute('src') !== b, before, { timeout: 20000 });
      assert.equal(await page.evaluate(() => window.App.state.slides[0].people[0].adj.zoom), 1.4);
    });

    test('export PPTX: downloadable, valid, and contains the edits', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#btnExport'), touch)]);
      assert.equal(dl.suggestedFilename(), 'org-chart.pptx');
      const file = join(TMP, `${P.name}.pptx`); await dl.saveAs(file);
      const back = await C.parsePptx(readFileSync(file), D);
      assert.equal(back.slides.length, SYNTH_PROJECT.slides.length);
      assert.equal(back.slides[0].people[0].name, 'Mr. Đã Đổi Tên');
      assert.equal(back.slides[2].hasLeader, true);
      assert.ok(back.slides.flatMap(s => s.people).every(p => p.image && p.image.mime === 'image/jpeg'));
      if (validatorAvailable()) assert.match(validatePptx(file), /PASSED/);
    });

    test('download assets zip: portraits, cutouts and manifest', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#btnZip'), touch)]);
      const zip = await D.JSZip.loadAsync(readFileSync(await dl.path()));
      const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
      const total = SYNTH_PROJECT.slides.flatMap(s => s.people).length;
      assert.equal(names.filter(n => /^slide\d+\/\d\d_.+\.jpg$/.test(n)).length, total);
      assert.equal(names.filter(n => /^slide\d+\/cutout\/\d\d_.+\.png$/.test(n)).length, total);
      const man = JSON.parse(await zip.file('manifest.json').async('string'));
      assert.equal(man.slides[0].people[0].name, 'Mr. Đã Đổi Tên');
    });

    test('save project, reload page, reopen project', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#btnSaveProject'), touch)]);
      const file = join(TMP, `${P.name}.json`); await dl.saveAs(file);
      const savedNames = await page.evaluate(() => window.App.state.slides.map(s => s.people.map(p => p.name)));
      await page.reload(); await page.waitForSelector('body[data-ready="1"]');
      await page.setInputFiles('#fileProject', file);
      await allDone(page, savedNames.flat().length);
      assert.deepEqual(await page.evaluate(() => window.App.state.slides.map(s => s.people.map(p => p.name))), savedNames);
      assert.equal(await page.evaluate(() => window.App.state.slides[0].people[0].adj.zoom), 1.4, 'per-person adjustments kept');
    });

    test('privacy notice is shown and says no upload / no server', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const txt = await page.locator('[data-testid=privacy]').innerText();
      for (const w of ['không upload', 'không có máy chủ', '100%']) assert.ok(txt.includes(w), `missing "${w}"`);
      assert.ok(await page.locator('#privacyBadge').isVisible());
    });

    test('each tab has its own shareable URL; back/forward switch tabs', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const dialogs = []; const onDialog = (d) => dialogs.push(`${d.message()} ${d.defaultValue()}`); page.on('dialog', onDialog);
      for (const tab of ['avatar', 'new', 'slides']) {
        await page.goto(base + '#' + tab); await page.waitForSelector('body[data-ready="1"]');
        assert.equal(await page.evaluate(() => document.body.dataset.tab), tab, `#${tab} opens that tab`);
        assert.equal(await page.locator(`#tab-${tab}`).getAttribute('aria-selected'), 'true');
      }
      await page.goto(base + '?tab=avatar'); await page.waitForSelector('body[data-ready="1"]');
      assert.equal(await page.evaluate(() => document.body.dataset.tab), 'avatar', 'legacy ?tab= still works');
      await page.goto(base); await page.waitForSelector('body[data-ready="1"]');
      assert.ok(page.url().endsWith('#slides'), 'default tab gets a URL too');
      await press(page, page.locator('#tab-new'), touch);
      assert.ok(page.url().endsWith('#new'));
      await press(page, page.locator('#tab-avatar'), touch);
      assert.ok(page.url().endsWith('#avatar'));
      await page.goBack(); await waitFor(page, () => document.body.dataset.tab === 'new');
      await page.goForward(); await waitFor(page, () => document.body.dataset.tab === 'avatar');
      assert.match(await page.title(), /Ảnh chân dung/);
      if (P.engine === chromium) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
      await press(page, page.locator('#btnShareTab'), touch);
      const origin = new URL(base).origin;
      let shown = '';
      for (let i = 0; i < 30 && !(shown.includes(origin) && shown.includes('#avatar')); i++) { await page.waitForTimeout(100); shown = (await page.locator('#statusText').innerText()) + dialogs.join(' '); }
      assert.ok(shown.includes(new URL(base).origin) && shown.includes('#avatar'), `share link offered: ${shown}`);
      page.off('dialog', onDialog);
      await press(page, page.locator('#tab-slides'), touch);
    });

    test('new-deck tab: add pages, each with its own layout, people count and style', { timeout: T }, async (t) => {
      if (guard(t)) return;
      await press(page, page.locator('#tab-new'), touch);
      await press(page, page.locator('[data-theme=navy-gold]'), touch);           // deck-wide theme
      await press(page, page.locator('#ndShape [data-shape=rounded]'), touch);    // deck-wide avatar shape
      const pages = () => page.locator('[data-testid=nd-page]');
      assert.equal(await pages().count(), 2, 'starts with two sample pages');
      // page 1: tree, 5 people (default) — retitle
      await press(page, pages().nth(0).locator('.pick'), touch);
      await page.locator('#ndTitle').fill('BAN LÃNH ĐẠO');
      // page 3: added (inherits page 1's settings: 5 people), grid, +3 people, own theme + square photos
      await press(page, page.locator('[data-testid=nd-add]'), touch);
      assert.equal(await pages().count(), 3);
      await page.locator('#ndTitle').fill('MIỀN NAM');
      await press(page, page.locator('#ndLayouts [data-layout=grid]'), touch);
      for (let i = 0; i < 3; i++) await press(page, page.locator('#ndPerPlus'), touch);
      await page.locator('#ndPageTheme').selectOption('emerald');
      await press(page, page.locator('#ndPageShape [data-shape=square]'), touch);
      // page 4: duplicate of page 3, then switch to branches without leader
      await press(page, pages().nth(2).locator('.dup'), touch);
      assert.equal(await pages().count(), 4);
      await press(page, page.locator('#ndLayouts [data-layout=branches]'), touch);
      await press(page, page.locator('#ndLeader'), touch);
      // move page 4 up to position 2, delete the old sample page (now 3rd)
      await press(page, pages().nth(3).locator('.up'), touch);   // [p1, sample, p4, p3]
      await press(page, pages().nth(2).locator('.up'), touch);   // [p1, p4, sample, p3]
      await press(page, pages().nth(2).locator('.del'), touch);
      assert.equal(await page.locator('#ndWarn').innerText(), '');
      assert.match(await page.locator('[data-testid=nd-create]').innerText(), /3 trang/);
      await press(page, page.locator('[data-testid=nd-create]'), touch);
      await waitFor(page, () => document.body.dataset.tab === 'slides');
      const st = await page.evaluate(() => ({ slides: window.App.state.slides.map(s => ({ t: s.title, l: s.layout, n: s.people.length, lead: s.hasLeader, style: s.style })), s: window.App.state.settings }));
      assert.deepEqual(st.slides.map(x => [x.t, x.l, x.n, x.lead]), [['BAN LÃNH ĐẠO', 'tree', 5, true], ['MIỀN NAM (bản sao)', 'branches', 8, false], ['MIỀN NAM', 'grid', 8, true]], JSON.stringify(st.slides));
      assert.deepEqual(st.slides[2].style, { theme: 'emerald', avatarShape: 'square' });
      assert.deepEqual(st.slides[0].style, {});
      assert.equal(st.s.theme, 'navy-gold'); assert.equal(st.s.avatarShape, 'rounded');
      assert.ok(page.url().endsWith('#slides'));
      // the slides tab shows / edits the per-page style
      await press(page, page.locator('[data-testid=slide-item]').nth(2), touch);
      assert.equal(await page.locator('#slideTheme').inputValue(), 'emerald');
      assert.equal(await page.locator('#stage').getAttribute('data-shape'), 'square');
      await press(page, page.locator('[data-testid=slide-item]').nth(0), touch);
      assert.equal(await page.locator('#stage').getAttribute('data-shape'), 'rounded');
      // add a photo + name to the first person and export
      const first = page.locator('[data-testid=person]').first();
      await first.locator('.f-name').fill('Ms. Người Mới');
      const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), press(page, first.locator('.b-photo'), touch)]);
      await fc.setFiles(photoFiles[0]);
      await waitFor(page, () => window.App.state.slides[0].people[0].status.startsWith('Xong'), null, { timeout: T });
      assert.equal(await page.locator('#stage img[data-testid=stage-photo]').count(), 1);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#btnExport'), touch)]);
      const file = join(TMP, `${P.name}-new.pptx`); await dl.saveAs(file);
      const back = await C.parsePptx(readFileSync(file), D);
      assert.equal(back.slides.length, 3);
      assert.equal(back.slides[0].people.length, 5, 'placeholders stay in the file (silhouette photos)');
      assert.equal(back.slides[0].people[0].name, 'Ms. Người Mới');
      assert.ok(back.slides[0].people.slice(1).every(p => p.name === ''), 'placeholder names read back as empty');
      assert.equal(back.slides[0].people[0].image.mime, 'image/png', 'rounded avatars are baked as PNG');
      const zip = await D.JSZip.loadAsync(readFileSync(file));
      assert.ok((await zip.file('ppt/slides/slide3.xml').async('string')).includes('1E5B4A'), 'page 3 exported with its own theme');
      assert.ok((await zip.file('ppt/slides/slide1.xml').async('string')).includes('1F3A5F'), 'page 1 exported with the deck theme');
      if (validatorAvailable()) assert.match(validatePptx(file), /PASSED/);
    });

    test('avatar tab: add photos, choose backgrounds, zoom / pan / pinch, compare, export', { timeout: T }, async (t) => {
      if (guard(t)) return;
      await press(page, page.locator('#tab-avatar'), touch);
      assert.ok(await page.locator('#avEmpty').isVisible(), 'empty state first');
      await page.setInputFiles('#avFiles', photoFiles);
      await waitFor(page, () => document.querySelectorAll('[data-testid=av-item][data-status=done]').length === 3, null, { timeout: T });
      assert.equal(await page.locator('#avBgName').innerText(), 'Xám cổ điển', 'default background is the current gray');
      const pixel = (x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('#avCanvas'); return [...c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data]; }, [x, y]);
      const settle = async () => { const r0 = await page.evaluate(() => document.querySelector('#avCanvas').dataset.rendered || ''); await waitFor(page, (r) => (document.querySelector('#avCanvas').dataset.rendered || '') !== r, r0, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(50); };
      await settle();
      assert.deepEqual((await pixel(0.5, 0.02)).slice(0, 3), [200, 200, 200]);
      assert.equal((await pixel(0.01, 0.01))[3], 0, 'circle frame: corners transparent');
      for (const cat of ['luxury', 'noble', 'cheerful']) {
        await press(page, page.locator('#avCats .chip', { hasText: C.BG_CATEGORIES.find(c => c[0] === cat)[1] }), touch);
        assert.ok(await page.locator('#avSwatches .swatch').count() >= 4, cat);
      }
      await press(page, page.locator('#avCats .chip', { hasText: 'Tất cả' }), touch);
      await press(page, page.locator('[data-bg=emerald]'), touch); await settle();
      const em = await pixel(0.5, 0.03);
      assert.ok(em[1] > em[0] && em[1] > em[2], `emerald background is green-dominant ${em}`);
      await press(page, page.locator('[data-bg=blur]'), touch); await settle();
      assert.ok(await page.locator('#avBlurRow').isVisible(), 'blur strength appears for blurred background');
      await press(page, page.locator('[data-bg=transparent]'), touch); await settle();
      assert.equal((await pixel(0.5, 0.03))[3], 0, 'transparent background');
      assert.ok(await page.locator('#avFmtJpg').isDisabled(), 'JPG disabled for transparent');
      await press(page, page.locator('[data-bg=champagne]'), touch);
      const zoom = () => page.evaluate(() => window.App.avatar.A.items[window.App.avatar.A.sel].adj);
      await press(page, page.locator('#avZoomIn'), touch);
      assert.equal(await page.locator('#avZoomVal').innerText(), '110%');
      const box = await page.locator('#avCanvas').boundingBox();
      if (touch) {   // two-finger pinch
        await page.evaluate(() => {
          const c = document.querySelector('#avCanvas'), r = c.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const ev = (type, id, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: cy, pointerType: 'touch', isPrimary: id === 1, bubbles: true }));
          ev('pointerdown', 1, cx - 40); ev('pointerdown', 2, cx + 40);
          ev('pointermove', 2, cx + 40); ev('pointermove', 1, cx - 80); ev('pointermove', 2, cx + 80);
          ev('pointerup', 1, cx - 80); ev('pointerup', 2, cx + 80);
        });
        assert.ok((await zoom()).zoom > 1.3, `pinch zoomed in: ${(await zoom()).zoom}`);
      } else {
        await page.locator('#tab-avatar').focus();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        const z0 = (await zoom()).zoom;
        await page.mouse.wheel(0, -300); await settle();
        assert.equal((await zoom()).zoom, z0, 'plain wheel over the photo scrolls the page instead of zooming (no scroll trap)');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);   // engage the photo
        await page.mouse.wheel(0, -300); await settle();
        assert.ok((await zoom()).zoom > 1.2, 'wheel zooms once the photo is engaged');
      }
      const before = await zoom();
      if (touch) {   // one-finger drag (touch pointer events, as a phone sends them)
        await page.evaluate(() => {
          const c = document.querySelector('#avCanvas'), r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          const ev = (type, dx, dy) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x + dx, clientY: y + dy, pointerType: 'touch', isPrimary: true, bubbles: true }));
          ev('pointerdown', 0, 0); for (let i = 1; i <= 4; i++) ev('pointermove', 15 * i, 7.5 * i); ev('pointerup', 60, 30);
        });
      } else {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 4 }); await page.mouse.up();
      }
      const after = await zoom();
      assert.ok(after.dx > before.dx && after.dy > before.dy, 'drag pans the photo');
      // limits: zoom stays within 0.5–3, pan within ±0.6 however hard you push
      await page.locator('#avCanvas').focus();
      for (let i = 0; i < 30; i++) await page.keyboard.press('+');
      for (let i = 0; i < 80; i++) await page.keyboard.press('Shift+ArrowRight');
      const lim = await zoom();
      assert.ok(lim.zoom <= 3 + 1e-9 && lim.zoom > 2.9, `zoom clamped at 3: ${lim.zoom}`); assert.ok(Math.abs(lim.dx) <= 0.6 + 1e-9, `pan clamped: ${lim.dx}`);
      for (let i = 0; i < 40; i++) await page.keyboard.press('-');
      assert.ok((await zoom()).zoom >= 0.5 - 1e-9, 'zoom clamped at 0.5');
      await press(page, page.locator('#avFit'), touch);
      assert.deepEqual(await zoom(), { zoom: 1, dx: 0, dy: 0 });
      await page.locator('#avBright').fill('0.2'); await page.locator('#avShadow').fill('0.6'); await page.locator('#avVignette').fill('0.5');
      await page.locator('#avCompare').dispatchEvent('pointerdown');
      assert.equal(await page.evaluate(() => window.App.avatar.A.compare), true);
      await page.locator('#avCompare').dispatchEvent('pointerup');
      assert.equal(await page.evaluate(() => window.App.avatar.A.compare), false);
      await page.locator('#avSize').selectOption('1080');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('[data-testid=av-download]'), touch)]);
      const png = readFileSync(await dl.path());
      assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.equal(png.readUInt32BE(16), 1080); assert.equal(png.readUInt32BE(20), 1080);
      assert.match(dl.suggestedFilename(), /^\d\d_.+\.png$/);
      await press(page, page.locator('#avFormat [data-fmt=jpg]'), touch);
      await press(page, page.locator('#avShape [data-shape=square]'), touch);
      const [dz] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#avZipAll'), touch)]);
      const zip = await D.JSZip.loadAsync(readFileSync(await dz.path()));
      assert.equal(Object.keys(zip.files).filter(n => n.endsWith('.jpg')).length, 3);
      await press(page, page.locator('#avToSlides'), touch);
      assert.equal(await page.evaluate(() => window.App.state.settings.bg), 'champagne', 'background reused for slides');
      await press(page, page.locator('#tab-slides'), touch);
    });

    test('review fixes: keyboard, dialog, bulk photo fill, export warnings, hostile files', { timeout: T }, async (t) => {
      if (guard(t)) return;
      // keyboard: label-buttons open their file picker with Enter
      await page.goto(base + '#slides'); await page.waitForSelector('body[data-ready="1"]');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.locator('label[for=filePptx]').press('Enter')]);
      assert.ok(chooser, 'Enter on "Nhập PPTX" opens the picker');
      // self-test dialog: focus moves in, Escape closes, focus returns
      await page.locator('#btnSelfTest').focus(); await page.keyboard.press('Enter');
      await waitFor(page, () => document.querySelector('#testModal').classList.contains('show'));
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btnTestClose');
      await waitFor(page, () => !!document.body.dataset.selftest, null, { timeout: T });
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.querySelector('#testModal').classList.contains('show')), false);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btnSelfTest');
      // new deck -> 3 empty placeholders -> picking 2 photos fills the first two slots (no new people)
      await page.evaluate(() => window.App.applyDeck([{ title: 'T', layout: 'grid', hasLeader: false, people: [{ name: '', title: '' }, { name: '', title: '' }, { name: '', title: '' }] }], {}));
      await page.setInputFiles('#fileAddPeople', [photoFiles[0], photoFiles[1]]);
      await waitFor(page, () => window.App.state.slides[0].people.filter(p => p.status.startsWith('Xong')).length === 2, null, { timeout: T });
      const ppl = await page.evaluate(() => window.App.state.slides[0].people.map(p => ({ n: p.name, src: !!p.src })));
      assert.equal(ppl.length, 3, 'filled placeholders instead of appending');
      assert.deepEqual(ppl.map(p => p.src), [true, true, false]);
      assert.equal(ppl[0].n, 'face0', 'empty name takes the file name');
      // export warns about the photo-less person, and still keeps them in the file (silhouette)
      const msgs = []; const onD = d => msgs.push(d.message()); page.on('dialog', onD);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T }), press(page, page.locator('#btnExport'), touch)]);
      page.off('dialog', onD);
      assert.ok(msgs.some(m => /chưa có ảnh/.test(m)), `warned before export: ${msgs}`);
      const back = await C.parsePptx(readFileSync(await dl.path()), D);
      assert.equal(back.slides[0].people.length, 3, 'photo-less person survives a re-import');
      const z = await D.JSZip.loadAsync(readFileSync(await dl.path()));
      assert.equal(Object.values(z.files).filter(f => f.dir).length, 0, 'no folder entries in the PPTX zip');
      // hostile project JSON (would loop forever / inject CSS / fetch same-origin) opens safely
      const hostile = join(TMP, 'hostile.json');
      writeFileSync(hostile, JSON.stringify({ app: 'org-chart-tool', version: 1, settings: { size: -10, maxCY: 1e300, slideBg: 'url(/x)', theme: 'zz' }, slides: [{ title: '<img src=x onerror=alert(1)>', layout: 'bogus', people: [{ name: '<b>x</b>', src: '/__probe' }] }] }));
      await page.setInputFiles('#fileProject', hostile);
      await waitFor(page, () => window.App.state.slides.length === 1 && window.App.state.slides[0].layout === 'classic', null, { timeout: 15000 });
      const st = await page.evaluate(() => ({ s: window.App.state.settings, injected: !!document.querySelector('#stage img[src="x"]'), bg: document.querySelector('#stage').style.background }));
      assert.equal(st.s.size, 128); assert.equal(st.s.slideBg, '#FFFFFF'); assert.equal(st.injected, false); assert.doesNotMatch(st.bg, /url/);
      assert.ok(!requests.some(r => r.url.includes('__probe')), 'no request to an image path from the project file');
      // billion-laughs PPTX is rejected quickly (used to freeze WebKit)
      const bl = new D.JSZip();
      bl.file('ppt/presentation.xml', '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;">]><p>&g;</p>');
      const blf = join(TMP, 'billion.pptx'); writeFileSync(blf, await bl.generateAsync({ type: 'nodebuffer' }));
      const t0 = Date.now();
      await page.setInputFiles('#filePptx', blf);
      await waitFor(page, () => /không an toàn/.test(document.querySelector('#statusText').textContent), null, { timeout: 10000 });
      assert.ok(Date.now() - t0 < 10000);
      // big preview opens and closes
      await press(page, page.locator('#btnStageFull'), touch);
      assert.ok(await page.locator('#stageWrap.full').count() === 1);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#stageWrap.full').count(), 0);
    });

    test('bad input is reported, not crashing', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const bad = join(TMP, 'not-a-deck.pptx'); writeFileSync(bad, 'hello');
      await page.setInputFiles('#filePptx', bad);
      await waitFor(page, () => /Lỗi đọc PPTX/.test(document.querySelector('#statusText').textContent), null, { timeout: 20000 });
      assert.ok(await page.evaluate(() => window.App.state.slides.length > 0), 'existing work kept');
      await page.screenshot({ path: join(OUT, `${P.name}.png`), fullPage: false });
      assert.deepEqual(errors.filter(e => !/Lỗi đọc PPTX|Corrupted zip|End of data/i.test(e)), []);
    });

    test('privacy: the whole session made no request outside this site and uploaded nothing', { timeout: T }, async (t) => {
      if (guard(t)) return;
      const origin = new URL(base).origin;
      const outside = requests.filter(r => !r.url.startsWith(origin) && !/^(blob|data):/.test(r.url));
      assert.deepEqual(outside.map(r => r.url), [], 'requests to other hosts');
      const sends = requests.filter(r => r.method !== 'GET' || r.body);
      assert.deepEqual(sends.map(r => `${r.method} ${r.url}`), [], 'no request carried data');
      assert.ok(requests.length > 10, `sanity: ${requests.length} requests seen`);
      // CSP must refuse the request *before* it hits the network: a securitypolicyviolation fires (CORS failures would not)
      const v = await page.evaluate(async () => {
        const seen = []; const on = (e) => seen.push(e.violatedDirective || e.effectiveDirective);
        document.addEventListener('securitypolicyviolation', on);
        try { await fetch('https://example.com/'); } catch {}
        try { navigator.sendBeacon('https://example.com/b', 'x'); } catch {}
        await new Promise(r => setTimeout(r, 300));
        document.removeEventListener('securitypolicyviolation', on);
        return seen;
      });
      assert.ok(v.some(d => /connect-src/.test(d)), `CSP violation raised for outgoing connections: ${v}`);
      assert.ok(!requests.some(r => r.url.startsWith('https://example.com')), 'request never left the browser');
    });
  });
}

describe('e2e · private real deck on desktop Chrome (optional)', { skip: (!(REAL && existsSync(REAL)) && 'set REAL_PPTX to run') || (process.env.E2E_PROFILE && !process.env.E2E_PROFILE.includes('desktop') && 'profile filtered'), timeout: T * 2 }, () => {
  let browser, page;
  before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true, args: GL }); page = await (await browser.newContext({ viewport: { width: 1366, height: 1000 }, acceptDownloads: true })).newPage(); page.on('dialog', d => d.accept()); });
  after(async () => { await browser?.close(); });
  test('every person imports, gets a face-framed portrait, and exports to a valid deck', { timeout: T * 2 }, async () => {
    const counts = JSON.parse(readFileSync(REAL_MANIFEST || '/dev/null', 'utf8') || 'null')?.slides.map(s => s.people.length);
    await page.goto(base);
    await page.setInputFiles('#filePptx', REAL);
    await waitFor(page, () => window.App.state.slides.length > 0, null, { timeout: T });
    const total = await page.evaluate(() => window.App.state.slides.flatMap(s => s.people).length);
    await allDone(page, total);
    const st = await page.evaluate(() => window.App.state.slides.map(s => s.people.map(p => ({ ok: p.status.startsWith('Xong'), guess: p.seg?.method.includes('guess'), face: p.info?.faceFrac }))));
    if (counts) assert.deepEqual(st.map(s => s.length), counts);
    assert.ok(st.flat().every(p => p.ok), 'all processed');
    assert.equal(st.flat().filter(p => p.guess).length, 0, 'a face was found in every photo');
    assert.ok(st.flat().every(p => p.face >= 0.24 && p.face <= 0.41), 'face size within limits');
    for (let i = 0; i < st.length; i++) {
      await page.locator('[data-testid=slide-item]').nth(i).click();
      await page.locator('#stage').screenshot({ path: join(TMP, `real-slide${i + 1}.png`) });   // temp dir only: contains real faces
      assert.equal(await page.locator('#slideWarn').innerText(), '', `slide ${i + 1} has no layout warnings`);
    }
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExport').click()]);
    const file = join(TMP, 'real.pptx'); await dl.saveAs(file);
    const back = await C.parsePptx(readFileSync(file), D);
    assert.deepEqual(back.slides.map(s => s.people.length), st.map(s => s.length));
    if (validatorAvailable()) assert.match(validatePptx(file), /PASSED/);
  });
});
