import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../core.js';

describe('text helpers', () => {
  test('normName normalises honorific punctuation and spacing', () => {
    const cases = {
      'Mrs: Kiều Thị Mai': 'Mrs. Kiều Thị Mai',
      'Mrs.Phan Thị Thu Hà': 'Mrs. Phan Thị Thu Hà',
      'Mr: Mạc Quốc Bảo': 'Mr. Mạc Quốc Bảo',
      'Ms Vũ Thị Thanh Hương': 'Ms. Vũ Thị Thanh Hương',
      'Mr Đinh Hữu Phát ': 'Mr. Đinh Hữu Phát',
      'Ms Lục Ngọc Diệp (Daisy) ': 'Ms. Lục Ngọc Diệp (Daisy)',
      'MR.  tạ   anh  quân': 'Mr. tạ anh quân',
      'Mrs. Hà Thị Nguyệt': 'Mrs. Hà Thị Nguyệt',
    };
    for (const [i, o] of Object.entries(cases)) assert.equal(C.normName(i), o, i);
  });
  test('normName leaves names without an honorific alone', () => {
    for (const n of ['Mrinal Sen', 'Nguyễn Văn A', 'Msafiri', '', 'Mr']) assert.equal(C.normName(n), n.trim());
    assert.equal(C.normName(null), '');
  });
  test('cleanText trims lines, collapses spaces, drops empties, removes NBSP', () => {
    assert.equal(C.cleanText('Quản lý  cao cấp \n\n - Phòng NCNLVH- '), 'Quản lý cao cấp\n- Phòng NCNLVH-');
    assert.equal(C.cleanText(undefined), '');
  });
  test('slug strips Vietnamese diacritics and honorifics', () => {
    assert.equal(C.slug('Mrs. Kiều Thị Mai'), 'kieu-thi-mai');
    assert.equal(C.slug('Mr: Triệu Phúc Lâm'), 'trieu-phuc-lam');
    assert.equal(C.slug('Ms Lục Ngọc Diệp (Daisy)'), 'luc-ngoc-diep-daisy');
    assert.equal(C.slug('!!!'), 'person');
  });
  test('hex strips # and uppercases', () => { assert.equal(C.hex('#c8c8c8'), 'C8C8C8'); assert.equal(C.hex(''), ''); });
  test('splitTitle keeps the heading phrase together and balances otherwise', () => {
    assert.deepEqual(C.splitTitle('SƠ ĐỒ TỔ CHỨC MIỀN NAM'), ['SƠ ĐỒ TỔ CHỨC', 'MIỀN NAM']);
    assert.deepEqual(C.splitTitle('SƠ ĐỒ TỔ CHỨC KHỐI VẬN HÀNH'), ['SƠ ĐỒ TỔ CHỨC', 'KHỐI VẬN HÀNH']);
    assert.deepEqual(C.splitTitle('CẬP NHẬT ĐỘI NGŨ DỰ ÁN PHÍA BẮC'), ['CẬP NHẬT ĐỘI NGŨ', 'DỰ ÁN PHÍA BẮC']);
    assert.deepEqual(C.splitTitle('BAN LÃNH ĐẠO TẬP ĐOÀN'), ['BAN LÃNH ĐẠO', 'TẬP ĐOÀN'], 'never splits the word LÃNH ĐẠO');
    assert.deepEqual(C.splitTitle('HAI TỪ'), ['HAI TỪ']);
  });
});

describe('buildTiers', () => {
  test('leader alone, then pairs, odd last alone', () => {
    assert.deepEqual(C.buildTiers([1, 2, 3, 4, 5, 6, 7, 8], true), [[1], [2, 3], [4, 5], [6, 7], [8]]);
    assert.deepEqual(C.buildTiers([1, 2, 3], false), [[1, 2], [3]]);
    assert.deepEqual(C.buildTiers([], true), []);
    assert.deepEqual(C.buildTiers([1], true), [[1]]);
  });
});

const slideOf = (k, hasLeader, title = '') => ({ title, hasLeader, people: Array.from({ length: k }, (_, i) => ({ name: `P${i}`, title: 'x' })) });

describe('computeLayout', () => {
  test('every person gets identical photo / card / text sizes', () => {
    const L = C.computeLayout(slideOf(7, true, 'T'));
    const sizes = (k) => new Set(L.persons.map(p => `${p[k].w.toFixed(4)}x${p[k].h.toFixed(4)}`));
    for (const k of ['photo', 'card', 'text', 'ring']) assert.equal(sizes(k).size, 1, k);
    assert.equal(L.persons[0].photo.w, C.GEOM.D);
  });
  test('columns are symmetric around the slide centre', () => {
    const L = C.computeLayout(slideOf(3, true));
    const [, left, right] = L.persons;
    assert.equal(left.side, 'L'); assert.equal(right.side, 'R');
    assert.ok(Math.abs((left.card.x) - (C.GEOM.SW - (right.card.x + right.card.w))) < 1e-9);
    assert.ok(Math.abs((left.cx + right.cx) / 2 - C.GEOM.SW / 2) < 1e-9);
  });
  test('single-person rows align with the left column photo', () => {
    const L = C.computeLayout(slideOf(4, true));
    assert.equal(L.persons[0].cx, C.GEOM.COL_L);
    assert.equal(L.persons[3].cx, C.GEOM.COL_L);
  });
  test('rows keep display order and constant pitch', () => {
    const L = C.computeLayout(slideOf(8, true, 'T'));
    assert.deepEqual(L.persons.map(p => p.index), [0, 1, 2, 3, 4, 5, 6, 7]);
    const ys = [...new Set(L.persons.map(p => p.cy.toFixed(6)))].map(Number);
    const gaps = ys.slice(1).map((y, i) => +(y - ys[i]).toFixed(6));
    assert.equal(new Set(gaps).size, 1);
  });
  test('title sits on the leader row when there is a leader, top-left otherwise', () => {
    const a = C.computeLayout(slideOf(5, true, 'SƠ ĐỒ TỔ CHỨC MIỀN NAM'));
    assert.ok(Math.abs((a.title.y + a.title.h / 2) - a.persons[0].cy) < 1e-9);
    const b = C.computeLayout(slideOf(3, false, 'CẬP NHẬT'));
    assert.equal(b.title.y + b.title.h / 2, 0.75);
    assert.ok(b.persons[0].ring.y >= b.title.y + b.title.h, 'first row below title');
  });
  test('no slide without warnings has geometry issues (1..12 people, all variants)', () => {
    let checked = 0;
    for (let k = 0; k <= 12; k++) for (const lead of [true, false]) for (const title of ['', 'SƠ ĐỒ TỔ CHỨC MIỀN NAM']) {
      const L = C.computeLayout(slideOf(k, lead, title));
      if (L.warnings.length) continue;
      assert.deepEqual(C.layoutIssues(L), [], `${k} people, leader=${lead}, title=${!!title}`);
      checked++;
    }
    assert.ok(checked >= 30, `checked ${checked}`);
  });
  test('capacity: 9 with leader / 10 without fit; one more warns', () => {
    assert.equal(C.computeLayout(slideOf(9, true)).warnings.length, 0);
    assert.equal(C.computeLayout(slideOf(10, false)).warnings.length, 0);
    assert.equal(C.computeLayout(slideOf(10, true)).warnings.length, 1);
    assert.equal(C.computeLayout(slideOf(11, false)).warnings.length, 1);
  });
  test('layoutIssues detects overlaps and edge violations', () => {
    const L = C.computeLayout(slideOf(3, true));
    const bad = structuredClone(L);
    bad.persons[1].card.x = bad.persons[2].card.x; bad.persons[1].ring.x = bad.persons[2].ring.x;
    assert.ok(C.layoutIssues(bad).some(s => s.includes('chồng')));
    const edge = structuredClone(L); edge.persons[0].card.x = 0.1;
    assert.ok(C.layoutIssues(edge).some(s => s.includes('mép')));
    const txt = structuredClone(L); txt.persons[0].text.x = txt.persons[0].ring.x;
    assert.ok(C.layoutIssues(txt).some(s => s.includes('đè lên ảnh')));
  });
  test('empty slide renders nothing but a title', () => {
    const L = C.computeLayout({ title: 'X Y Z', hasLeader: true, people: [] });
    assert.equal(L.persons.length, 0); assert.ok(L.title);
  });
});

describe('manifest', () => {
  test('asset names are ordered and slugged', () => {
    assert.equal(C.assetName(0, 0, 'Mr. Tạ Minh Khôi'), 'slide1/01_ta-minh-khoi');
    assert.equal(C.assetName(2, 10, 'Ms Lê'), 'slide3/11_le');
  });
  test('buildManifest mirrors the project', () => {
    const m = C.buildManifest({ settings: { gray: '#BBBBBB' }, slides: [{ title: 'A', hasLeader: true, people: [{ name: 'Mrs: X Y', title: ' t1 \n t2 ' }] }] });
    assert.equal(m.settings.gray, '#BBBBBB'); assert.equal(m.settings.faceH, C.DEFAULTS.faceH);
    assert.deepEqual(m.slides[0].people[0], { order: 1, name: 'Mrs. X Y', title: 't1\nt2', image: 'slide1/01_x-y.jpg', cutout: 'slide1/cutout/01_x-y.png' });
  });
});
