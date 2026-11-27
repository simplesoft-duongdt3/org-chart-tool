// avatar.js — "Ảnh chân dung" tab: portrait avatars with background presets.
// Style (background, effects, frame, size) applies to the whole batch so a team's avatars match;
// framing and tone are per photo.
import * as C from './core.js';
import * as I from './imaging.js';
import { $, esc, status, flash, withBusy, saveBlob } from './ui.js';

const ZMIN = 0.5, ZMAX = 3;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TONE0 = () => ({ brightness: 0, contrast: 0, saturation: 0 });
const ADJ0 = () => ({ zoom: 1, dx: 0, dy: 0 });

export function initAvatar({ slideState, setSlideBackground, showTab }) {
  const A = {
    items: [], sel: 0, cat: 'all', compare: false,
    style: { bg: C.DEFAULT_BG_ID, blur: 18, softness: 0, shadow: 0, vignette: 0, shape: 'circle' },
    out: { size: 1080, format: 'png' },
    custom: { type: 'radial', colors: ['#E8DFCF', '#9C8160'] },
  };
  let seq = 0;
  const cur = () => A.items[A.sel];
  const newItem = (name, src) => ({ id: ++seq, name, src, seg: null, adj: ADJ0(), tone: TONE0(), status: 'Chờ xử lý', thumb: null, _subject: null });

  // ---------- background swatches ----------
  const cssBg = (spec) => {
    spec = C.resolveBg(spec);
    if (spec.type === 'solid') return spec.colors[0];
    if (spec.type === 'linear') return `linear-gradient(${spec.angle ?? 180}deg, ${spec.colors.join(', ')})`;
    if (spec.type === 'radial') return `radial-gradient(circle at 50% 38%, ${spec.colors.join(', ')})`;
    if (spec.type === 'blur') return 'radial-gradient(circle at 35% 35%, #d9c7b0, #7f8a99 60%, #4b5563)';
    return 'repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0 / 12px 12px';
  };
  const bgId = () => (typeof A.style.bg === 'string' ? A.style.bg : 'custom');

  function renderCats() {
    const el = $('avCats'); el.innerHTML = '';
    for (const [id, label] of [['all', 'Tất cả'], ...C.BG_CATEGORIES]) {
      const b = document.createElement('button'); b.className = 'chip' + (A.cat === id ? ' on' : ''); b.textContent = label;
      b.setAttribute('aria-pressed', A.cat === id); b.onclick = () => { A.cat = id; renderCats(); renderSwatches(); };
      el.appendChild(b);
    }
  }
  function renderSwatches() {
    const el = $('avSwatches'); el.innerHTML = '';
    const list = C.BG_PRESETS.filter(p => A.cat === 'all' || p.cat === A.cat);
    const add = (id, name, spec, onPick) => {
      const b = document.createElement('button'); b.className = 'swatch' + (bgId() === id ? ' on' : ''); b.dataset.bg = id; b.title = name;
      b.setAttribute('aria-pressed', bgId() === id);
      b.innerHTML = `<span class="sw" style="background:${cssBg(spec)}"></span><span class="nm">${esc(name)}</span>`;
      b.onclick = onPick; el.appendChild(b);
    };
    for (const p of list) add(p.id, p.name, p.id, () => setBg(p.id));
    if (A.cat === 'all' || A.cat === 'special') add('custom', 'Tự chọn màu', { id: 'custom', ...A.custom }, () => setBg({ id: 'custom', ...A.custom }));
    const spec = C.resolveBg(A.style.bg);
    $('avBlurRow').hidden = spec.type !== 'blur';
    $('avCustomRow').hidden = bgId() !== 'custom';
    $('avBgName').textContent = spec.name;
    $('avToSlides').disabled = spec.type === 'none';
  }
  function setBg(spec) { A.style.bg = spec; renderSwatches(); syncFormat(); schedule(); thumbsLater(); }

  // ---------- strip ----------
  function renderStrip() {
    const el = $('avStrip'); el.innerHTML = '';
    A.items.forEach((it, i) => {
      const b = document.createElement('div'); b.className = 'av-thumb' + (i === A.sel ? ' on' : ''); b.dataset.testid = 'av-item';
      b.dataset.status = it.status.startsWith('Xong') ? 'done' : it.status.startsWith('Lỗi') ? 'error' : 'pending';
      b.innerHTML = `<button class="pick" title="${esc(it.name)}" aria-label="Chọn ${esc(it.name)}">${it.thumb ? `<img src="${it.thumb}" alt="">` : '<span class="ph"></span>'}</button><span class="nm">${esc(it.name)}</span><button class="rm" aria-label="Bỏ ảnh ${esc(it.name)}">✕</button>`;
      b.querySelector('.pick').onclick = () => { A.sel = i; renderStrip(); syncPhotoControls(); schedule(); };
      b.querySelector('.rm').onclick = () => {
        const [gone] = A.items.splice(i, 1), prevSel = A.sel;
        A.sel = clamp(A.sel - (i <= A.sel ? 1 : 0), 0, Math.max(0, A.items.length - 1)); renderStrip(); syncPhotoControls(); schedule();
        const undo = document.createElement('button'); undo.textContent = 'Hoàn tác';
        undo.onclick = () => { A.items.splice(i, 0, gone); A.sel = prevSel; renderStrip(); syncPhotoControls(); schedule(); flash('Đã khôi phục ảnh', 2000); };
        flash(`Đã bỏ ảnh “${gone.name}”`, 6000, [undo]);
      };
      el.appendChild(b);
    });
    $('avEmpty').hidden = A.items.length > 0;
    $('avCanvas').hidden = !A.items.length;
    document.querySelectorAll('.av-needs-photo').forEach(e => { e.disabled = !A.items.length; });
    $('avCount').textContent = A.items.length ? `${A.items.length} ảnh` : '';
  }

  // ---------- preview ----------
  const cv = $('avCanvas'), ctx = cv.getContext('2d');
  let token = 0, pending = false;
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; draw(); }); }
  async function draw() {
    const it = cur();
    if (!it) return;
    const css = cv.getBoundingClientRect().width || 480;
    const N = Math.round(clamp(css * (window.devicePixelRatio || 1), 300, 900));
    const my = ++token;
    let out;
    try {
      if (!it.src) return;
      if (A.compare || !it.seg) out = await I.renderOriginal(it, N);
      else out = (await I.renderPortrait(it, { N, adj: it.adj, tone: it.tone, style: A.style })).canvas;
    } catch (e) { console.warn(e); return; }
    if (my !== token) return;   // a newer frame is coming
    cv.width = N; cv.height = N; ctx.clearRect(0, 0, N, N); ctx.drawImage(out, 0, 0);
    if (it.seg && !A.compare) {   // source pixels per output pixel at the chosen export size
      const fr = C.computeFrame({ W: it.src.W, H: it.src.H, face: it.seg.face }, { ...C.DEFAULTS, size: A.out.size }, it.adj);
      $('avResWarn').textContent = fr.scale > 2.5 ? `Ảnh gốc nhỏ (${it.src.W}×${it.src.H}px) — xuất ${A.out.size}px sẽ bị mờ; nên chọn cỡ nhỏ hơn hoặc dùng ảnh gốc lớn hơn.` : '';
    }
    $('avZoomVal').textContent = `${Math.round(it.adj.zoom * 100)}%`;
    cv.dataset.rendered = String(Date.now());
  }
  let thumbTimer;
  function thumbsLater() { clearTimeout(thumbTimer); thumbTimer = setTimeout(updateThumbs, 400); }
  async function updateThumbs() {
    for (const it of A.items) if (it.seg) await updateThumb(it);
    renderStrip();
  }
  async function updateThumb(it) {
    const { canvas } = await I.renderPortrait(it, { N: 160, adj: it.adj, tone: it.tone, style: A.style });
    const b = await I.toBlob(canvas, 'image/png');
    if (it.thumb) URL.revokeObjectURL(it.thumb);
    it.thumb = URL.createObjectURL(b);
  }

  // pointer: drag to move, pinch / wheel to zoom, double-click to reset
  const pts = new Map(); let pinch0 = null;
  const setAdj = (fn) => { const it = cur(); if (!it?.seg) return; fn(it.adj); it.adj.zoom = clamp(it.adj.zoom, ZMIN, ZMAX); it.adj.dx = clamp(it.adj.dx, -0.6, 0.6); it.adj.dy = clamp(it.adj.dy, -0.6, 0.6); syncPhotoControls(); schedule(); };
  cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch {} pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) pinch0 = null; cv.classList.add('grabbing'); });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), w = cv.getBoundingClientRect().width;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) setAdj(a => { a.dx += (e.clientX - prev.x) / w; a.dy += (e.clientY - prev.y) / w; });
    else if (pts.size === 2) {
      const [p, q] = [...pts.values()], d = Math.hypot(p.x - q.x, p.y - q.y);
      if (pinch0) setAdj(a => { a.zoom *= d / pinch0; });
      pinch0 = d;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); pinch0 = null; if (!pts.size) { cv.classList.remove('grabbing'); thumbsLater(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  // wheel zooms only when the user is working on the photo (canvas focused) or holds Ctrl/⌘ — otherwise the page scrolls
  cv.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey || document.activeElement === cv)) return; e.preventDefault(); setAdj(a => { a.zoom *= Math.exp(-e.deltaY * 0.0015); }); thumbsLater(); }, { passive: false });
  cv.addEventListener('pointerdown', () => cv.focus({ preventScroll: true }));
  cv.addEventListener('dblclick', () => { setAdj(a => Object.assign(a, ADJ0())); thumbsLater(); });
  cv.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.01, map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (map[e.key]) { e.preventDefault(); setAdj(a => { a.dx += map[e.key][0]; a.dy += map[e.key][1]; }); }
    else if (e.key === '+' || e.key === '=') setAdj(a => { a.zoom *= 1.05; });
    else if (e.key === '-') setAdj(a => { a.zoom /= 1.05; });
    else if (e.key === '0') setAdj(a => Object.assign(a, ADJ0()));
  });
  $('avZoomIn').onclick = () => { setAdj(a => { a.zoom *= 1.1; }); thumbsLater(); };
  $('avZoomOut').onclick = () => { setAdj(a => { a.zoom /= 1.1; }); thumbsLater(); };
  $('avZoomVal').onclick = () => { setAdj(a => { a.zoom = 1; }); thumbsLater(); };
  $('avFit').onclick = () => { setAdj(a => Object.assign(a, ADJ0())); thumbsLater(); };
  const cmp = $('avCompare');
  const cmpOn = (e) => { e.preventDefault(); A.compare = true; cmp.classList.add('on'); schedule(); };
  const cmpOff = () => { if (!A.compare) return; A.compare = false; cmp.classList.remove('on'); schedule(); };
  cmp.addEventListener('pointerdown', cmpOn); cmp.addEventListener('pointerup', cmpOff); cmp.addEventListener('pointerleave', cmpOff); cmp.addEventListener('pointercancel', cmpOff);
  cmp.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') cmpOn(e); });
  cmp.addEventListener('keyup', cmpOff);
  cmp.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- controls ----------
  const PHOTO = [['avZoom', 'adj', 'zoom', v => `${Math.round(v * 100)}%`], ['avDx', 'adj', 'dx', v => `${Math.round(v * 100)}`], ['avDy', 'adj', 'dy', v => `${Math.round(v * 100)}`],
    ['avBright', 'tone', 'brightness', v => `${Math.round(v * 100)}`], ['avContrast', 'tone', 'contrast', v => `${Math.round(v * 100)}`], ['avSat', 'tone', 'saturation', v => `${Math.round(v * 100)}`]];
  const STYLE = [['avBlur', 'blur', v => `${v}`], ['avSoft', 'softness', v => `${v}`], ['avShadow', 'shadow', v => `${Math.round(v * 100)}%`], ['avVignette', 'vignette', v => `${Math.round(v * 100)}%`]];
  function syncPhotoControls() {
    const it = cur();
    for (const [id, group, key, fmt] of PHOTO) { const v = it ? it[group][key] : (group === 'adj' && key === 'zoom' ? 1 : 0); $(id).value = v; $(id + 'V').textContent = fmt(v); }
    $('avName').value = it?.name || '';
    $('avZoomVal').textContent = `${Math.round((it?.adj.zoom || 1) * 100)}%`;
  }
  for (const [id, group, key, fmt] of PHOTO) $(id).addEventListener('input', (e) => { const it = cur(); if (!it) return; it[group][key] = +e.target.value; $(id + 'V').textContent = fmt(+e.target.value); schedule(); thumbsLater(); });
  for (const [id, key, fmt] of STYLE) $(id).addEventListener('input', (e) => { A.style[key] = +e.target.value; $(id + 'V').textContent = fmt(+e.target.value); schedule(); thumbsLater(); });
  $('avToneAll').onclick = () => { const it = cur(); if (!it) return; for (const x of A.items) { x.tone = { ...it.tone }; } schedule(); thumbsLater(); flash(`Đã áp dụng độ sáng / tương phản / màu cho ${A.items.length} ảnh`, 3000); };
  $('avResetPhoto').onclick = () => { const it = cur(); if (!it) return; it.adj = ADJ0(); it.tone = TONE0(); syncPhotoControls(); schedule(); thumbsLater(); };
  $('avName').oninput = (e) => { const it = cur(); if (it) { it.name = e.target.value; } };
  $('avName').onchange = () => renderStrip();
  for (const b of document.querySelectorAll('#avShape button')) b.onclick = () => { A.style.shape = b.dataset.shape; syncShape(); syncFormat(); schedule(); thumbsLater(); };
  function syncShape() { for (const b of document.querySelectorAll('#avShape button')) b.setAttribute('aria-pressed', b.dataset.shape === A.style.shape); }
  for (const b of document.querySelectorAll('#avFormat button')) b.onclick = () => { A.out.format = b.dataset.fmt; syncFormat(); };
  function syncFormat() {
    const transparent = C.resolveBg(A.style.bg).type === 'none';
    if (transparent && A.out.format === 'jpg') A.out.format = 'png';
    $('avFmtJpg').disabled = transparent;
    $('avFmtJpg').title = transparent ? 'JPG không hỗ trợ nền trong suốt' : '';
    for (const b of document.querySelectorAll('#avFormat button')) b.setAttribute('aria-pressed', b.dataset.fmt === A.out.format);
    $('avFmtHint').textContent = A.out.format === 'jpg' && A.style.shape !== 'square' ? 'JPG: góc ngoài khung sẽ là màu trắng.' : A.out.format === 'png' && A.style.shape !== 'square' ? 'PNG: góc ngoài khung trong suốt.' : '';
  }
  $('avSize').onchange = (e) => { A.out.size = +e.target.value; schedule(); };
  $('avCustomType').onchange = (e) => { A.custom.type = e.target.value; setBg({ id: 'custom', ...A.custom }); };
  $('avC1').oninput = (e) => { A.custom.colors[0] = e.target.value; setBg({ id: 'custom', ...A.custom, colors: [...A.custom.colors] }); };
  $('avC2').oninput = (e) => { A.custom.colors[1] = e.target.value; setBg({ id: 'custom', ...A.custom, colors: [...A.custom.colors] }); };

  // ---------- input ----------
  async function addFiles(files) {
    const added = [], failed = [];
    for (const f of files) {
      try { added.push(newItem(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), await I.loadSource(f))); }
      catch { failed.push(f.name); }
    }
    A.failed = failed;
    if (!added.length) return flash(`Không đọc được: ${failed.join(', ')}`, 8000);
    A.items.push(...added); A.sel = A.items.length - added.length;
    renderStrip(); syncPhotoControls();
    await processItems(added);
  }
  async function processItems(list) {
    await withBusy(async () => {
      status('Đang khởi động AI trên máy…', 0);
      try { await I.getVision(); } catch (e) { console.warn(e); }
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        status(`Đang tách nền ${i + 1}/${list.length} — trên máy của bạn`, i / list.length);
        try { if (!it.seg) await I.segment(it); await updateThumb(it); it.status = 'Xong'; }
        catch (e) { console.warn(e); it.status = 'Lỗi: ' + (e.message || e); }
        renderStrip(); if (it === cur()) schedule();
        await new Promise(r => setTimeout(r));
      }
      const bad = list.filter(x => x.status.startsWith('Lỗi')).length, unread = A.failed || [];
      A.failed = [];
      const msg = [`Đã tách nền ${list.length - bad} ảnh`, bad && `${bad} ảnh lỗi`, unread.length && `không đọc được: ${unread.join(', ')}`].filter(Boolean).join(' · ');
      flash(msg, unread.length || bad ? 9000 : 3500);
    });
  }
  $('avFromSlides2').onclick = () => $('avFromSlides').click();
  $('avFiles').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f); };
  $('avFromSlides').onclick = async () => {
    const people = slideState.slides.flatMap(s => s.people).filter(p => p.src);
    if (!people.length) return flash('Tab Sơ đồ slide chưa có ảnh nào', 4000);
    const have = new Set(A.items.map(it => it.src));
    const fresh = people.filter(p => !have.has(p.src)).map(p => Object.assign(newItem(C.normName(p.name) || 'Ảnh', p.src), { seg: p.seg }));
    if (!fresh.length) return flash('Đã lấy hết ảnh từ slide');
    A.items.push(...fresh); A.sel = A.items.length - fresh.length; renderStrip(); syncPhotoControls();
    await processItems(fresh);
  };
  // drag & drop files onto the stage
  const stage = $('avStageWrap');
  stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drop'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
  stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('drop'); const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/')); if (f.length) addFiles(f); });

  // ---------- output ----------
  async function renderOut(it) {
    const fmt = A.out.format, { canvas } = await I.renderPortrait(it, { N: A.out.size, adj: it.adj, tone: it.tone, style: A.style, opaque: fmt === 'jpg' });
    return I.toBlob(canvas, fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
  }
  $('avDownload').onclick = () => withBusy(async () => {
    const it = cur(); if (!it?.seg) return flash('Ảnh chưa xử lý xong');
    status('Đang tạo ảnh…');
    saveBlob(await renderOut(it), C.avatarFileName(A.sel, it.name, A.out.format));
  });
  $('avZipAll').onclick = () => withBusy(async () => {
    const ready = A.items.filter(it => it.seg); if (!ready.length) return flash('Chưa có ảnh nào xử lý xong');
    const zip = new window.JSZip();
    for (let i = 0; i < A.items.length; i++) {
      const it = A.items[i]; if (!it.seg) continue;
      status(`Đang tạo ảnh ${i + 1}/${A.items.length}…`, i / A.items.length);
      zip.file(C.avatarFileName(i, it.name, A.out.format), await renderOut(it));
    }
    saveBlob(await zip.generateAsync({ type: 'blob' }), 'avatars.zip');
  });
  $('avToSlides').onclick = () => {
    const spec = C.resolveBg(A.style.bg);
    if (spec.type === 'none') return;
    setSlideBackground(typeof A.style.bg === 'string' ? A.style.bg : { ...spec });
    flash(`Đã dùng nền “${spec.name}” cho ảnh trong slide`, 4000);
  };

  new ResizeObserver(() => schedule()).observe(cv);
  renderCats(); renderSwatches(); renderStrip(); syncPhotoControls(); syncShape(); syncFormat();
  for (const [id, key, fmt] of STYLE) { $(id).value = A.style[key]; $(id + 'V').textContent = fmt(A.style[key]); }
  $('avSize').value = A.out.size; $('avC1').value = A.custom.colors[0]; $('avC2').value = A.custom.colors[1]; $('avCustomType').value = A.custom.type;

  return { A, addFiles, onShow: () => schedule(), renderOut, setBg };
}
