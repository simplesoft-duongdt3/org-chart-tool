import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../core.js';

const S = { ...C.DEFAULTS };
const N = S.size;

describe('computeFrame', () => {
  test('normal half-body photo: face 25% of frame, centred at 40%', () => {
    const fr = C.computeFrame({ W: 1000, H: 1000, face: { cx: 500, cy: 350, h: 100 } }, S);
    assert.ok(Math.abs(fr.faceFrac - 0.25) < 1e-9);
    assert.equal(fr.cyT, 0.40);
    assert.ok(Math.abs(fr.ox + 500 * fr.scale - N / 2) < 1e-9, 'face centred horizontally');
    assert.ok(fr.oy + 1000 * fr.scale >= N, 'torso reaches the bottom');
  });
  test('tight crop: face drops to maxCY, then zoom is capped at maxZoom (matches the Python pipeline)', () => {
    const fr = C.computeFrame({ W: 400, H: 400, face: { cx: 200, cy: 250, h: 160 } }, S);
    assert.equal(fr.cyT, S.maxCY);
    assert.ok(Math.abs(fr.faceFrac - 0.25 * 1.3) < 1e-9, `faceFrac ${fr.faceFrac}`);
  });
  test('passport crop (would float): zoom up to passportZoom', () => {
    const fr = C.computeFrame({ W: 400, H: 400, face: { cx: 200, cy: 280, h: 230 } }, S);
    assert.ok(fr.faceFrac > 0.25 * 1.3 + 1e-9 && fr.faceFrac <= 0.25 * 1.6 + 1e-9, `faceFrac ${fr.faceFrac}`);
  });
  test('manual adjustments: zoom multiplies scale, dx/dy shift by share of frame', () => {
    const src = { W: 1000, H: 1000, face: { cx: 500, cy: 350, h: 100 } };
    const a = C.computeFrame(src, S), b = C.computeFrame(src, S, { zoom: 1.2, dx: 0.1, dy: -0.05, fade: 0.1 });
    assert.ok(Math.abs(b.scale - a.scale * 1.2) < 1e-9);
    assert.ok(Math.abs((b.ox + 500 * b.scale) - (a.ox + 500 * a.scale) - 0.1 * N) < 1e-9);
    assert.ok(Math.abs((b.oy + 350 * b.scale) - (a.oy + 350 * a.scale) + 0.05 * N) < 1e-9);
    assert.equal(b.fadeFrac, 0.1); assert.equal(a.fadeFrac, S.fade);
  });
  test('property: random sources never exceed the zoom / position limits', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2000; i++) {
      const W = 100 + rnd() * 2000, H = 100 + rnd() * 2000, h = H * (0.05 + rnd() * 0.5);
      const fr = C.computeFrame({ W, H, face: { cx: W * rnd(), cy: Math.min(H - 1, h / 2 + rnd() * (H - h)), h } }, S);
      assert.ok(fr.cyT >= S.faceCY - 1e-9 && fr.cyT <= S.maxCY + 1e-9);
      assert.ok(fr.faceFrac >= S.faceH - 1e-9 && fr.faceFrac <= S.faceH * S.passportZoom + 1e-9, `faceFrac ${fr.faceFrac}`);
      assert.ok(Number.isFinite(fr.ox) && Number.isFinite(fr.oy));
    }
  });
});

describe('featherAlpha', () => {
  const opaque = (w, h) => new Uint8ClampedArray(w * h).fill(255);
  test('image fully inside the frame: all four borders fade to 0, centre untouched', () => {
    const fr = { N, scale: 1, ox: 100, oy: 100, fadeFrac: 0.22 };
    const { alpha, hits } = C.featherAlpha(opaque(200, 200), 200, 200, fr, 200, 200);
    assert.equal(hits, 'LRTB');
    assert.equal(alpha[100 * 200 + 0], 0); assert.equal(alpha[100 * 200 + 199], 0);
    assert.equal(alpha[0 * 200 + 100], 0); assert.equal(alpha[199 * 200 + 100], 0);
    assert.equal(alpha[100 * 200 + 100], 255);
  });
  test('image covering the frame: nothing to feather', () => {
    const fr = { N, scale: 5, ox: -50, oy: -50, fadeFrac: 0.22 };
    const { hits, alpha } = C.featherAlpha(opaque(200, 200), 200, 200, fr, 200, 200);
    assert.equal(hits, ''); assert.ok(alpha.every(v => v === 255));
  });
  test('transparent borders are not treated as cuts', () => {
    const a = new Uint8ClampedArray(100 * 100);
    for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) a[y * 100 + x] = 255;
    const { hits } = C.featherAlpha(a, 100, 100, { N, scale: 1, ox: 300, oy: 300, fadeFrac: 0.22 }, 100, 100);
    assert.equal(hits, '');
  });
  test('ramp is monotonic and does not mutate the input', () => {
    const src = opaque(300, 300);
    const { alpha } = C.featherAlpha(src, 300, 300, { N, scale: 1, ox: 10, oy: -1000, fadeFrac: 0.22 }, 300, 1300);
    assert.ok(src.every(v => v === 255));
    const row = Array.from(alpha.subarray(150 * 300, 150 * 300 + 60));
    for (let i = 1; i < row.length; i++) assert.ok(row[i] >= row[i - 1]);
  });
  test('works with a mask smaller than the source', () => {
    const { alpha, hits } = C.featherAlpha(opaque(64, 80), 64, 80, { N, scale: 0.5, ox: 50, oy: 50, fadeFrac: 0.22 }, 640, 800);
    assert.equal(alpha.length, 64 * 80); assert.equal(hits, 'LRTB');
  });
  test('easeRamp goes 0 → 1', () => {
    const e = C.easeRamp(5); assert.equal(e[0], 0); assert.ok(Math.abs(e[4] - 1) < 1e-12); assert.deepEqual(C.easeRamp(1), [1]);
  });
});

describe('masks', () => {
  test('smoothstep clamps and is symmetric', () => {
    assert.equal(C.smoothstep(0.3, 0.7, 0), 0); assert.equal(C.smoothstep(0.3, 0.7, 1), 1); assert.ok(Math.abs(C.smoothstep(0.3, 0.7, 0.5) - 0.5) < 1e-12);
  });
  test('resampleMask: identity, size, bilinear midpoint', () => {
    const src = Float32Array.from([0, 1, 0, 1]);
    assert.deepEqual(Array.from(C.resampleMask(src, 2, 2, 2, 2)), [0, 1, 0, 1]);
    const up = C.resampleMask(Float32Array.from([0, 1]), 2, 1, 4, 1);
    assert.equal(up.length, 4); assert.ok(up[0] === 0 && up[3] === 1 && up[1] > 0 && up[1] < up[2]);
  });
  test('alphaFromBackground: background→0, person→255', () => {
    assert.deepEqual(Array.from(C.alphaFromBackground(Float32Array.from([1, 0, 0.5]))), [0, 255, 128]);
  });
  test('faceFromMask returns the skin bounding box or null', () => {
    const w = 10, h = 10, m = new Float32Array(w * h);
    assert.equal(C.faceFromMask(m, w, h), null);
    for (let y = 2; y < 6; y++) for (let x = 3; x < 7; x++) m[y * w + x] = 0.9;
    assert.deepEqual(C.faceFromMask(m, w, h), { cx: 5, cy: 4, h: 4 });
  });
  test('faceFromAlpha guesses from the silhouette top, and falls back sanely', () => {
    const w = 20, h = 40, a = new Uint8ClampedArray(w * h);
    for (let y = 10; y < 40; y++) for (let x = 5; x < 15; x++) a[y * w + x] = 255;
    const f = C.faceFromAlpha(a, w, h);
    assert.ok(Math.abs(f.cx - 9.5) < 1e-9 && f.cy > 10 && f.h > 0);
    assert.deepEqual(C.faceFromAlpha(new Uint8ClampedArray(w * h), w, h), { cx: 10, cy: 14, h: 10 });
  });
  test('hasTransparency', () => {
    const px = new Uint8ClampedArray(400).fill(255);
    assert.equal(C.hasTransparency(px), false);
    for (let i = 3; i < 400; i += 8) px[i] = 0;
    assert.equal(C.hasTransparency(px), true);
  });
});
