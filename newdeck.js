// newdeck.js — "Tạo slide mới": build a multi-page deck from scratch.
// Deck-wide design (theme, avatar shape, portrait background) + a list of pages, each with its own
// title, layout, number of people, leader row and optional style overrides.
import * as C from './core.js';
import { $, esc } from './ui.js';
import { drawSlide, observePt } from './stage.js';

/** Placeholder people for a page. */
export function placeholderPeople(count, layout, hasLeader) {
  return Array.from({ length: count }, (_, i) => ({
    name: '', title: '',   // empty = placeholder; the editor shows hints, export warns
    level: layout === 'branches' ? (i === 0 && hasLeader ? 0 : (i - (hasLeader ? 1 : 0)) % 3 === 0 ? 1 : 2) : undefined,
  }));
}

const cleanStyle = (st = {}) => Object.fromEntries(Object.entries(st).filter(([, v]) => v !== '' && v != null));

/** Pure: page specs -> slides (plain people; the app turns them into editable persons). */
export function buildDeck(pages) {
  return pages.map(p => ({
    title: (p.title || '').trim(), layout: p.layout, hasLeader: !!p.hasLeader, style: cleanStyle(p.style),
    people: placeholderPeople(Math.max(1, Math.min(16, p.count | 0)), p.layout, !!p.hasLeader),
  }));
}

let pid = 0;
export const newPage = (o = {}) => ({ title: '', layout: 'classic', count: 7, hasLeader: true, ...o, id: ++pid, style: { theme: '', avatarShape: '', ...(o.style || {}) } });

export function initNewDeck({ applyDeck }) {
  const W = {
    deck: { theme: 'bronze', avatarShape: 'circle', ringOn: true, bg: null },
    pages: [newPage({ title: 'BAN LÃNH ĐẠO', layout: 'tree', count: 5 }), newPage({ title: 'SƠ ĐỒ TỔ CHỨC MIỀN BẮC', layout: 'classic', count: 7 })],
    sel: 0,
  };
  const deckSettings = () => ({ ...C.themePatch(W.deck.theme), avatarShape: W.deck.avatarShape, ringOn: W.deck.ringOn, ...(W.deck.bg ? { bg: W.deck.bg } : {}) });
  const cur = () => W.pages[W.sel];
  const sample = (p, layout = p.layout) => {
    const [s] = buildDeck([{ ...p, layout }]);
    s.people.forEach((x, i) => { x.name = i === 0 && s.hasLeader ? 'Họ và tên lãnh đạo' : `Họ và tên ${i + (s.hasLeader ? 0 : 1)}`; x.title = i === 0 && s.hasLeader ? 'Chức danh lãnh đạo' : 'Chức danh'; });
    return s;
  };
  const summary = (p) => `${C.LAYOUTS.find(l => l.id === p.layout).name} · ${p.count} người${p.style.theme ? ' · ' + C.themeById(p.style.theme).name : ''}`;

  // ---------- deck design ----------
  const tg = $('ndThemes');
  for (const t of C.THEMES) {
    const b = document.createElement('button'); b.className = 'nd-theme'; b.dataset.theme = t.id;
    b.innerHTML = `<span class="sw4"><i style="background:${t.titleBg}"></i><i style="background:${t.card}"></i><i style="background:${t.line}"></i><i style="background:${t.slideBg}"></i></span><b>${esc(t.name)}</b>`;
    b.onclick = () => { W.deck.theme = t.id; W.deck.bg = null; render(); };
    tg.appendChild(b);
  }
  for (const b of document.querySelectorAll('#ndShape button')) b.onclick = () => { W.deck.avatarShape = b.dataset.shape; render(); };
  $('ndRing').onchange = (e) => { W.deck.ringOn = e.target.checked; render(); };
  const bgSel = $('ndBg');
  bgSel.appendChild(Object.assign(document.createElement('option'), { value: '', textContent: 'Theo theme' }));
  for (const [cat, label] of C.BG_CATEGORIES) {
    const og = document.createElement('optgroup'); og.label = label;
    for (const p of C.BG_PRESETS.filter(x => x.cat === cat && x.type !== 'none' && x.type !== 'blur')) og.appendChild(Object.assign(document.createElement('option'), { value: p.id, textContent: p.name }));
    bgSel.appendChild(og);
  }
  bgSel.onchange = () => { W.deck.bg = bgSel.value || null; render(); };

  // ---------- page list ----------
  function renderPages() {
    const el = $('ndPages'); el.innerHTML = '';
    W.pages.forEach((p, i) => {
      const c = document.createElement('div'); c.className = 'nd-page' + (i === W.sel ? ' on' : ''); c.dataset.testid = 'nd-page';
      c.innerHTML = `<button class="pick" aria-label="Chỉnh trang ${i + 1}"><div class="stage mini"></div></button>
        <div class="meta"><b>Trang ${i + 1}</b><span class="t"></span><span class="s"></span></div>
        <div class="tools"><button class="icon up" aria-label="Chuyển trang ${i + 1} lên" title="Lên">↑</button><button class="icon down" aria-label="Chuyển trang ${i + 1} xuống" title="Xuống">↓</button><button class="icon dup" aria-label="Nhân bản trang ${i + 1}" title="Nhân bản">⧉</button><button class="icon del" aria-label="Xoá trang ${i + 1}" title="Xoá">✕</button></div>`;
      c.querySelector('.t').textContent = p.title || '(không tiêu đề)';
      c.querySelector('.s').textContent = summary(p);
      c.querySelector('.pick').onclick = () => { W.sel = i; render(); $('ndPageEditor').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
      const up = c.querySelector('.up'), down = c.querySelector('.down'), del = c.querySelector('.del');
      up.disabled = i === 0; down.disabled = i === W.pages.length - 1; del.disabled = W.pages.length === 1;
      up.onclick = () => { [W.pages[i - 1], W.pages[i]] = [W.pages[i], W.pages[i - 1]]; W.sel = i - 1; render(); };
      down.onclick = () => { [W.pages[i + 1], W.pages[i]] = [W.pages[i], W.pages[i + 1]]; W.sel = i + 1; render(); };
      c.querySelector('.dup').onclick = () => { W.pages.splice(i + 1, 0, newPage({ ...structuredClone(p), title: p.title ? `${p.title} (bản sao)` : '' })); W.sel = i + 1; render(); };
      del.onclick = () => { W.pages.splice(i, 1); W.sel = Math.min(W.sel, W.pages.length - 1); render(); };
      el.appendChild(c);
      const st = c.querySelector('.stage'); st.setAttribute('aria-hidden', 'true'); observePt(st);
      drawSlide(st, sample(p), deckSettings(), { placeholderNames: true });
    });
    const add = document.createElement('button'); add.className = 'nd-add'; add.dataset.testid = 'nd-add-tile';
    add.innerHTML = '<span aria-hidden="true">＋</span>Thêm trang';
    add.onclick = addPage; el.appendChild(add);
    $('ndCount').textContent = W.pages.length;
  }
  function addPage() {
    const base = cur();
    W.pages.push(newPage({ layout: base?.layout || 'classic', count: base?.count || 7, hasLeader: base?.hasLeader ?? true, style: { ...(base?.style || {}) }, title: `TRANG ${W.pages.length + 1}` }));
    W.sel = W.pages.length - 1; render();
    $('ndTitle').focus(); $('ndTitle').select();
  }
  $('ndAddPage').onclick = addPage;

  // ---------- page editor ----------
  const lg = $('ndLayouts');
  for (const l of C.LAYOUTS) {
    const b = document.createElement('button'); b.className = 'nd-card'; b.dataset.layout = l.id;
    b.innerHTML = `<div class="stage mini"></div><b>${esc(l.name)}</b><span>${esc(l.hint)}</span>`;
    b.onclick = () => { cur().layout = l.id; render(); };
    b.querySelector('.stage').setAttribute('aria-hidden', 'true');
    lg.appendChild(b); observePt(b.querySelector('.stage'));
  }
  const pageTheme = $('ndPageTheme');
  pageTheme.appendChild(Object.assign(document.createElement('option'), { value: '', textContent: 'Theo bộ slide' }));
  for (const t of C.THEMES) pageTheme.appendChild(Object.assign(document.createElement('option'), { value: t.id, textContent: t.name }));
  pageTheme.onchange = () => { cur().style.theme = pageTheme.value; render(); };
  for (const b of document.querySelectorAll('#ndPageShape button')) b.onclick = () => { cur().style.avatarShape = b.dataset.shape; render(); };
  $('ndTitle').oninput = (e) => { cur().title = e.target.value; renderPages(); renderPreview(); };
  $('ndPerMinus').onclick = () => { cur().count = Math.max(1, cur().count - 1); render(); };
  $('ndPerPlus').onclick = () => { cur().count = Math.min(16, cur().count + 1); render(); };
  $('ndLeader').onchange = (e) => { cur().hasLeader = e.target.checked; render(); };

  function renderEditor() {
    const p = cur();
    $('ndPageNo').textContent = W.sel + 1;
    if (document.activeElement !== $('ndTitle')) $('ndTitle').value = p.title;
    $('ndPerV').textContent = p.count; $('ndLeader').checked = p.hasLeader;
    pageTheme.value = p.style.theme || '';
    for (const b of document.querySelectorAll('#ndPageShape button')) b.setAttribute('aria-pressed', (b.dataset.shape || '') === (p.style.avatarShape || ''));
    for (const b of lg.children) {
      b.setAttribute('aria-pressed', b.dataset.layout === p.layout);
      drawSlide(b.querySelector('.stage'), sample(p, b.dataset.layout), deckSettings(), { placeholderNames: true });
    }
  }
  function renderPreview() {
    const L = drawSlide($('ndPreview'), sample(cur()), deckSettings(), { placeholderNames: true });
    const bad = W.pages.map((p, i) => [i, C.computeLayout(sample(p)).warnings]).filter(([, w]) => w.length);
    $('ndWarn').textContent = bad.map(([i, w]) => `Trang ${i + 1}: ${w[0]}`).join(' ');
    $('ndPreviewLabel').textContent = `Xem trước trang ${W.sel + 1}/${W.pages.length}`;
    $('ndCreate').textContent = `Tạo bộ slide (${W.pages.length} trang)`;
    $('ndCreate').disabled = bad.length > 0;
    return L;
  }
  function renderDeck() {
    for (const b of tg.children) b.setAttribute('aria-pressed', b.dataset.theme === W.deck.theme);
    for (const b of document.querySelectorAll('#ndShape button')) b.setAttribute('aria-pressed', b.dataset.shape === W.deck.avatarShape);
    $('ndRing').checked = W.deck.ringOn; bgSel.value = W.deck.bg || '';
  }
  function render() { renderDeck(); renderPages(); renderEditor(); renderPreview(); }

  $('ndCreate').onclick = () => applyDeck(buildDeck(W.pages), deckSettings());
  observePt($('ndPreview'));
  render();
  return { W, render, addPage, onShow: render };
}
