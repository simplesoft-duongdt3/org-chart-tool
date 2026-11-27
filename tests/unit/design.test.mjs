// Themes, background presets, tone/blur helpers, the 5 layouts, and the new-deck builder.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../../core.js';
import { buildDeck, placeholderPeople, newPage } from '../../newdeck.js';
import { synthPortrait, deps } from '../helpers/fixtures.mjs';
import { validatorAvailable, validatePptx, requireValidator } from '../helpers/validate.mjs';

const HEX = /^#[0-9A-F]{6}$/i;
const lum = (h) => { const c = h.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
let D;
before(async () => { D = await deps(); });

describe('themes', () => {
  test('ids unique, every colour valid, portrait background is a real preset', () => {
    assert.equal(new Set(C.THEMES.map(t => t.id)).size, C.THEMES.length);
    for (const t of C.THEMES) {
      for (const k of C.THEME_KEYS.filter(k => k !== 'bg')) assert.match(t[k], HEX, `${t.id}.${k}`);
      assert.ok(C.presetById(t.bg), `${t.id}.bg`);
    }
  });
  test('default theme reproduces the original deck look', () => {
    const t = C.themeById('bronze');
    assert.equal(C.THEMES[0].id, 'bronze');
    assert.deepEqual([t.card, t.titleBg, t.cardText, t.bg], ['#806646', '#4A3B28', '#FFFFFF', 'gray-classic']);
    assert.equal(C.DEFAULTS.theme, 'bronze'); assert.equal(C.DEFAULTS.bg, 'gray-classic');
  });
  test('card and title text meet WCAG AA contrast (4.5:1)', () => {
    for (const t of C.THEMES) {
      assert.ok(contrast(t.card, t.cardText) >= 4.5, `${t.id} card ${contrast(t.card, t.cardText).toFixed(2)}`);
      assert.ok(contrast(t.titleBg, t.titleText) >= 4.5, `${t.id} title ${contrast(t.titleBg, t.titleText).toFixed(2)}`);
    }
  });
  test('themePatch copies colours and portrait background; unknown id falls back', () => {
    assert.deepEqual(Object.keys(C.themePatch('emerald')).sort(), ['theme', ...C.THEME_KEYS].sort());
    assert.equal(C.themeById('nope').id, 'bronze');
  });
});

describe('background presets', () => {
  test('integrity: unique ids, known categories/types, valid colours', () => {
    const cats = new Set(C.BG_CATEGORIES.map(c => c[0]));
    assert.equal(new Set(C.BG_PRESETS.map(p => p.id)).size, C.BG_PRESETS.length);
    for (const p of C.BG_PRESETS) {
      assert.ok(cats.has(p.cat), p.id);
      assert.ok(['solid', 'linear', 'radial', 'blur', 'none'].includes(p.type), p.id);
      for (const c of p.colors) assert.match(c, HEX, p.id);
      if (p.type === 'solid') assert.equal(p.colors.length, 1);
      if (p.type === 'linear' || p.type === 'radial') assert.ok(p.colors.length >= 2, p.id);
    }
  });
  test('every requested mood has several choices; default is the current gray', () => {
    for (const cat of ['neutral', 'luxury', 'noble', 'cheerful', 'corporate']) assert.ok(C.BG_PRESETS.filter(p => p.cat === cat).length >= 4, cat);
    assert.equal(C.DEFAULT_BG_ID, 'gray-classic');
    assert.deepEqual(C.presetById('gray-classic').colors, ['#C8C8C8']);
  });
  test('resolveBg: ids, legacy hex, custom specs, garbage', () => {
    assert.equal(C.resolveBg('emerald').id, 'emerald');
    assert.equal(C.resolveBg(undefined).id, 'gray-classic');
    assert.equal(C.resolveBg('nope').id, 'gray-classic');
    assert.deepEqual(C.resolveBg('#AABBCC').colors, ['#AABBCC']);
    const c = C.resolveBg({ id: 'custom', type: 'radial', colors: ['#111111', 'bad', '#222222'] });
    assert.equal(c.type, 'radial'); assert.deepEqual(c.colors, ['#111111', '#222222']);
    assert.equal(C.resolveBg({ id: 'custom', type: 'zigzag', colors: [] }).type, 'solid');
  });
  test('gradient geometry: top→bottom linear, studio light above centre', () => {
    const l = C.gradientGeometry({ type: 'linear', angle: 180 }, 100);
    assert.ok(Math.abs(l.x0 - 50) < 1e-9 && Math.abs(l.y0) < 1e-9 && Math.abs(l.y1 - 100) < 1e-9);
    const r = C.gradientGeometry({ type: 'radial' }, 100);
    assert.equal(r.kind, 'radial'); assert.ok(r.y0 < 50 && r.r1 > 50);
    assert.deepEqual(C.colorStops(['#000000', '#111111', '#222222']).map(s => s[0]), [0, 0.5, 1]);
  });
});

describe('tone / blur / cut helpers', () => {
  test('toneAdjust: zero is identity, brightness lifts, saturation 0 → gray', () => {
    const px = Uint8ClampedArray.from([200, 100, 50, 255]);
    assert.deepEqual(Array.from(C.toneAdjust(Uint8ClampedArray.from(px), {})), Array.from(px));
    const b = C.toneAdjust(Uint8ClampedArray.from(px), { brightness: 0.2 });
    assert.ok(b[0] > 200 && b[1] > 100 && b[3] === 255);
    const g = C.toneAdjust(Uint8ClampedArray.from(px), { saturation: -1 });
    assert.ok(Math.abs(g[0] - g[1]) <= 1 && Math.abs(g[1] - g[2]) <= 1);
  });
  test('boxBlurAlpha: r=0 copies, blur softens a hard edge and keeps flat areas', () => {
    const w = 20, h = 4, a = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 10; x < w; x++) a[y * w + x] = 255;
    assert.deepEqual(Array.from(C.boxBlurAlpha(a, w, h, 0)), Array.from(a));
    const b = C.boxBlurAlpha(a, w, h, 2);
    assert.ok(b[1 * w + 9] > 0 && b[1 * w + 9] < 255 && b[1 * w + 0] === 0 && b[1 * w + 19] === 255);
  });
  test('borderCuts + frameHits agree with featherAlpha', () => {
    const a = new Uint8ClampedArray(50 * 50); for (let y = 10; y < 50; y++) for (let x = 0; x < 50; x++) a[y * 50 + x] = 255;
    const cuts = C.borderCuts(a, 50, 50);
    assert.deepEqual(cuts, { L: true, R: true, T: false, B: true });
    const fr = { N: 900, scale: 2, ox: 100, oy: 100, fadeFrac: 0.22 };
    assert.equal(C.frameHits(cuts, fr, 50, 50), C.featherAlpha(a, 50, 50, fr, 50, 50).hits);
    const L = C.fadeLengths(fr, 50, 50, 50, 50); assert.ok(L.side >= 2 && L.fb >= 2 && L.fb <= 50);
  });
});

const people = (n, levels) => Array.from({ length: n }, (_, i) => ({ name: `Mr. P ${i}`, title: 'Trưởng BQL\nDự án', level: levels?.[i] }));

describe('layouts', () => {
  test('LAYOUTS registry covers every layout and defaults to classic', () => {
    assert.deepEqual(C.LAYOUTS.map(l => l.id), ['classic', 'tree', 'branches', 'grid', 'list']);
    assert.equal(C.computeLayout({ layout: 'unknown', people: people(3), hasLeader: true }).layout, 'classic');
  });
  for (const id of ['classic', 'tree', 'branches', 'grid', 'list']) {
    test(`${id}: no overlaps / edge problems whenever it reports no warnings (0..16 people, variants)`, () => {
      let ok = 0;
      for (let k = 0; k <= 16; k++) for (const lead of [true, false]) for (const title of ['', 'SƠ ĐỒ TỔ CHỨC MIỀN NAM']) {
        const L = C.computeLayout({ layout: id, title, hasLeader: lead, people: people(k, k ? Array.from({ length: k }, (_, i) => (i === 0 && lead ? 0 : i % 3 === 1 ? 1 : 2)) : []) });
        if (L.warnings.length || L.hidden) continue;
        assert.deepEqual(C.layoutIssues(L), [], `${id} ${k} people lead=${lead} title=${!!title}`);
        for (const c of L.connectors) for (const v of [c.x1, c.x2]) assert.ok(v >= 0 && v <= C.GEOM.SW);
        assert.equal(L.persons.length, k);
        ok++;
      }
      assert.ok(ok >= 10, `${id}: only ${ok} variants fit`);
    });
    test(`${id}: same-level people get identical photo and card sizes`, () => {
      const L = C.computeLayout({ layout: id, title: 'T', hasLeader: true, people: people(7, [0, 1, 2, 2, 1, 2, 1]) });
      const big = L.persons.filter(p => !p.small);
      assert.equal(new Set(big.map(p => p.photo.w.toFixed(4))).size, 1);
      assert.equal(new Set(big.map(p => `${p.card.w.toFixed(4)}x${p.card.h.toFixed(4)}`)).size, 1);
    });
  }
  test('tree: connectors join the leader to every child in the first row', () => {
    const L = C.computeLayout({ layout: 'tree', title: '', hasLeader: true, people: people(5) });
    const kids = L.persons.filter(p => p.row === 1);
    assert.equal(kids.length, 4);
    for (const k of kids) assert.ok(L.connectors.some(c => Math.abs(c.x1 - k.cx) < 1e-9 && Math.abs(c.y2 - k.ring.y) < 1e-9), 'drop to child');
    assert.ok(L.connectors.some(c => Math.abs(c.x1 - L.persons[0].cx) < 1e-9), 'trunk from leader');
  });
  test('branches: levels group members under the preceding manager', () => {
    const g = C.branchGroups(people(7, [0, 1, 2, 2, 1, 1, 2]), true);
    assert.equal(g.leader, 0);
    assert.deepEqual(g.branches, [{ manager: 1, members: [2, 3] }, { manager: 4, members: [] }, { manager: 5, members: [6] }]);
    assert.deepEqual(C.branchGroups(people(2, [2, 2]), true).branches.map(b => b.manager), [0], 'orphan member becomes a manager');
    const L = C.computeLayout({ layout: 'branches', hasLeader: true, people: people(7, [0, 1, 2, 2, 1, 1, 2]) });
    assert.equal(L.persons.filter(p => p.small).length, 3);
  });
  test('branches warns past 4 managers and hides the extra ones', () => {
    const L = C.computeLayout({ layout: 'branches', hasLeader: true, people: people(7, [0, 1, 1, 1, 1, 1, 2]) });
    assert.ok(L.warnings.length >= 1); assert.equal(L.hidden, 2);
  });
  test('overflow warns instead of overlapping', () => {
    for (const [id, n] of [['tree', 14], ['grid', 22], ['list', 18], ['classic', 12]]) assert.ok(C.computeLayout({ layout: id, hasLeader: true, people: people(n) }).warnings.length, id);
  });
});

describe('export per layout / theme / avatar shape', () => {
  for (const [layout, shape, theme] of [['classic', 'circle', 'bronze'], ['tree', 'rounded', 'navy-gold'], ['branches', 'square', 'emerald'], ['grid', 'circle', 'pastel'], ['list', 'rounded', 'minimal']]) {
    test(`${layout} + ${shape} + ${theme}: valid file, every person survives a re-import`, async (t) => {
      const PptxGenJS = (await import('pptxgenjs')).default, pres = new PptxGenJS();
      const proj = { settings: { ...C.DEFAULTS, ...C.themePatch(theme), avatarShape: shape }, slides: [
        { title: 'SƠ ĐỒ TỔ CHỨC MIỀN BẮC', layout, hasLeader: true, people: people(7, [0, 1, 2, 2, 1, 2, 1]) },
        { title: '', layout, hasLeader: false, people: people(4, [1, 2, 1, 2]) },
      ] };
      const img = 'image/png;base64,' + synthPortrait().toString('base64');
      C.buildPptx(pres, proj, () => img);
      const buf = await pres.write({ outputType: 'nodebuffer' });
      const back = await C.parsePptx(buf, D);
      assert.deepEqual(back.slides.map(s => s.people.length), [7, 4]);
      assert.deepEqual(back.slides[0].people.map(p => p.name), proj.slides[0].people.map(p => p.name), 'exact order');
      assert.equal(back.slides[0].layout, layout);
      if (validatorAvailable() || requireValidator) {
        const f = join(mkdtempSync(join(tmpdir(), 'oct-')), `${layout}.pptx`); writeFileSync(f, await C.stripZipFolders(buf, D.JSZip, 'nodebuffer'));
        assert.match(validatePptx(f), /PASSED/);
      } else t.diagnostic('validator not installed — OOXML validation skipped');
    });
  }
});

describe('per-slide style overrides', () => {
  test('slideSettings: page theme overrides colours but keeps the deck portrait background; shape/ring override', () => {
    const deck = { ...C.DEFAULTS, ...C.themePatch('bronze'), avatarShape: 'circle', bg: 'sky' };
    const S = C.slideSettings(deck, { style: { theme: 'emerald', avatarShape: 'square', ringOn: false } });
    assert.equal(S.card, C.themeById('emerald').card); assert.equal(S.avatarShape, 'square'); assert.equal(S.ringOn, false);
    assert.equal(S.bg, 'sky', 'portrait background stays deck-wide');
    assert.deepEqual(C.slideSettings(deck, { style: {} }).card, '#806646');
    assert.equal(C.slideSettings(deck, { style: { theme: 'nope', avatarShape: 'hexagon' } }).avatarShape, 'circle', 'invalid overrides ignored');
    assert.equal(C.slideSettings(undefined, null).theme, 'bronze');
  });
  test('export applies each page its own theme colours and avatar shape', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default, pres = new PptxGenJS();
    const proj = { settings: { ...C.DEFAULTS }, slides: [
      { title: 'A', layout: 'classic', hasLeader: true, people: people(3) },
      { title: 'B', layout: 'grid', hasLeader: true, style: { theme: 'emerald', avatarShape: 'square' }, people: people(3) },
    ] };
    C.buildPptx(pres, proj, () => 'image/png;base64,' + synthPortrait().toString('base64'));
    const zip = await D.JSZip.loadAsync(await pres.write({ outputType: 'nodebuffer' }));
    const s1 = await zip.file('ppt/slides/slide1.xml').async('string'), s2 = await zip.file('ppt/slides/slide2.xml').async('string');
    assert.ok(s1.includes('806646') && !s1.includes('1E5B4A'), 'slide 1 keeps the deck theme');
    assert.ok(s2.includes('1E5B4A') && !s2.includes('806646'), 'slide 2 uses its own theme');
    assert.ok(/name="Ring - [^"]*"[\s\S]*?prst="ellipse"/.test(s1), 'slide 1 round rings');
    assert.ok(/name="Ring - [^"]*"[\s\S]*?prst="rect"/.test(s2), 'slide 2 square rings');
  });
});

describe('new deck builder', () => {
  test('each page keeps its own layout, people count, leader row, title and style', () => {
    const d = buildDeck([
      { title: ' BAN LÃNH ĐẠO ', layout: 'tree', count: 5, hasLeader: true, style: { theme: '', avatarShape: '' } },
      { title: '', layout: 'grid', count: 10, hasLeader: false, style: { theme: 'emerald', avatarShape: 'square' } },
      { title: 'X', layout: 'list', count: 99, hasLeader: true },
    ]);
    assert.deepEqual(d.map(s => [s.title, s.layout, s.people.length, s.hasLeader]), [['BAN LÃNH ĐẠO', 'tree', 5, true], ['', 'grid', 10, false], ['X', 'list', 16, true]]);
    assert.deepEqual(d[0].style, {}, '"Theo bộ slide" means no override');
    assert.deepEqual(d[1].style, { theme: 'emerald', avatarShape: 'square' });
    assert.ok(d.every(sl => sl.people.every(p => p.name === '' && p.title === '')), 'placeholders stay empty (hints only), never exported as real text');
  });
  test('newPage gives unique ids and copies style safely', () => {
    const a = newPage({ layout: 'tree', style: { theme: 'noir' } }), b = newPage({ ...structuredClone(a) });
    assert.notEqual(a.id, b.id); b.style.theme = 'pastel'; assert.equal(a.style.theme, 'noir');
    assert.deepEqual(newPage().style, { theme: '', avatarShape: '' });
  });
  test('branches placeholders alternate managers and members', () => {
    const p = placeholderPeople(7, 'branches', true);
    assert.deepEqual(p.map(x => x.level), [0, 1, 2, 2, 1, 2, 2]);
    assert.ok(placeholderPeople(3, 'grid', false).every(x => x.level === undefined));
  });
  test('every layout lays out cleanly at the wizard default size, with or without leader', () => {
    for (const l of C.LAYOUTS) for (const lead of [true, false]) {
      const [s] = buildDeck([{ layout: l.id, title: 'SƠ ĐỒ TỔ CHỨC', count: 7, hasLeader: lead }]);
      const L = C.computeLayout(s);
      assert.deepEqual(L.warnings, [], `${l.id} lead=${lead}`);
      assert.deepEqual(C.layoutIssues(L), [], `${l.id} lead=${lead}`);
    }
  });
});

describe('review fixes', () => {
  test('wrapLines / fitText: long text shrinks until it fits, short text keeps its size', () => {
    assert.equal(C.wrapLines('', 100, 10, 0.5), 0);
    assert.equal(C.wrapLines('a b c', 1000, 10, 0.5), 1);
    assert.ok(C.wrapLines('Phó TGĐ phụ trách phát triển dự án kiêm giám đốc khối phát triển và triển khai hạ tầng khu vực', 158, 9, 0.46) >= 3);
    const box = { w: 1.99, h: 0.58 };
    const shortF = C.fitText('Mr. A', ['B'], box, 11, 8.5); assert.deepEqual([shortF.fontName, shortF.fontTitle, shortF.fits], [11, 8.5, true]);
    const longF = C.fitText('Mrs. Vũ Thị Thanh Hương Nguyên', ['Phó chủ tịch HĐQT kiêm Giám đốc Cao cấp thiết kế cụm dự án phía Bắc'], box, 11, 8.5);
    assert.ok(longF.fontName < 11 && longF.fontName >= 7 && longF.fits, JSON.stringify(longF));
  });
  test('computeLayout autofits every card of the real-world long titles in vertical layouts', () => {
    const ppl = [{ name: 'Mrs. Lâm Thị Thu Vân', title: 'Phó Tổng giám đốc\nPhó TGĐ phụ trách phát triển dự án kiêm giám đốc khối phát triển hạ tầng' }, ...people(6)];
    for (const layout of ['tree', 'grid', 'branches', 'classic', 'list']) {
      const L = C.computeLayout({ layout, hasLeader: true, people: ppl });
      assert.ok(L.persons.every(p => p.textFits), `${layout}: ${L.persons.filter(p => !p.textFits).map(p => p.index)}`);
      assert.deepEqual(C.layoutIssues(L), [], layout);
    }
  });
  test('layoutIssues reports text that cannot fit even at the minimum size', () => {
    const L = C.computeLayout({ layout: 'grid', hasLeader: false, people: [{ name: 'X', title: 'chữ '.repeat(200) }] });
    assert.ok(C.layoutIssues(L).some(s => s.includes('quá dài')));
  });
  test('tree: every row is connected (spine for rows 2+)', () => {
    const L = C.computeLayout({ layout: 'tree', hasLeader: true, people: people(9) });
    for (const p of L.persons.filter(p => p.row >= 1)) assert.ok(L.connectors.some(c => Math.abs(c.x1 - p.cx) < 1e-9 && Math.abs(c.y2 - p.ring.y) < 1e-9), `drop to #${p.index}`);
    const spine = L.connectors.find(c => c.x1 === c.x2 && c.x1 < 1);
    assert.ok(spine && spine.x1 >= 0.3, 'left spine inside the margin');
  });
  test('computeFrame never loops forever on hostile settings', () => {
    const fr = C.computeFrame({ W: 400, H: 400, face: { cx: 200, cy: 250, h: 160 } }, { ...C.DEFAULTS, size: -10, maxCY: 1e300 });
    assert.ok(Number.isFinite(fr.scale));
  });
  test('sanitizeSettings / sanitizeSlide drop hostile or invalid values', () => {
    const s = C.sanitizeSettings({ size: -10, maxCY: 1e300, slideBg: 'url(http://evil/x)', ring: '#zzzzzz', theme: 'nope', avatarShape: 'hexagon', bg: 'javascript:1', faceH: 'NaN' });
    assert.equal(s.size, 128); assert.ok(s.maxCY <= 0.7); assert.equal(s.slideBg, C.DEFAULTS.slideBg); assert.equal(s.ring, C.DEFAULTS.ring);
    assert.equal(s.theme, C.DEFAULTS.theme); assert.equal(s.avatarShape, 'circle'); assert.equal(s.bg, C.DEFAULTS.bg); assert.equal(s.faceH, C.DEFAULTS.faceH);
    assert.deepEqual(C.sanitizeSettings({ bg: { id: 'custom', type: 'radial', colors: ['#111111', '#222222'] } }).bg.colors, ['#111111', '#222222']);
    const sl = C.sanitizeSlide({ layout: 'bogus', title: 7, style: { theme: 'x', avatarShape: 'square', evil: 1 }, people: [
      { name: 'A', src: '/__probe?x=1', adj: { zoom: 1e9 } }, { name: 'B', src: 'data:image/png;base64,iVBORw0KGgo=' }, { name: 'C', src: 'data:image/svg+xml;base64,PHN2Zz4=' }] });
    assert.equal(sl.layout, 'classic'); assert.equal(sl.title, ''); assert.deepEqual(sl.style, { avatarShape: 'square' });
    assert.deepEqual(sl.people.map(p => p.src && p.src.slice(0, 15)), [null, 'data:image/png;', null]);
    assert.equal(sl.people[0].adj.zoom, 4);
  });
  test('parsePptx rejects DOCTYPE/ENTITY (billion laughs) instead of parsing it', async () => {
    const zip = new D.JSZip();
    zip.file('ppt/presentation.xml', '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><p:presentation xmlns:p="x">&lol2;</p:presentation>');
    await assert.rejects(C.parsePptx(await zip.generateAsync({ type: 'nodebuffer' }), D), /không an toàn/);
  });
  test('stripZipFolders removes directory entries and keeps every file', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default, pres = new PptxGenJS();
    C.buildPptx(pres, { slides: [{ title: 'A', layout: 'classic', hasLeader: true, people: people(2) }] }, () => 'image/png;base64,' + synthPortrait().toString('base64'));
    const raw = await pres.write({ outputType: 'nodebuffer' });
    const before = await D.JSZip.loadAsync(raw), after = await D.JSZip.loadAsync(await C.stripZipFolders(raw, D.JSZip, 'nodebuffer'));
    const files = (z) => Object.values(z.files).filter(f => !f.dir).map(f => f.name).sort();
    assert.ok(Object.values(before.files).some(f => f.dir), 'PptxGenJS output has folder entries');
    assert.equal(Object.values(after.files).filter(f => f.dir).length, 0);
    assert.deepEqual(files(after), files(before));
    assert.equal((await C.parsePptx(await C.stripZipFolders(raw, D.JSZip, 'nodebuffer'), D)).slides[0].people.length, 2);
  });
  test('theme connector lines are visible on the slide (>= 3:1 non-text contrast)', () => {
    for (const t of C.THEMES) assert.ok(contrast(t.line, t.slideBg) >= 3, `${t.id} line ${contrast(t.line, t.slideBg).toFixed(2)}`);
  });
  test('placeholder names: export writes the same hint the preview shows', () => {
    assert.equal(C.displayName({ name: '' }), 'Họ và tên'); assert.equal(C.displayName({ name: 'Ms Lan' }), 'Ms. Lan');
  });
});

describe('round-trip of incomplete people', () => {
  test('people with no title / no name / no photo survive export → import', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default, pres = new PptxGenJS();
    const proj = { slides: [{ title: 'X', layout: 'tree', hasLeader: true, people: [{ name: 'Ms. Lan', title: '' }, { name: '', title: 'Trưởng phòng' }, { name: '', title: '' }] }] };
    const img = 'image/png;base64,' + synthPortrait().toString('base64');
    C.buildPptx(pres, proj, () => img);
    const back = await C.parsePptx(await pres.write({ outputType: 'nodebuffer' }), D);
    assert.deepEqual(back.slides[0].people.map(p => [p.name, p.title]), [['Ms. Lan', ''], ['', 'Trưởng phòng'], ['', '']]);
  });
});

describe('mutation-gap tests (QC review)', () => {
  test('every theme colour is pinned (catches typos that still look valid)', () => {
    const snap = Object.fromEntries(C.THEMES.map(t => [t.id, C.THEME_KEYS.map(k => t[k]).join(' ')]));
    assert.deepEqual(snap, {
      bronze: '#806646 #FFFFFF #4A3B28 #FFFFFF #FFFFFF #806646 #FFFFFF gray-classic',
      'navy-gold': '#1F3A5F #FFFFFF #C9A227 #1F2A3A #F8F6F0 #9C7A12 #C9A227 gray-cool',
      emerald: '#1E5B4A #FFFFFF #0F3329 #FFFFFF #F4F8F6 #1E5B4A #FFFFFF gray-warm',
      noir: '#1C1C1C #F3E7D3 #B08D57 #141414 #FFFFFF #B08D57 #B08D57 gray-classic',
      burgundy: '#6E2232 #FFFFFF #3D0F1A #F3D9A4 #FBF7F4 #6E2232 #F3D9A4 gray-warm',
      corporate: '#2C5282 #FFFFFF #1A365D #FFFFFF #FFFFFF #2C5282 #FFFFFF gray-cool',
      minimal: '#F1F1F1 #222222 #222222 #FFFFFF #FFFFFF #8A8A8A #FFFFFF white-studio',
      pastel: '#FFD9CC #4A2F27 #3D6CA3 #FFFFFF #FFFDF8 #C9674F #FFFFFF sky',
    });
  });
  test('tree: the bus runs between the leader card bottom and the first row, trunk starts at the card bottom', () => {
    const L = C.computeLayout({ layout: 'tree', hasLeader: true, people: people(5) });
    const lead = L.persons[0], kids = L.persons.filter(p => p.row === 1);
    const trunk = L.connectors.find(c => c.x1 === c.x2 && Math.abs(c.x1 - lead.cx) < 1e-9);
    assert.ok(Math.abs(trunk.y1 - (lead.card.y + lead.card.h)) < 1e-9);
    const bus = L.connectors.find(c => c.y1 === c.y2);
    assert.ok(bus.y1 > lead.card.y + lead.card.h && bus.y1 < kids[0].ring.y, 'bus between levels');
    assert.ok(Math.abs(bus.y1 - (lead.card.y + lead.card.h + kids[0].ring.y) / 2) < 1e-9, 'bus centred in the gap');
    assert.ok(Math.abs(trunk.y2 - bus.y1) < 1e-9);
  });
  test('branches: member stubs sit at each member photo centre and reach the member card', () => {
    const L = C.computeLayout({ layout: 'branches', hasLeader: true, people: people(5, [0, 1, 2, 2, 1]) });
    for (const m of L.persons.filter(p => p.small)) {
      assert.ok(L.connectors.some(c => c.y1 === c.y2 && Math.abs(c.y1 - m.cy) < 1e-9 && Math.abs(c.x2 - m.card.x) < 1e-9), `stub to #${m.index}`);
    }
  });
  test('list: the two columns are symmetric about the slide centre', () => {
    const L = C.computeLayout({ layout: 'list', hasLeader: false, people: people(4) });
    const [a, b] = L.persons;
    assert.ok(Math.abs(a.card.x - (C.GEOM.SW - b.card.x - b.card.w)) < 1e-9);
  });
  test('list with a title and a leader keeps clear of the title box', () => {
    const L = C.computeLayout({ layout: 'list', title: 'SƠ ĐỒ TỔ CHỨC', hasLeader: true, people: people(5) });
    assert.ok(L.persons[0].card.y >= L.title.y + L.title.h + 0.1, 'rows start below the title');
    assert.deepEqual(C.layoutIssues(L), []);
  });
  test('exported XML: photo shape, ring shapes, text colour, slide background, every title line, title inset', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default;
    const build = async (settings, layout = 'classic') => {
      const pres = new PptxGenJS();
      C.buildPptx(pres, { settings: { ...C.DEFAULTS, ...settings }, slides: [{ title: 'SƠ ĐỒ TỔ CHỨC', layout, hasLeader: true, people: [{ name: 'Mr. A', title: 'Dòng một\nDòng hai\nDòng ba' }, ...people(2)] }] }, () => 'image/png;base64,' + synthPortrait().toString('base64'));
      return (await D.JSZip.loadAsync(await pres.write({ outputType: 'nodebuffer' }))).file('ppt/slides/slide1.xml').async('string');
    };
    const circle = await build({ ...C.themePatch('emerald'), avatarShape: 'circle' });
    const pics = circle.match(/<p:pic>[\s\S]*?<\/p:pic>/g);
    assert.ok(pics.length === 3 && pics.every(p => /prst="ellipse"/.test(p)), 'circle photos are clipped round');
    assert.ok(/<p:bg>[\s\S]*?F4F8F6[\s\S]*?<\/p:bg>/.test(circle), 'slide background colour');
    const nameRun = /Mr\. A/.exec(circle) && circle.slice(0, circle.indexOf('Mr. A')).split('<a:rPr').pop();
    assert.match(nameRun, /FFFFFF/, 'name run uses the card text colour');
    for (const l of ['Dòng một', 'Dòng hai', 'Dòng ba']) assert.ok(circle.includes(l), `title line "${l}" exported`);
    const titleSp = circle.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*name="Slide title"[\s\S]*?<\/p:sp>/)[0];
    assert.ok(+/lIns="(\d+)"/.exec(titleSp)[1] >= 76200, 'title has a real inner margin (>= 6pt)');
    const rounded = await build({ avatarShape: 'rounded' });
    const ring = rounded.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*name="Ring - [\s\S]*?<\/p:sp>/)[0];
    assert.match(ring, /prst="roundRect"/); assert.match(ring, /<a:gd name="adj"/, 'rounded ring has a corner radius');
    assert.ok(rounded.match(/<p:pic>[\s\S]*?<\/p:pic>/g).every(p => !/prst="ellipse"/.test(p)), 'rounded photos are not forced round');
  });
  test('re-import of our own export restores order, layout, leader and levels exactly', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default, pres = new PptxGenJS();
    const slides = [
      { title: 'A', layout: 'branches', hasLeader: true, people: people(7, [0, 1, 2, 2, 1, 1, 2]) },
      { title: 'B', layout: 'grid', hasLeader: false, people: people(6) },
      { title: 'C', layout: 'list', hasLeader: true, people: people(5) },
    ];
    C.buildPptx(pres, { slides }, () => 'image/png;base64,' + synthPortrait().toString('base64'));
    const back = await C.parsePptx(await pres.write({ outputType: 'nodebuffer' }), D);
    back.slides.forEach((s, i) => {
      assert.equal(s.layout, slides[i].layout); assert.equal(s.hasLeader, slides[i].hasLeader);
      assert.deepEqual(s.people.map(p => p.name), slides[i].people.map(p => p.name), `slide ${i + 1} order`);
      const joinedForMembers = slides[i].people.map(p => (slides[i].layout === 'branches' && p.level === 2 ? C.cleanText(p.title).replace(/\n/g, ' · ') : C.cleanText(p.title)));
      assert.deepEqual(s.people.map(p => p.title), joinedForMembers, 'titles (branch members are compacted to one line by design)');
    });
    assert.deepEqual(back.slides[0].people.map(p => p.level), [0, 1, 2, 2, 1, 1, 2]);
  });
  test('compact member rows never overflow: long text is cut with an ellipsis', () => {
    const L = C.computeLayout({ layout: 'branches', hasLeader: true, people: [
      { name: 'L', level: 0 }, { name: 'M', level: 1 },
      { name: 'Mrs. Nguyễn Thị Phương Thảo Hoàng Ngọc Bích', title: 'Phó Tổng giám đốc phụ trách vận hành\nkiêm giám đốc khối dịch vụ', level: 2 }] });
    const m = L.persons.find(p => p.small);
    assert.ok(m.textFits); assert.ok(m.lines.name.endsWith('…') || m.lines.name.length < 30); assert.equal(m.lines.titles.length, 1);
  });
});
