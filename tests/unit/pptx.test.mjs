import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../../core.js';
import { synthDeck, SYNTH_PROJECT, deps, synthPortrait } from '../helpers/fixtures.mjs';
import { validatorAvailable, validatePptx, pythonPptxSummary, requireValidator } from '../helpers/validate.mjs';

// Optional private-deck checks. Nothing about that deck lives in this repo:
//   REAL_PPTX=/path/deck.pptx  REAL_MANIFEST=/path/expected.json  npm run test:unit
// expected.json = { slides: [{ title, people: [{ name, title }] }] } (e.g. produced by an independent extractor).
const REAL = process.env.REAL_PPTX || '';
const REAL_MANIFEST = process.env.REAL_MANIFEST || '';
let D;
before(async () => { D = await deps(); });

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const xf = (x, y, cx, cy) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
const txt = (id, x, y, cx, cy, ...paras) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="t${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, y, cx, cy)}<a:prstGeom prst="rect"/></p:spPr><p:txBody>${paras.map(p => `<a:p><a:r><a:t>${p}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
const rect = (id, x, y, cx, cy) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="r${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, y, cx, cy)}<a:prstGeom prst="roundRect"/></p:spPr></p:sp>`;
const pic = (id, rid, x, y, cx, cy) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="p${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:srcRect l="10000" r="5000"/></p:blipFill><p:spPr>${xf(x, y, cx, cy)}<a:prstGeom prst="ellipse"/></p:spPr></p:pic>`;
const IN = 914400;

describe('slide XML interpretation', () => {
  test('group transforms (chOff/chExt scaling) map children to absolute inches', () => {
    // group at (1in,1in) size 2x1in whose child space is 4x2in starting at (10in,10in) -> scale 0.5
    const xml = `<p:sld ${NS}><p:cSld><p:spTree><p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="${IN}" y="${IN}"/><a:ext cx="${2 * IN}" cy="${IN}"/><a:chOff x="${10 * IN}" y="${10 * IN}"/><a:chExt cx="${4 * IN}" cy="${2 * IN}"/></a:xfrm></p:grpSpPr>
      ${rect(3, 10 * IN, 10 * IN, 4 * IN, 2 * IN)}${txt(4, 12 * IN, 11 * IN, 2 * IN, IN, 'Hello')}</p:grpSp></p:spTree></p:cSld></p:sld>`;
    const doc = new D.DOMParser().parseFromString(xml, 'application/xml');
    const items = C.flattenShapes(doc.getElementsByTagName('p:spTree')[0]);
    const t = items.find(i => i.text === 'Hello'), r = items.find(i => i.geom === 'roundRect');
    assert.deepEqual([r.x, r.y, r.w, r.h], [1, 1, 2, 1]);
    assert.deepEqual([t.x, t.y, t.w, t.h], [2, 1.5, 1, 0.5]);
    assert.equal(t.depth, 1); assert.equal(t.group.kind, 'grpSp');
  });

  test('grouped cards: name/title split, empty-name card picks the nearby loose name, photos pair, order & leader', () => {
    const card = (id, x, y, name, ...title) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="g${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xf(x, y, 2 * IN, IN).replace('</a:xfrm>', `<a:chOff x="${x}" y="${y}"/><a:chExt cx="${2 * IN}" cy="${IN}"/></a:xfrm>`)}</p:grpSpPr>${rect(id + 1, x, y, 2 * IN, IN)}${name ? txt(id + 2, x, y + 0.1 * IN, 2 * IN, 0.3 * IN, name) : ''}${txt(id + 3, x, y + 0.5 * IN, 2 * IN, 0.4 * IN, ...title)}</p:grpSp>`;
    const xml = `<p:sld ${NS}><p:cSld><p:spTree>
      <p:sp><p:nvSpPr><p:cNvPr id="90" name="title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(0.1 * IN, 0.1 * IN, 2 * IN, 0.6 * IN)}<a:prstGeom prst="roundRect"/></p:spPr><p:txBody><a:p><a:r><a:t>SƠ ĐỒ</a:t></a:r></a:p></p:txBody></p:sp>
      ${card(10, 5 * IN, 0.3 * IN, 'Mrs: Lãnh Đạo', 'Giám đốc')}
      ${card(20, 1 * IN, 2.3 * IN, 'Mr B', 'Trưởng BQL', 'Dự án 1')}
      ${card(30, 7 * IN, 2.3 * IN, 'Ms.C', 'Trưởng BQL')}
      ${card(40, 4 * IN, 5.3 * IN, '', 'Trưởng BQL', 'Dự án Đà Nẵng')}
      ${txt(50, 4.05 * IN, 5.4 * IN, 2 * IN, 0.3 * IN, 'Mr. Tên Rời')}
      ${txt(51, 8 * IN, 7 * IN, 1 * IN, 0.3 * IN, 'Ghi chú ẩn 1')}
      ${pic(60, 'rId1', 3.2 * IN, 0.1 * IN, 1.5 * IN, 1.5 * IN)}
      ${pic(61, 'rId2', 3.1 * IN, 2.0 * IN, 1.5 * IN, 1.5 * IN)}
      ${pic(62, 'rId3', 5.4 * IN, 2.0 * IN, 1.5 * IN, 1.5 * IN)}
      ${pic(63, 'rId4', 4.2 * IN, 3.7 * IN, 1.5 * IN, 1.5 * IN)}
      </p:spTree></p:cSld></p:sld>`;
    const doc = new D.DOMParser().parseFromString(xml, 'application/xml');
    const s = C.interpretSlide(C.flattenShapes(doc.getElementsByTagName('p:spTree')[0]));
    assert.equal(s.title, 'SƠ ĐỒ');
    assert.equal(s.hasLeader, true);
    assert.deepEqual(s.people.map(p => p.name), ['Mrs. Lãnh Đạo', 'Mr. B', 'Ms. C', 'Mr. Tên Rời']);
    assert.deepEqual(s.people.map(p => p.title), ['Giám đốc', 'Trưởng BQL\nDự án 1', 'Trưởng BQL', 'Trưởng BQL\nDự án Đà Nẵng']);
    assert.deepEqual(s.people.map(p => p.pic.embed), ['rId1', 'rId2', 'rId3', 'rId4']);
    assert.ok(Math.abs(s.people[0].pic.crop.l - 0.1) < 1e-9);
    assert.ok(!s.people.some(p => /Ghi chú ẩn/.test(p.name + p.title)), 'junk text not promoted');
  });

  test('resolvePath handles ../ and absolute targets', () => {
    assert.equal(C.resolvePath('ppt/slides/', '../media/image1.png'), 'ppt/media/image1.png');
    assert.equal(C.resolvePath('ppt/', 'slides/slide1.xml'), 'ppt/slides/slide1.xml');
    assert.equal(C.resolvePath('ppt/slides/', '/ppt/media/x.png'), 'ppt/media/x.png');
  });
});

describe('parsePptx errors', () => {
  test('rejects a non-zip buffer', async () => { await assert.rejects(C.parsePptx(Buffer.from('hello'), D)); });
  test('rejects a zip without a presentation', async () => {
    const zip = new D.JSZip(); zip.file('a.txt', 'x');
    await assert.rejects(C.parsePptx(await zip.generateAsync({ type: 'nodebuffer' }), D), /PowerPoint/);
  });
});

describe('export → import round-trip', () => {
  let buf, parsed, file;
  before(async () => {
    buf = await synthDeck();
    file = join(mkdtempSync(join(tmpdir(), 'oct-')), 'synthetic.pptx'); writeFileSync(file, await C.stripZipFolders(buf, D.JSZip, 'nodebuffer'));
    parsed = await C.parsePptx(buf, D);
  });
  test('slide count, titles, leader flags survive', () => {
    assert.equal(parsed.slides.length, SYNTH_PROJECT.slides.length);
    parsed.slides.forEach((s, i) => {
      assert.equal(s.title, SYNTH_PROJECT.slides[i].title);
      assert.equal(s.hasLeader, SYNTH_PROJECT.slides[i].hasLeader, `slide ${i + 1} leader`);
    });
  });
  test('every name, title, order and photo survives', () => {
    parsed.slides.forEach((s, i) => {
      assert.deepEqual(s.people.map(p => p.name), SYNTH_PROJECT.slides[i].people.map(p => C.normName(p.name)));
      assert.deepEqual(s.people.map(p => p.title), SYNTH_PROJECT.slides[i].people.map(p => C.cleanText(p.title)));
      for (const p of s.people) { assert.ok(p.image?.bytes.length > 500, 'image embedded'); assert.equal(p.image.mime, 'image/png'); }
    });
  });
  test('slide size is 10 x 7.5 in', () => { assert.deepEqual(parsed.slideSize, { w: 10, h: 7.5 }); });
  test('buildPptx reports every person and handles missing photos', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default;
    const pres = new PptxGenJS();
    const rep = C.buildPptx(pres, SYNTH_PROJECT, (si, pi) => (pi === 0 ? 'image/png;base64,' + synthPortrait().toString('base64') : null));
    assert.equal(rep.length, SYNTH_PROJECT.slides.flatMap(s => s.people).length);
    assert.equal(rep.filter(r => r.hasImage).length, SYNTH_PROJECT.slides.length);
    const back = await C.parsePptx(await pres.write({ outputType: 'nodebuffer' }), D);
    assert.equal(back.slides[0].people.length, 1, 'only people with photos are recognised on re-import');
  });
  test('OOXML validator passes (no warnings)', { skip: !validatorAvailable() && !requireValidator && 'validator not installed' }, () => {
    assert.match(validatePptx(file), /PASSED/);
  });
  test('python-pptx opens it with the expected shapes', (t) => {
    const s = pythonPptxSummary(file);
    if (!s) return t.skip('python-pptx not available');
    assert.equal(s.length, 3);
    const photos = s.map(names => names.filter(n => n.startsWith('Photo - ')).length);
    assert.deepEqual(photos, SYNTH_PROJECT.slides.map(x => x.people.length));
  });
});

describe('private real deck (optional, env-driven)', { skip: !(REAL && existsSync(REAL)) && 'set REAL_PPTX to run' }, () => {
  let parsed;
  before(async () => { parsed = await C.parsePptx(readFileSync(REAL), D); });
  test('every person has a name and a photo', () => {
    const ppl = parsed.slides.flatMap(s => s.people);
    assert.ok(ppl.length > 0);
    assert.ok(ppl.every(p => p.name && p.image?.bytes.length > 1000));
  });
  test('names / titles / order match the independent extraction', { skip: !(REAL_MANIFEST && existsSync(REAL_MANIFEST)) && 'set REAL_MANIFEST' }, () => {
    const man = JSON.parse(readFileSync(REAL_MANIFEST, 'utf8'));
    assert.deepEqual(parsed.slides.map(s => s.people.length), man.slides.map(s => s.people.length));
    assert.deepEqual(parsed.slides.map(s => s.title), man.slides.map(s => s.title || ''));
    parsed.slides.forEach((s, i) => s.people.forEach((p, j) => {
      const m = man.slides[i].people[j];
      assert.equal(p.name, C.normName(m.name), `slide ${i + 1} #${j + 1}`);
      assert.equal(p.title, m.title, `slide ${i + 1} #${j + 1} title`);
    }));
  });
  test('rebuilt deck validates and re-imports identically', { skip: !validatorAvailable() && 'validator not installed' }, async () => {
    const PptxGenJS = (await import('pptxgenjs')).default;
    const pres = new PptxGenJS();
    C.buildPptx(pres, { slides: parsed.slides }, (si, pi) => { const im = parsed.slides[si].people[pi].image; return im ? `${im.mime};base64,${Buffer.from(im.bytes).toString('base64')}` : null; });
    const f = join(mkdtempSync(join(tmpdir(), 'oct-')), 'real-rebuilt.pptx');
    writeFileSync(f, await C.stripZipFolders(await pres.write({ outputType: 'nodebuffer' }), D.JSZip, 'nodebuffer'));
    assert.match(validatePptx(f), /PASSED/);
    const back = await C.parsePptx(readFileSync(f), D);
    assert.deepEqual(back.slides.map(s => s.people.map(p => p.name)), parsed.slides.map(s => s.people.map(p => p.name)));
  });
});
