// app.js — slide tab, tabs, privacy notice, self-test, test hooks.
import * as C from './core.js';
import * as I from './imaging.js';
import { $, esc, status, flash, withBusy, isBusy, saveBlob } from './ui.js';
import { initAvatar } from './avatar.js';
import { initNewDeck } from './newdeck.js';
import { drawSlide, observePt } from './stage.js';

export const state = { settings: { ...C.DEFAULTS }, slides: [], sel: 0 };
let seq = 0;
export const newPerson = (name = '', title = '', level) => ({ id: ++seq, name, title, level, src: null, seg: null, adj: { zoom: 1, dx: 0, dy: 0, fade: null }, out: null, status: '', info: null });
const curSlide = () => state.slides[state.sel];

// ---------------- portraits ----------------
async function refresh(p) {
  if (!p.src || !p.seg) return;
  const { canvas, info } = await I.renderPortrait(p, { settings: state.settings, adj: p.adj, style: { bg: state.settings.bg } });
  const b = await I.toBlob(canvas, 'image/jpeg', 0.9);
  if (p.out?.url) URL.revokeObjectURL(p.out.url);
  p.out = { blob: b, url: URL.createObjectURL(b) }; p.info = info;
}

async function processPerson(p) {
  try {
    p.status = 'Đang tách nền…'; updateCard(p);
    if (!p.seg) await I.segment(p);
    await refresh(p);
    p.status = p.seg.method.includes('guess') ? 'Xong (không thấy mặt — chỉnh tay nếu lệch)' : 'Xong';
  } catch (e) { console.warn(e); p.status = 'Lỗi: ' + (e.message || e); }
  updateCard(p);
}

export async function processAll(list) {
  list = list || state.slides.flatMap(s => s.people).filter(p => p.src && !p.out);
  if (!list.length) return;
  await withBusy(async () => {
    status('Đang khởi động AI trên máy (lần đầu ~25 MB, lần sau dùng bộ nhớ đệm)…', 0);
    try { await I.getVision(); } catch (e) { console.warn(e); }
    for (let i = 0; i < list.length; i++) {
      status(`Đang xử lý ảnh ${i + 1}/${list.length} — trên máy của bạn`, i / list.length);
      await processPerson(list[i]);
      if (curSlide()?.people.includes(list[i])) renderStage();
      await new Promise(r => setTimeout(r));
    }
    renderAll();
    const errs = list.filter(p => p.status.startsWith('Lỗi')).length;
    flash(errs ? `Xong, ${errs} ảnh lỗi` : `Đã xử lý ${list.length} ảnh`);
  });
}

let reTimer;
export function reframeAll() {
  clearTimeout(reTimer);
  reTimer = setTimeout(() => withBusy(async () => {
    const cur = curSlide()?.people || [];
    const list = state.slides.flatMap(s => s.people).filter(p => p.seg).sort((a, b) => cur.includes(b) - cur.includes(a));
    for (const p of list) { await refresh(p); if (cur.includes(p)) { renderStage(); updateCard(p); } }
    renderAll();
  }), 200);
}

// ---------------- rendering ----------------
export function renderAll() { renderSlideList(); renderSlideHead(); renderStage(); renderPeople(); }

function renderSlideList() {
  const el = $('slideList'); el.innerHTML = '';
  state.slides.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 'slide-item' + (i === state.sel ? ' sel' : ''); d.dataset.testid = 'slide-item'; d.tabIndex = 0; d.setAttribute('role', 'button');
    d.innerHTML = `<span class="t"></span><span class="n">${s.people.length} người</span>`;
    d.querySelector('.t').textContent = `${i + 1}. ${s.title || '(không tiêu đề)'}`;
    d.onclick = () => { state.sel = i; renderAll(); };
    d.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.click(); } };
    el.appendChild(d);
  });
  if (!state.slides.length) el.innerHTML = '<div class="muted">Chưa có slide. Nhập file PPTX hoặc bấm “+ Slide”.</div>';
}

function renderSlideHead() {
  const s = curSlide();
  $('slideHead').style.display = s ? '' : 'none';
  if (!s) return;
  $('slideTitle').value = s.title || '';
  $('slideLeader').checked = !!s.hasLeader;
  $('slideLayout').value = s.layout || 'classic';
  $('layoutHint').textContent = C.LAYOUTS.find(l => l.id === (s.layout || 'classic')).hint;
  $('slideTheme').value = s.style?.theme || '';
  for (const b of document.querySelectorAll('#slideShape button')) b.setAttribute('aria-pressed', (b.dataset.shape || '') === (s.style?.avatarShape || ''));
  const L = C.computeLayout(s);
  if (L.hidden) L.warnings.push(`${L.hidden} người không hiển thị (vượt quá 4 nhánh).`);
  $('slideWarn').textContent = [...L.warnings, ...(L.warnings.length ? [] : C.layoutIssues(L))].join(' · ');
}

export function renderStage() {
  drawSlide($('stage'), curSlide(), state.settings, {
    onPhotoClick: (p) => { const c = document.querySelector(`[data-pid="${p.id}"]`); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1200); } },
  });
}

function renderPeople() {
  const el = $('people'), s = curSlide(); el.innerHTML = '';
  if (!s) return;
  s.people.forEach((p, i) => el.appendChild(personCard(p, i, s)));
  const add = document.createElement('button'); add.className = 'add-person'; add.textContent = '+ Thêm người (chọn một hoặc nhiều ảnh)';
  add.onclick = () => $('fileAddPeople').click();
  el.appendChild(add);
}

let photoTarget = null;
function personCard(p, i, s) {
  const d = document.createElement('div'); d.className = 'pcard'; d.dataset.pid = p.id; d.dataset.testid = 'person';
  d.innerHTML = `
    <img class="thumb" alt="">
    <div class="fields">
      <input type="text" class="f-name" placeholder="Mr./Mrs./Ms. Họ và tên" aria-label="Tên" spellcheck="false" autocomplete="off">
      <textarea class="f-title" rows="2" placeholder="Chức danh (mỗi dòng một ý)" aria-label="Chức danh" spellcheck="false"></textarea>
      <label class="f-level-row">Cấp trong cây <select class="f-level" aria-label="Cấp"><option value="0">Lãnh đạo</option><option value="1">Quản lý (mở nhánh mới)</option><option value="2">Thành viên (thuộc quản lý phía trên)</option></select></label>
    </div>
    <div class="tools">
      <button class="icon b-up" title="Lên" aria-label="Chuyển lên">↑</button>
      <button class="icon b-down" title="Xuống" aria-label="Chuyển xuống">↓</button>
      <button class="b-photo">Đổi ảnh</button>
      <button class="icon b-del" title="Xoá" aria-label="Xoá người">✕</button>
      <span class="badge"></span>
    </div>
    <details class="adj"><summary>Chỉnh khung ảnh</summary>
      <div class="grid">
        <label>Zoom <input type="range" class="a-zoom" min="0.7" max="1.6" step="0.02"></label>
        <label>Độ mờ thân <input type="range" class="a-fade" min="0" max="0.4" step="0.02"></label>
        <label>Trái ↔ phải <input type="range" class="a-dx" min="-0.25" max="0.25" step="0.01"></label>
        <label>Lên ↕ xuống <input type="range" class="a-dy" min="-0.25" max="0.25" step="0.01"></label>
      </div>
      <div class="row" style="margin-top:8px"><button class="b-reset">Về mặc định</button></div>
    </details>`;
  const q = (sel) => d.querySelector(sel);
  q('.f-name').value = p.name; q('.f-title').value = p.title;
  const lv = q('.f-level-row'); lv.hidden = s.layout !== 'branches';
  q('.f-level').value = String(p.level ?? (i === 0 && s.hasLeader ? 0 : 1));
  q('.f-level').onchange = (e) => { p.level = +e.target.value; renderSlideHead(); renderStage(); };
  q('.b-photo').textContent = p.src ? 'Đổi ảnh' : 'Thêm ảnh';
  q('.f-name').oninput = (e) => { p.name = e.target.value; renderStage(); };
  q('.f-name').onchange = () => renderSlideList();
  q('.f-title').oninput = (e) => { p.title = e.target.value; renderStage(); };
  q('.b-up').disabled = i === 0; q('.b-down').disabled = i === s.people.length - 1;
  q('.b-up').onclick = () => { [s.people[i - 1], s.people[i]] = [s.people[i], s.people[i - 1]]; renderAll(); };
  q('.b-down').onclick = () => { [s.people[i + 1], s.people[i]] = [s.people[i], s.people[i + 1]]; renderAll(); };
  q('.b-del').onclick = () => { if (confirm(`Xoá ${p.name || 'người này'}?`)) { s.people.splice(i, 1); renderAll(); } };
  q('.b-photo').onclick = () => { photoTarget = p; $('filePhoto').click(); };
  const sync = () => { q('.a-zoom').value = p.adj.zoom; q('.a-dx').value = p.adj.dx; q('.a-dy').value = p.adj.dy; q('.a-fade').value = p.adj.fade ?? state.settings.fade; };
  sync();
  let t;
  const onAdj = () => {
    p.adj = { zoom: +q('.a-zoom').value, dx: +q('.a-dx').value, dy: +q('.a-dy').value, fade: +q('.a-fade').value };
    clearTimeout(t); t = setTimeout(async () => { await refresh(p); updateCard(p); renderStage(); }, 60);
  };
  ['.a-zoom', '.a-dx', '.a-dy', '.a-fade'].forEach(sel => (q(sel).oninput = onAdj));
  q('.b-reset').onclick = async () => { p.adj = { zoom: 1, dx: 0, dy: 0, fade: null }; sync(); await refresh(p); updateCard(p); renderStage(); };
  fillCard(d, p);
  return d;
}

function fillCard(d, p) {
  const th = d.querySelector('.thumb');
  if (p.out) th.src = p.out.url; else th.removeAttribute('src');
  const b = d.querySelector('.badge');
  b.textContent = p.status.startsWith('Lỗi') ? p.status : p.src ? (p.status || 'Chờ xử lý') : 'Chưa có ảnh';
  b.className = 'badge' + (p.status.startsWith('Lỗi') ? ' err' : p.status.startsWith('Xong') ? ' ok' : '');
  d.dataset.status = p.status.startsWith('Xong') ? 'done' : p.status.startsWith('Lỗi') ? 'error' : 'pending';
}
function updateCard(p) { const d = document.querySelector(`[data-pid="${p.id}"]`); if (d) fillCard(d, p); }

// ---------------- project I/O ----------------
export async function importPptx(buf) {
  const parsed = await C.parsePptx(buf, { JSZip: window.JSZip, DOMParser });
  if (!parsed.slides.length) throw new Error('Không tìm thấy slide nào');
  const slides = [];
  for (const s of parsed.slides) {
    const people = [];
    for (const ip of s.people) {
      const p = newPerson(ip.name, ip.title, ip.level);
      if (ip.image) {
        try { p.src = await I.loadSource(new Blob([ip.image.bytes], { type: ip.image.mime })); }
        catch (e) { p.status = 'Lỗi: ' + e.message; }
      }
      people.push(p);
    }
    slides.push({ title: s.title, layout: s.layout || 'classic', hasLeader: s.hasLeader, people });
  }
  return slides;
}

const projectForExport = () => ({ settings: state.settings, slides: state.slides.map(s => ({ title: s.title, layout: s.layout, hasLeader: s.hasLeader, style: s.style, people: s.people.map(p => ({ name: p.name, title: p.title, level: p.level })) })) });

export async function exportPptxBlob() {
  const imgs = new Map();
  for (const [si, s] of state.slides.entries()) for (const [pi, p] of s.people.entries()) {
    if (!p.out) continue;
    let blob = p.out.blob;
    if (C.slideSettings(state.settings, s).avatarShape === 'rounded') {   // PowerPoint can't round a picture's corners itself: bake them in
      const { canvas } = await I.renderPortrait(p, { settings: state.settings, adj: p.adj, style: { bg: state.settings.bg, shape: 'rounded' } });
      blob = await I.toBlob(canvas, 'image/png');
    }
    imgs.set(`${si}:${pi}`, (await I.blobToDataURL(blob)).replace(/^data:/, ''));
  }
  const ph = await placeholderImage();
  const pres = new window.PptxGenJS();
  C.buildPptx(pres, projectForExport(), (si, pi) => imgs.get(`${si}:${pi}`) || ph);
  const buf = await pres.write({ outputType: 'arraybuffer' });
  return new Blob([await C.stripZipFolders(buf, window.JSZip)], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

/** Neutral silhouette for people who have no photo yet (keeps them in the file and re-importable). */
let phCache = null;
async function placeholderImage() {
  if (phCache) return phCache;
  const N = 300, c = I.canvas(N, N), g = c.getContext('2d');
  g.fillStyle = '#D5D0C9'; g.fillRect(0, 0, N, N); g.fillStyle = '#F4F1EC';
  g.beginPath(); g.arc(N / 2, N * 0.38, N * 0.17, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(N / 2, N * 1.02, N * 0.36, N * 0.42, 0, Math.PI, 0); g.fill();
  return (phCache = (await I.blobToDataURL(await I.toBlob(c, 'image/png'))).replace(/^data:/, ''));
}

/** Problems worth a confirmation before export. */
export function exportProblems() {
  const out = [];
  state.slides.forEach((s, i) => {
    const L = C.computeLayout(s), iss = [...L.warnings, ...(L.hidden ? [`${L.hidden} người bị ẩn`] : []), ...(L.warnings.length ? [] : C.layoutIssues(L))];
    if (iss.length) out.push(`Trang ${i + 1}: ${iss[0]}`);
  });
  const ppl = state.slides.flatMap(s => s.people);
  const noName = ppl.filter(p => !C.normName(p.name)).length, noPhoto = ppl.filter(p => !p.out).length;
  if (noName) out.push(`${noName} người chưa có tên (sẽ ghi “Họ và tên”)`);
  if (noPhoto) out.push(`${noPhoto} người chưa có ảnh (sẽ dùng hình bóng người)`);
  return out;
}

export async function exportZipBlob() {
  const zip = new window.JSZip();
  for (const [si, s] of state.slides.entries()) for (const [pi, p] of s.people.entries()) {
    if (!p.out) continue;
    const base = C.assetName(si, pi, p.name);
    zip.file(base + '.jpg', p.out.blob);
    const { canvas } = await I.renderPortrait(p, { settings: state.settings, adj: p.adj, style: { bg: 'transparent' } });
    zip.file(base.replace('/', '/cutout/') + '.png', await I.toBlob(canvas, 'image/png'));
  }
  zip.file('manifest.json', JSON.stringify(C.buildManifest(projectForExport()), null, 2));
  return zip.generateAsync({ type: 'blob' });
}

export async function saveProjectBlob() {
  const out = { app: 'org-chart-tool', version: 1, settings: state.settings, slides: [] };
  for (const s of state.slides) {
    const people = [];
    for (const p of s.people) people.push({ name: p.name, title: p.title, level: p.level, adj: p.adj, src: p.src ? await I.blobToDataURL(p.src.blob) : null });
    out.slides.push({ title: s.title, layout: s.layout, hasLeader: s.hasLeader, style: s.style || {}, people });
  }
  return new Blob([JSON.stringify(out)], { type: 'application/json' });
}

async function loadProject(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('File dự án không đọc được'); }
  if (j.app !== 'org-chart-tool' || !Array.isArray(j.slides)) throw new Error('File dự án không hợp lệ');
  const legacyGray = j.settings && !j.settings.bg && j.settings.gray;   // projects saved before presets existed
  const settings = C.sanitizeSettings({ ...(j.settings || {}), ...(legacyGray ? { bg: j.settings.gray } : {}) });
  const slides = [];
  let bad = 0;
  for (const raw of j.slides.slice(0, 200)) {
    const s = C.sanitizeSlide(raw), people = [];
    for (const jp of s.people) {
      const p = newPerson(jp.name, jp.title, jp.level); p.adj = jp.adj;
      if (jp.src) { try { p.src = await I.loadSource(await I.dataURLToBlob(jp.src)); } catch { bad++; p.status = 'Lỗi: ảnh trong dự án bị hỏng'; } }
      people.push(p);
    }
    slides.push({ ...s, people });
  }
  state.settings = settings;
  if (bad) setTimeout(() => flash(`${bad} ảnh trong dự án bị hỏng — các phần khác đã mở bình thường`, 7000), 0);
  return slides;
}

// ---------------- self-test (in-browser) ----------------
function synthPerson() {
  const c = I.canvas(600, 800), g = c.getContext('2d');
  g.fillStyle = '#2B3A55'; g.beginPath(); if (g.roundRect) g.roundRect(90, 520, 420, 320, 120); else g.rect(90, 520, 420, 320); g.fill();
  g.fillStyle = '#E7B793'; g.fillRect(255, 420, 90, 120);
  g.beginPath(); g.ellipse(300, 330, 105, 135, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2A211B'; g.beginPath(); g.ellipse(300, 235, 112, 60, 0, Math.PI, 0); g.fill();
  return c;
}
const px = (c, x, y) => [...c.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data];
const near = (a, b, tol = 3) => b.every((v, i) => Math.abs(v - a[i]) <= tol);
const hexRgb = (h) => h.match(/\w\w/g).map(x => parseInt(x, 16));

export async function selfTest(onStep) {
  const results = [];
  const run = async (name, fn) => {
    const t0 = performance.now(); let ok = false, detail = '';
    try { detail = (await fn()) || ''; ok = true; } catch (e) { detail = e.message || String(e); }
    const r = { name, ok, detail, ms: Math.round(performance.now() - t0) }; results.push(r); onStep?.(r); return r;
  };
  const assert = (c, m) => { if (!c) throw new Error(m); };
  await run('Thư viện JSZip & PptxGenJS đã tải (từ chính trang này)', () => { assert(window.JSZip && window.PptxGenJS, 'Thiếu thư viện'); return `JSZip ${window.JSZip.version || ''}`; });
  await run('5 kiểu sơ đồ × 1–9 người: không chồng, không sát mép', () => {
    let n = 0;
    for (const lay of C.LAYOUTS) for (let k = 1; k <= 9; k++) for (const lead of [true, false]) for (const title of ['', 'SƠ ĐỒ TỔ CHỨC']) {
      const L = C.computeLayout({ layout: lay.id, title, hasLeader: lead, people: Array.from({ length: k }, (_, i) => ({ name: 'A', title: 'B', level: i === 0 && lead ? 0 : i % 3 === 1 ? 1 : 2 })) });
      if (L.warnings.length) continue;
      const iss = C.layoutIssues(L); assert(!iss.length, `${lay.name}, ${k} người: ${iss[0]}`); n++;
    }
    return `${n} cấu hình`;
  });
  let Vi;
  await run('Khởi động AI trên máy (MediaPipe WASM)', async () => { Vi = await I.getVision(); return 'tách nền + nhận diện khuôn mặt'; });
  await run('Tách nền chạy được trên ảnh', async () => {
    assert(Vi, 'AI chưa khởi động'); const bgc = I.canvas(600, 800), g = bgc.getContext('2d'); g.fillStyle = '#9fb6c9'; g.fillRect(0, 0, 600, 800); g.drawImage(synthPerson(), 0, 0);
    const r = Vi.seg.segment(bgc); const m = r.confidenceMasks; assert(m && m.length >= 1, 'Không có mặt nạ');
    const a = m[0].getAsFloat32Array(), w = m[0].width, h = m[0].height; r.close?.();
    assert(a.length === w * h && w > 0, 'Kích thước mặt nạ sai');
    for (let i = 0; i < a.length; i += 97) assert(a[i] >= 0 && a[i] <= 1, 'Giá trị mặt nạ ngoài 0..1');
    return `mặt nạ ${w}×${h}, ${m.length} lớp`;
  });
  let tp;
  await run('Ghép ảnh nền xám đúng màu, đúng cỡ', async () => {
    tp = newPerson('Mr. Tự Kiểm Tra', 'Chức danh thử\nDòng 2');
    tp.src = await I.loadSource(await I.toBlob(synthPerson(), 'image/png'));
    assert(tp.src.hasAlpha, 'Không nhận ra ảnh trong suốt');
    await I.segment(tp);
    const { canvas, info } = await I.renderPortrait(tp, { style: { bg: C.DEFAULT_BG_ID } });
    const N = C.DEFAULTS.size, want = hexRgb(C.presetById(C.DEFAULT_BG_ID).colors[0]);
    assert(canvas.width === N && canvas.height === N, 'Sai kích thước ảnh');
    for (const [x, y] of [[4, 4], [N - 5, 4], [4, N / 2], [N - 5, N / 2]]) assert(near(px(canvas, x, y), want), `Nền (${x},${y}) = ${px(canvas, x, y).slice(0, 3)} ≠ ${want}`);
    assert(!near(px(canvas, N / 2, N * 0.42), want), 'Không thấy người ở giữa ảnh');
    await refresh(tp);
    return `${N}×${N}, mặt ${(info.faceFrac * 100).toFixed(0)}% khung (${tp.seg.method})`;
  });
  await run('Mẫu nền: chuyển màu, studio, trong suốt, khung tròn', async () => {
    assert(tp?.seg, 'Chưa có ảnh thử');
    const N = 300;
    const rad = (await I.renderPortrait(tp, { N, style: { bg: 'navy-night' } })).canvas;
    assert(!near(px(rad, 150, 114), px(rad, 2, 2), 10), 'Nền studio không có điểm sáng');
    const lin = (await I.renderPortrait(tp, { N, style: { bg: 'sky' } })).canvas;
    assert(near(px(lin, 2, 1), hexRgb('#C6E7FF'), 12) && near(px(lin, 2, 298), hexRgb('#7CC0F2'), 12), 'Chuyển màu sai hướng/màu');
    const tr = (await I.renderPortrait(tp, { N, style: { bg: 'transparent' } })).canvas;
    assert(px(tr, 2, 2)[3] === 0, 'Nền trong suốt vẫn có màu');
    const circ = (await I.renderPortrait(tp, { N, style: { bg: 'gray-classic', shape: 'circle' } })).canvas;
    assert(px(circ, 1, 1)[3] === 0 && px(circ, 150, 3)[3] === 255, 'Khung tròn sai');
    const jpg = (await I.renderPortrait(tp, { N, opaque: true, style: { bg: 'gray-classic', shape: 'circle' } })).canvas;
    assert(near(px(jpg, 1, 1), [255, 255, 255]), 'Góc ảnh JPG khung tròn không trắng');
    return `${C.BG_PRESETS.length} mẫu nền`;
  });
  await run('Xuất PPTX và đọc lại (round-trip)', async () => {
    assert(tp?.out, 'Chưa có ảnh thử');
    const proj = { settings: state.settings, slides: [{ title: 'TỰ KIỂM TRA', hasLeader: true, people: [tp, { ...tp }, { ...tp, name: 'Ms. Người Ba' }] }] };
    const data = (await I.blobToDataURL(tp.out.blob)).replace(/^data:/, '');
    const pres = new window.PptxGenJS(); C.buildPptx(pres, proj, () => data);
    const blob = await pres.write({ outputType: 'blob' });
    const back = await C.parsePptx(await blob.arrayBuffer(), { JSZip: window.JSZip, DOMParser });
    assert(back.slides.length === 1, 'Sai số slide');
    const names = back.slides[0].people.map(p => p.name);
    assert(names.length === 3 && names[2] === 'Ms. Người Ba', 'Đọc lại sai tên: ' + names.join(', '));
    assert(back.slides[0].title === 'TỰ KIỂM TRA', 'Đọc lại sai tiêu đề');
    assert(back.slides[0].people.every(p => p.image && p.image.bytes.length > 1000), 'Thiếu ảnh trong PPTX');
    return `${(blob.size / 1024).toFixed(0)} KB, 3/3 người, có ảnh`;
  });
  await run('Quyền riêng tư: không kết nối ra ngoài', () => {
    const ext = performance.getEntriesByType('resource').map(e => e.name).filter(u => !u.startsWith(location.origin) && !u.startsWith('blob:') && !u.startsWith('data:'));
    assert(!ext.length, 'Có tải từ máy chủ khác: ' + ext.slice(0, 3).join(', '));
    const metas = document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
    assert(metas.length === 1, 'Thiếu (hoặc thừa) chính sách bảo mật CSP');
    const pol = Object.fromEntries(metas[0].content.split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0]).map(([k, ...v]) => [k, v]));
    const only = (dir, allowed) => { const v = pol[dir] || pol['default-src'] || []; assert(v.length && v.every(x => allowed.includes(x)), `CSP ${dir} cho phép thêm: ${v.filter(x => !allowed.includes(x)).join(' ') || '(trống)'}`); };
    only('default-src', ["'self'"]); only('connect-src', ["'self'", 'blob:', 'data:']); only('img-src', ["'self'", 'blob:', 'data:']);
    only('script-src', ["'self'", "'wasm-unsafe-eval'"]); only('font-src', ["'self'"]); only('form-action', ["'none'"]);
    return `${performance.getEntriesByType('resource').length} tài nguyên, tất cả từ ${location.host}; CSP chặn kết nối ngoài`;
  });
  await run('Lưu file trên thiết bị này', () => {
    const f = new File([new Blob(['x'])], 't.txt', { type: 'text/plain' });
    assert(typeof URL.createObjectURL === 'function', 'Trình duyệt không tạo được link tải');
    return navigator.canShare?.({ files: [f] }) ? 'Tải xuống + Chia sẻ (Web Share)' : 'Tải xuống';
  });
  return results;
}

async function openSelfTest() {
  modalReturn = document.activeElement;
  const list = $('testList'); list.innerHTML = ''; $('testSummary').textContent = 'Đang chạy…'; $('testSummary').className = ''; $('testModal').classList.add('show');
  $('btnTestClose').focus();
  const res = await selfTest((r) => {
    const li = document.createElement('li'); li.dataset.testid = 'selftest-row'; li.dataset.ok = r.ok;
    li.innerHTML = `<span class="${r.ok ? 'pass' : 'fail'}">${r.ok ? '✓' : '✗'}</span><span></span><span class="muted" style="font-size:12px">${r.ms} ms</span><span class="d"></span>`;
    li.children[1].textContent = r.name; li.children[3].textContent = r.detail; list.appendChild(li);
  });
  const bad = res.filter(r => !r.ok).length;
  $('testSummary').textContent = bad ? `${bad}/${res.length} kiểm tra lỗi` : `Tất cả ${res.length} kiểm tra đạt`;
  $('testSummary').className = bad ? 'fail' : 'pass';
  document.body.dataset.selftest = bad ? 'fail' : 'pass';
  return res;
}

// ---------------- tabs & privacy ----------------
export const TABS = ['slides', 'new', 'avatar'];
const TAB_NAMES = { slides: 'Sơ đồ slide', new: 'Tạo slide mới', avatar: 'Ảnh chân dung' };
/** Tab from the URL: #slides | #new | #avatar (also accepts ?tab=…). */
export function tabFromUrl(loc = location) {
  const h = loc.hash.replace(/^#\/?/, '').split(/[?&]/)[0];
  if (TABS.includes(h)) return h;
  const q = new URLSearchParams(loc.search).get('tab');
  return TABS.includes(q) ? q : 'slides';
}
const tabUrl = (name) => `${location.origin}${location.pathname}${location.search.replace(/[?&]selftest\b[^&]*/, '')}#${name}`;
function showTab(name, { push = true } = {}) {
  if (!TABS.includes(name)) name = 'slides';
  if (push && location.hash !== '#' + name) history.pushState(null, '', '#' + name);
  document.title = `${TAB_NAMES[name]} · Org Chart Slides`;
  for (const t of document.querySelectorAll('[role=tab]')) {
    const on = t.dataset.tab === name;
    t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  document.body.dataset.tab = name;
  if (name === 'avatar') avatar.onShow();
  if (name === 'new') newDeck.onShow();
}

// ---------------- events ----------------
$('filePptx').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (state.slides.length && !confirm('Thay toàn bộ slide hiện tại bằng nội dung file này?')) return;
  showTab('slides');
  const ok = await withBusy(async () => {
    try { status('Đang đọc file PowerPoint (trên máy)…'); state.slides = await importPptx(await f.arrayBuffer()); state.sel = 0; renderAll(); return true; }
    catch (err) { console.warn(err); flash('Lỗi đọc PPTX: ' + err.message, 8000); return false; }
  });
  if (ok) processAll();
};
$('fileProject').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  showTab('slides');
  const ok = await withBusy(async () => {
    try { status('Đang mở dự án…'); state.slides = await loadProject(await f.text()); state.sel = 0; syncSettings(); renderAll(); return true; }
    catch (err) { flash('Lỗi mở dự án: ' + err.message, 8000); return false; }
  });
  if (ok) processAll();
};
$('filePhoto').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; const p = photoTarget; photoTarget = null; if (!f || !p) return;
  try { p.src = await I.loadSource(f); p.seg = null; p.out = null; p.adj = { zoom: 1, dx: 0, dy: 0, fade: null }; renderAll(); await processAll([p]); }
  catch (err) { flash('Lỗi ảnh: ' + err.message, 6000); }
};
$('fileAddPeople').onchange = async (e) => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  if (!state.slides.length) { state.slides.push({ title: '', layout: 'classic', hasLeader: true, people: [] }); state.sel = 0; }
  const added = [], empty = curSlide().people.filter(p => !p.src);   // fill empty placeholders first, in order
  let filled = 0;
  for (const f of files) {
    const fileName = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const p = empty.shift() || newPerson('', '');
    if (!p.name) p.name = fileName;
    try { p.src = await I.loadSource(f); p.seg = null; p.out = null; p.status = ''; } catch (err) { p.status = 'Lỗi: ' + err.message; }
    if (!curSlide().people.includes(p)) curSlide().people.push(p); else filled++;
    added.push(p);
  }
  renderAll();
  if (filled) flash(`Đã điền ảnh vào ${filled} ô trống${added.length > filled ? `, thêm ${added.length - filled} người mới` : ''}`, 4000);
  processAll(added.filter(p => p.src));
};
$('btnAddSlide').onclick = () => { showTab('slides'); state.slides.push({ title: '', layout: curSlide()?.layout || 'classic', hasLeader: true, people: [] }); state.sel = state.slides.length - 1; renderAll(); };
$('btnSlideUp').onclick = () => { const i = state.sel; if (i > 0) { [state.slides[i - 1], state.slides[i]] = [state.slides[i], state.slides[i - 1]]; state.sel--; renderAll(); } };
$('btnSlideDown').onclick = () => { const i = state.sel; if (i < state.slides.length - 1) { [state.slides[i + 1], state.slides[i]] = [state.slides[i], state.slides[i + 1]]; state.sel++; renderAll(); } };
$('btnSlideDel').onclick = () => { if (curSlide() && confirm('Xoá slide này?')) { state.slides.splice(state.sel, 1); state.sel = Math.max(0, state.sel - 1); renderAll(); } };
$('slideTitle').oninput = (e) => { curSlide().title = e.target.value; renderStage(); renderSlideHead(); renderSlideList(); };
$('slideLeader').onchange = (e) => { curSlide().hasLeader = e.target.checked; renderSlideHead(); renderStage(); };
$('slideTheme').appendChild(Object.assign(document.createElement('option'), { value: '', textContent: 'Theo bộ slide' }));
for (const t of C.THEMES) $('slideTheme').appendChild(Object.assign(document.createElement('option'), { value: t.id, textContent: t.name }));
$('slideTheme').onchange = (e) => { const s = curSlide(); s.style = { ...(s.style || {}), theme: e.target.value }; if (!e.target.value) delete s.style.theme; renderSlideHead(); renderStage(); };
for (const b of document.querySelectorAll('#slideShape button')) b.onclick = () => { const s = curSlide(); s.style = { ...(s.style || {}), avatarShape: b.dataset.shape }; if (!b.dataset.shape) delete s.style.avatarShape; renderSlideHead(); renderStage(); };
$('slideLayout').onchange = (e) => { curSlide().layout = e.target.value; renderSlideHead(); renderStage(); renderPeople(); };
$('btnExport').onclick = () => withBusy(async () => {
  if (!state.slides.length) return flash('Chưa có slide nào để xuất');
  const pending = state.slides.flatMap(s => s.people).filter(p => p.src && !p.out).length;
  const probs = exportProblems();
  if (probs.length && !confirm(`Lưu ý trước khi xuất:\n• ${probs.slice(0, 8).join('\n• ')}\n\nVẫn xuất PPTX?`)) return;
  status('Đang tạo PPTX trên máy…');
  try { saveBlob(await exportPptxBlob(), 'org-chart.pptx'); if (pending) flash(`Đã xuất (còn ${pending} ảnh chưa xử lý)`); }
  catch (e) { console.warn(e); flash('Lỗi xuất PPTX: ' + e.message, 8000); }
});
$('btnZip').onclick = () => withBusy(async () => {
  if (!state.slides.length) return flash('Chưa có ảnh nào');
  status('Đang đóng gói ảnh…');
  try { saveBlob(await exportZipBlob(), 'org-chart-assets.zip'); } catch (e) { flash('Lỗi: ' + e.message, 8000); }
});
$('btnSaveProject').onclick = () => withBusy(async () => { status('Đang lưu…'); saveBlob(await saveProjectBlob(), 'org-chart-project.json'); });
$('btnSelfTest').onclick = openSelfTest;
const toggleFull = (on) => { $('stageWrap').classList.toggle('full', on); $('btnStageFull').textContent = on ? '✕' : '⤢'; $('btnStageFull').setAttribute('aria-label', on ? 'Đóng xem cỡ lớn' : 'Xem slide cỡ lớn'); };
$('btnStageFull').onclick = () => toggleFull(!$('stageWrap').classList.contains('full'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('stageWrap').classList.contains('full')) toggleFull(false); });
let modalReturn = null;
function closeModal() { $('testModal').classList.remove('show'); modalReturn?.focus?.(); }
$('btnTestClose').onclick = closeModal;
$('testModal').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
  if (e.key === 'Tab') {   // keep focus inside the dialog
    const f = [...$('testModal').querySelectorAll('button, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
// <label for=file tabindex=0> acts as a button: Enter / Space open the picker
document.addEventListener('keydown', (e) => {
  const l = e.target.closest?.('label[for][tabindex]');
  if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $(l.htmlFor)?.click(); }
});
$('btnPrivacyHide').onclick = () => { $('privacy').hidden = true; try { localStorage.setItem('oct.privacyHidden', '1'); } catch {} };
$('privacyBadge').onclick = () => { $('privacy').hidden = false; $('privacy').scrollIntoView({ behavior: 'smooth' }); };
try { if (localStorage.getItem('oct.privacyHidden') === '1') $('privacy').hidden = true; } catch {}
for (const t of document.querySelectorAll('[role=tab]')) {
  t.onclick = () => showTab(t.dataset.tab);
  t.onkeydown = (e) => {
    const tabs = [...document.querySelectorAll('[role=tab]')], i = tabs.indexOf(t);
    const go = (n) => { n.focus(); showTab(n.dataset.tab); };
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') go(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]);
    else if (e.key === 'Home') { e.preventDefault(); go(tabs[0]); } else if (e.key === 'End') { e.preventDefault(); go(tabs[tabs.length - 1]); }
  };
}
window.addEventListener('hashchange', () => showTab(tabFromUrl(), { push: false }));
window.addEventListener('popstate', () => showTab(tabFromUrl(), { push: false }));
$('btnShareTab').onclick = async () => {
  const name = document.body.dataset.tab, url = tabUrl(name), title = `${TAB_NAMES[name]} · Org Chart Slides`;
  flash(`Link tab “${TAB_NAMES[name]}”: ${url}`, 10000);          // always visible, whatever the platform supports
  if (matchMedia('(pointer: coarse)').matches && navigator.share) { navigator.share({ title, url }).catch(() => {}); return; }
  try { await navigator.clipboard.writeText(url); flash(`Đã sao chép link tab “${TAB_NAMES[name]}”: ${url}`, 6000); } catch {}
};

// settings
const bgSelect = $('setBg');
for (const [cat, label] of C.BG_CATEGORIES) {
  const og = document.createElement('optgroup'); og.label = label;
  for (const p of C.BG_PRESETS.filter(x => x.cat === cat && x.type !== 'none')) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.name; og.appendChild(o); }
  bgSelect.appendChild(og);
}
const SETTINGS = [['setCard', 'card'], ['setTitle', 'titleBg'], ['setCardText', 'cardText'], ['setFaceH', 'faceH', v => `${Math.round(v * 100)}%`, 'vFaceH'], ['setFaceCY', 'faceCY', v => `${Math.round(v * 100)}%`, 'vFaceCY'], ['setMaxZoom', 'maxZoom', v => `×${(+v).toFixed(2)}`, 'vMaxZoom'], ['setFade', 'fade', v => `${Math.round(v * 100)}%`, 'vFade']];
export function syncSettings() {
  for (const [id, key, fmt, out] of SETTINGS) { $(id).value = state.settings[key]; if (out) $(out).textContent = fmt(state.settings[key]); }
  const b = C.resolveBg(state.settings.bg);
  if (b.id === 'custom') { let o = bgSelect.querySelector('option[value=custom]'); if (!o) { o = document.createElement('option'); o.value = 'custom'; o.textContent = 'Tuỳ chọn (từ tab Ảnh chân dung)'; bgSelect.prepend(o); } }
  bgSelect.value = b.id;
  $('setTheme').value = C.THEMES.some(t => t.id === state.settings.theme) ? state.settings.theme : 'custom';
  for (const btn of document.querySelectorAll('#setShape button')) btn.setAttribute('aria-pressed', btn.dataset.shape === state.settings.avatarShape);
  $('setRing').checked = !!state.settings.ringOn;
}
for (const [id, key, fmt, out] of SETTINGS) {
  $(id).addEventListener('input', (e) => {
    state.settings[key] = e.target.type === 'range' ? +e.target.value : e.target.value;
    if (out) $(out).textContent = fmt(state.settings[key]);
    if (['card', 'titleBg', 'cardText'].includes(key)) { state.settings.theme = 'custom'; syncSettings(); return renderStage(); }
    reframeAll();
  });
}
for (const t of C.THEMES) { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; $('setTheme').appendChild(o); }
{ const o = document.createElement('option'); o.value = 'custom'; o.textContent = 'Tuỳ chỉnh'; o.hidden = true; $('setTheme').appendChild(o); }
$('setTheme').onchange = (e) => { if (e.target.value === 'custom') return; const prevBg = JSON.stringify(state.settings.bg); Object.assign(state.settings, C.themePatch(e.target.value)); syncSettings(); renderStage(); if (JSON.stringify(state.settings.bg) !== prevBg) reframeAll(); };
for (const btn of document.querySelectorAll('#setShape button')) btn.onclick = () => { state.settings.avatarShape = btn.dataset.shape; syncSettings(); renderStage(); };
$('setRing').onchange = (e) => { state.settings.ringOn = e.target.checked; renderStage(); };
bgSelect.onchange = () => { if (bgSelect.value !== 'custom') { state.settings.bg = bgSelect.value; reframeAll(); } };
export function setSlideBackground(spec) { state.settings.bg = spec; syncSettings(); reframeAll(); }

observePt($('stage'));
export function applyDeck(slides, patch) {
  if (state.slides.length && !confirm('Thay toàn bộ slide hiện tại bằng bộ slide mới?')) return false;
  const prevBg = JSON.stringify(state.settings.bg);
  Object.assign(state.settings, patch);
  state.slides = slides.map(s => ({ title: s.title, layout: s.layout, hasLeader: s.hasLeader, style: { ...(s.style || {}) }, people: s.people.map(p => newPerson(p.name, p.title, p.level)) }));
  state.sel = 0; syncSettings(); showTab('slides'); renderAll();
  if (JSON.stringify(state.settings.bg) !== prevBg) reframeAll();
  flash(`Đã tạo ${slides.length} trang — bấm “Thêm ảnh” ở từng người`, 5000);
  return true;
}
if (matchMedia('(max-width: 900px)').matches) $('settingsBox').open = false;
syncSettings(); renderAll();
const avatar = initAvatar({ slideState: state, setSlideBackground, showTab });
const newDeck = initNewDeck({ applyDeck, getSettings: () => state.settings });
for (const l of C.LAYOUTS) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.name; $('slideLayout').appendChild(o); }

// test hooks (used by e2e tests; harmless in production)
window.App = { state, C, I, newDeck, applyDeck, tabFromUrl, selfTest, openSelfTest, importPptx, processAll, exportPptxBlob, exportZipBlob, saveProjectBlob, isBusy, showTab, avatar };
document.body.dataset.ready = '1';
const qs = new URLSearchParams(location.search);
showTab(tabFromUrl(), { push: false });
if (!location.hash) history.replaceState(null, '', '#' + tabFromUrl());
if (qs.has('selftest')) openSelfTest();
