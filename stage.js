// stage.js — HTML preview of one slide (same geometry as the PPTX export).
import * as C from './core.js';
import { esc } from './ui.js';

const pct = (v, total) => `${(v / total) * 100}%`;
function place(el, b) { Object.assign(el.style, { left: pct(b.x, C.GEOM.SW), top: pct(b.y, C.GEOM.SH), width: pct(b.w, C.GEOM.SW), height: pct(b.h, C.GEOM.SH) }); return el; }
const div = (cls, b) => { const d = document.createElement('div'); d.className = cls; return b ? place(d, b) : d; };

/** Keep --pt (1 point in px) in sync with the stage width so text scales like PowerPoint. */
export function observePt(el) {
  const set = (w) => el.style.setProperty('--pt', `${w / 720}px`);
  set(el.getBoundingClientRect().width || 720);
  new ResizeObserver(([e]) => set(e.contentRect.width)).observe(el);
}

/**
 * Draw a slide into `el` (.stage).
 * photoUrl(person) -> url | null ; onPhotoClick(person) optional
 */
export function drawSlide(el, slide, settings, { photoUrl = (p) => p.out?.url, onPhotoClick, placeholderNames = false } = {}) {
  const S = C.slideSettings(settings, slide);
  el.innerHTML = '';
  el.style.background = S.slideBg;
  el.style.setProperty('--s-card', S.card); el.style.setProperty('--s-card-text', S.cardText);
  el.style.setProperty('--s-title', S.titleBg); el.style.setProperty('--s-title-text', S.titleText);
  el.style.setProperty('--s-ring', S.ring); el.style.setProperty('--s-line', S.line);
  el.dataset.shape = S.avatarShape; el.dataset.ring = S.ringOn ? '1' : '0';
  if (!slide) { const e = div('s-empty'); e.textContent = 'Nhập file PowerPoint, tạo bộ slide mới, hoặc bấm “+ Slide” rồi thêm ảnh từng người.'; el.appendChild(e); return null; }
  const L = C.computeLayout(slide);
  for (const c of L.connectors) {
    const horiz = Math.abs(c.y2 - c.y1) < 1e-6;
    const b = { x: Math.min(c.x1, c.x2), y: Math.min(c.y1, c.y2), w: Math.abs(c.x2 - c.x1), h: Math.abs(c.y2 - c.y1) };
    const l = div('s-line ' + (horiz ? 'h' : 'v'), b); el.appendChild(l);
  }
  if (L.title) { const t = div('s-title', L.title); t.innerHTML = `<div>${L.title.lines.map(esc).join('<br>')}</div>`; el.appendChild(t); }
  for (const lp of L.persons) {
    const p = slide.people[lp.index];
    el.appendChild(div('s-card' + (lp.small ? ' small' : ''), lp.card));
    const tx = div('s-text', lp.text); tx.style.textAlign = lp.align; tx.style.alignItems = lp.align === 'center' ? 'center' : 'flex-start';
    tx.style.setProperty('--fn', lp.fontName); tx.style.setProperty('--ft', lp.fontTitle);
    const name = lp.lines.name, titles = lp.lines.titles.length ? lp.lines.titles : (placeholderNames ? ['Chức danh'] : []);
    tx.classList.toggle('placeholder', !C.normName(p.name));
    tx.innerHTML = `<b>${esc(name)}</b>` + titles.map(l => `<i>${esc(l)}</i>`).join('');
    el.appendChild(tx);
    if (S.ringOn) el.appendChild(div('s-ring', lp.ring));
    const url = photoUrl(p);
    const ph = url ? document.createElement('img') : document.createElement('div');
    place(ph, lp.photo); ph.className = 's-photo' + (url ? '' : ' empty');
    if (url) { ph.src = url; ph.alt = name; }
    ph.dataset.testid = 'stage-photo';
    if (onPhotoClick) ph.onclick = () => onPhotoClick(p);
    el.appendChild(ph);
  }
  return L;
}
