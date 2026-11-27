// imaging.js — browser image pipeline shared by both tabs.
// Everything runs locally: canvas + MediaPipe WASM served from ./vendor. No network calls with image data.
import * as C from './core.js';

const V = './vendor/mediapipe';
const WASM_URL = new URL(`${V}/wasm`, import.meta.url).href;
const VISION_URL = new URL(`${V}/vision_bundle.mjs`, import.meta.url).href;
const SEG_MODEL = new URL('./vendor/models/selfie_multiclass_256x256.tflite', import.meta.url).href;
const FACE_MODEL = new URL('./vendor/models/blaze_face_short_range.tflite', import.meta.url).href;
export const MAX_SRC = 1200;  // sources are downscaled (memory on phones)
export const MAX_MASK = 640;  // masks are stored at most this size

// ---------- small helpers ----------
export const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const toBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Không tạo được ảnh (thiếu bộ nhớ?)'))), type, q));
export const blobToDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
export const dataURLToBlob = async (u) => (await fetch(u)).blob();
export const release = (img) => { try { img?.close?.(); } catch {} };
export function blobToImage(blob) {
  if (window.createImageBitmap) return createImageBitmap(blob).catch(() => viaImg(blob));
  return viaImg(blob);
}
function viaImg(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Không đọc được ảnh (định dạng không hỗ trợ?)')); };
    im.src = u;
  });
}

/** Normalise any image blob: downscale, detect transparency. -> { blob, W, H, hasAlpha } */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
export async function loadSource(blob) {
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('Ảnh quá lớn (tối đa 40 MB)');
  const img = await blobToImage(blob);
  if (img.width * img.height > 60e6) { release(img); throw new Error('Ảnh quá lớn (tối đa 60 megapixel)'); }
  const k = Math.min(1, MAX_SRC / Math.max(img.width, img.height));
  const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
  const c = canvas(W, H), g = c.getContext('2d');
  g.drawImage(img, 0, 0, W, H); release(img);
  const s = canvas(Math.min(W, 200), Math.min(H, 200)), sg = s.getContext('2d', { willReadFrequently: true });
  sg.drawImage(c, 0, 0, s.width, s.height);
  const hasAlpha = C.hasTransparency(sg.getImageData(0, 0, s.width, s.height).data);
  return { blob: await toBlob(c, hasAlpha ? 'image/png' : 'image/jpeg', 0.92), W, H, hasAlpha };
}

// ---------- AI (MediaPipe, local WASM) ----------
let visionP = null;
export function getVision() {
  return visionP ||= (async () => {
    const v = await import(VISION_URL);
    const fs = await v.FilesetResolver.forVisionTasks(WASM_URL);
    let seg;
    try {
      seg = await v.ImageSegmenter.createFromOptions(fs, { baseOptions: { modelAssetPath: SEG_MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
    } catch (e) {
      if (/webgl|kGpuService/i.test(String(e?.message || e))) throw new Error('Trình duyệt này đang tắt WebGL nên không tách nền được. Hãy bật tăng tốc phần cứng hoặc dùng Chrome/Safari mới.');
      throw e;
    }
    const face = await v.FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.4 });
    return { seg, face };
  })().catch(e => { visionP = null; throw e; });
}

function detectFace(Vi, c) {
  try {
    const best = (Vi.face.detect(c).detections || []).map(d => d.boundingBox).filter(Boolean).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (best && best.height > 4) return { cx: best.originX + best.width / 2, cy: best.originY + best.height / 2, h: best.height };
  } catch (e) { console.warn('face detect', e); }
  return null;
}

/** Person mask + face for item.src -> item.seg = { mw, mh, alpha, cuts, face, method } */
export async function segment(item) {
  const { W, H } = item.src;
  const img = await blobToImage(item.src.blob);
  const c = canvas(W, H); c.getContext('2d').drawImage(img, 0, 0, W, H); release(img);
  const km = Math.min(1, MAX_MASK / Math.max(W, H)), mw = Math.max(1, Math.round(W * km)), mh = Math.max(1, Math.round(H * km));
  let alpha, face = null, method;
  if (item.src.hasAlpha) {
    const s = canvas(mw, mh), g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, mw, mh);
    const d = g.getImageData(0, 0, mw, mh).data; alpha = new Uint8ClampedArray(mw * mh);
    for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
    method = 'alpha';
    try { const Vi = await getVision(); const w = canvas(W, H), wg = w.getContext('2d'); wg.fillStyle = '#fff'; wg.fillRect(0, 0, W, H); wg.drawImage(c, 0, 0); face = detectFace(Vi, w); } catch {}
  } else {
    const Vi = await getVision();
    const r = Vi.seg.segment(c), masks = r.confidenceMasks || [];
    if (!masks.length) { r.close?.(); throw new Error('Model không trả về mặt nạ'); }
    const w = masks[0].width, h = masks[0].height;
    const bgm = masks[0].getAsFloat32Array().slice(), skin = masks[3] ? masks[3].getAsFloat32Array().slice() : null;
    r.close?.();
    alpha = C.alphaFromBackground(C.resampleMask(bgm, w, h, mw, mh));
    method = 'ai';
    face = detectFace(Vi, c);
    if (!face && skin) { const f = C.faceFromMask(skin, w, h); if (f) face = { cx: f.cx * W / w, cy: f.cy * H / h, h: f.h * H / h }; }
  }
  if (!face) { const f = C.faceFromAlpha(alpha, mw, mh); face = { cx: f.cx / km, cy: f.cy / km, h: f.h / km }; method += '+guess'; }
  const cuts = C.borderCuts(alpha, mw, mh, Math.max(1, Math.round(2 * mw / W)), Math.max(1, Math.round(2 * mh / H)));
  item.seg = { mw, mh, alpha, cuts, face, method };
  item._subject = null;
}

// ---------- compositing ----------
/** Default look for slide portraits. */
export const PLAIN_STYLE = Object.freeze({ bg: C.DEFAULT_BG_ID, blur: 18, softness: 0, shadow: 0, vignette: 0, shape: 'square' });

/** Masked (and toned, softened, feathered) subject at source resolution, cached per item. */
async function subjectCanvas(item, fr, style, tone) {
  const { W, H } = item.src, seg = item.seg;
  const hits = C.frameHits(seg.cuts, fr, W, H), fl = C.fadeLengths(fr, seg.mw, seg.mh, W, H);
  const key = [hits, fl.side, fl.sideH, hits.includes('B') ? fl.fb : 0, style.softness || 0, tone.brightness || 0, tone.contrast || 0, tone.saturation || 0].join('|');
  if (item._subject?.key === key) return item._subject;
  let { alpha } = C.featherAlpha(seg.alpha, seg.mw, seg.mh, fr, W, H, seg.cuts);
  if (style.softness) alpha = C.boxBlurAlpha(alpha, seg.mw, seg.mh, style.softness * seg.mw / 600);
  const m = canvas(seg.mw, seg.mh), mg = m.getContext('2d'), id = mg.createImageData(seg.mw, seg.mh);
  for (let i = 0; i < alpha.length; i++) id.data[i * 4 + 3] = alpha[i];
  mg.putImageData(id, 0, 0);
  const img = await blobToImage(item.src.blob);
  const pc = canvas(W, H), pg = pc.getContext('2d', { willReadFrequently: true });
  pg.drawImage(img, 0, 0, W, H); release(img);
  if (tone.brightness || tone.contrast || tone.saturation) {
    const d = pg.getImageData(0, 0, W, H); C.toneAdjust(d.data, tone); pg.putImageData(d, 0, 0);
  }
  pg.globalCompositeOperation = 'destination-in'; pg.imageSmoothingQuality = 'high';
  pg.drawImage(m, 0, 0, W, H);
  item._subject = { key, canvas: pc, hits };
  return item._subject;
}

/** Paint a background spec onto ctx (N x N). For 'blur' it needs the source image + frame. */
export async function paintBackground(ctx, spec, N, item, fr, style) {
  spec = C.resolveBg(spec);
  if (spec.type === 'none') return;
  if (spec.type === 'blur') {
    const img = await blobToImage(item.src.blob);
    const k = Math.max(2, Math.min(64, style.blur || 18)), small = canvas(N / k, N / k), sg = small.getContext('2d');
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(img, fr.ox / k, fr.oy / k, item.src.W * fr.scale / k, item.src.H * fr.scale / k); release(img);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, N, N); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(0, 0, N, N); ctx.restore();
    return;
  }
  if (spec.type === 'solid') { ctx.fillStyle = spec.colors[0]; ctx.fillRect(0, 0, N, N); return; }
  const g = C.gradientGeometry(spec, N);
  const grad = g.kind === 'radial' ? ctx.createRadialGradient(g.x0, g.y0, g.r0, g.x1, g.y1, g.r1) : ctx.createLinearGradient(g.x0, g.y0, g.x1, g.y1);
  for (const [o, c] of C.colorStops(spec.colors)) grad.addColorStop(o, c);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, N, N);
}

function shapeClip(ctx, shape, N) {
  if (shape === 'circle') { ctx.beginPath(); ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2); ctx.clip(); }
  else if (shape === 'rounded') {
    const r = N * 0.16; ctx.beginPath();
    ctx.moveTo(r, 0); ctx.arcTo(N, 0, N, N, r); ctx.arcTo(N, N, 0, N, r); ctx.arcTo(0, N, 0, 0, r); ctx.arcTo(0, 0, N, 0, r); ctx.closePath(); ctx.clip();
  }
}

/**
 * Render a portrait.
 * opts: { N, settings (framing), adj (zoom/dx/dy/fade), tone, style: { bg, blur, softness, shadow, vignette, shape }, opaque }
 * Returns { canvas, info }.
 */
export async function renderPortrait(item, opts = {}) {
  const S = { ...C.DEFAULTS, ...(opts.settings || {}) }, N = opts.N || S.size;
  const style = { ...PLAIN_STYLE, ...(opts.style || {}) }, tone = opts.tone || {};
  const fr = C.computeFrame({ W: item.src.W, H: item.src.H, face: item.seg.face }, { ...S, size: N }, opts.adj || {});
  const sub = await subjectCanvas(item, fr, style, tone);
  const o = canvas(N, N), g = o.getContext('2d');
  if (opts.opaque) { g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, N, N); }   // JPEG: corners outside a round shape become white, not black
  g.save();
  shapeClip(g, style.shape, N);
  await paintBackground(g, style.bg, N, item, fr, style);
  if (style.vignette) {
    const v = g.createRadialGradient(N / 2, N * 0.42, N * 0.25, N / 2, N * 0.42, N * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${0.55 * style.vignette})`);
    g.fillStyle = v; g.fillRect(0, 0, N, N);
  }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  if (style.shadow) { g.shadowColor = `rgba(0,0,0,${0.45 * style.shadow})`; g.shadowBlur = N * 0.05; g.shadowOffsetY = N * 0.012; }
  g.drawImage(sub.canvas, fr.ox, fr.oy, item.src.W * fr.scale, item.src.H * fr.scale);
  g.restore();
  return { canvas: o, info: { faceFrac: fr.faceFrac, hits: sub.hits, scale: fr.scale } };
}

/** Original photo fitted into N x N (for the before/after compare). */
export async function renderOriginal(item, N) {
  const img = await blobToImage(item.src.blob), o = canvas(N, N), g = o.getContext('2d');
  const k = Math.max(N / item.src.W, N / item.src.H);
  g.drawImage(img, (N - item.src.W * k) / 2, (N - item.src.H * k) / 2, item.src.W * k, item.src.H * k); release(img);
  return o;
}
