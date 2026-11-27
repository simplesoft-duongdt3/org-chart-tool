// core.js — pure, DOM-free logic for the org-chart slide tool.
// Everything here runs in the browser and in Node (unit tests), so no canvas / window access.

export const GEOM = Object.freeze({
  SW: 10, SH: 7.5,            // slide size, inches (4:3)
  D: 1.2,                     // photo diameter
  RING: 0.04,                 // white ring around the photo
  CARD_W: 3.1, CARD_H: 1.12,  // name card
  COL_L: 3.75, COL_R: 6.25,   // photo centre x, left / right column
  CENTER: 3.75,               // photo centre x for a single-person row
  TOP: 0.35, BOTTOM: 7.15,    // usable vertical band (keeps ring + shadow >= 0.3in from edges)
  TOP_WITH_TITLE: 1.45,       // first row when the title has no leader beside it
  MAX_PITCH: 1.85, SPARSE_PITCH: 2.2, MIN_PITCH: 1.3,  // MIN_PITCH > ring height (1.28) so rows never touch
  TITLE_X: 0.3, TITLE_W: 2.45, TITLE_H: 0.9,
});

export const THEMES = Object.freeze([
  { id: 'bronze', name: 'Nâu đồng (mặc định)', card: '#806646', cardText: '#FFFFFF', titleBg: '#4A3B28', titleText: '#FFFFFF', slideBg: '#FFFFFF', line: '#806646', ring: '#FFFFFF', bg: 'gray-classic' },
  { id: 'navy-gold', name: 'Navy & vàng', card: '#1F3A5F', cardText: '#FFFFFF', titleBg: '#C9A227', titleText: '#1F2A3A', slideBg: '#F8F6F0', line: '#9C7A12', ring: '#C9A227', bg: 'gray-cool' },
  { id: 'emerald', name: 'Lục bảo', card: '#1E5B4A', cardText: '#FFFFFF', titleBg: '#0F3329', titleText: '#FFFFFF', slideBg: '#F4F8F6', line: '#1E5B4A', ring: '#FFFFFF', bg: 'gray-warm' },
  { id: 'noir', name: 'Đen sang trọng', card: '#1C1C1C', cardText: '#F3E7D3', titleBg: '#B08D57', titleText: '#141414', slideBg: '#FFFFFF', line: '#B08D57', ring: '#B08D57', bg: 'gray-classic' },
  { id: 'burgundy', name: 'Vang đỏ quý phái', card: '#6E2232', cardText: '#FFFFFF', titleBg: '#3D0F1A', titleText: '#F3D9A4', slideBg: '#FBF7F4', line: '#6E2232', ring: '#F3D9A4', bg: 'gray-warm' },
  { id: 'corporate', name: 'Xanh doanh nghiệp', card: '#2C5282', cardText: '#FFFFFF', titleBg: '#1A365D', titleText: '#FFFFFF', slideBg: '#FFFFFF', line: '#2C5282', ring: '#FFFFFF', bg: 'gray-cool' },
  { id: 'minimal', name: 'Trắng tối giản', card: '#F1F1F1', cardText: '#222222', titleBg: '#222222', titleText: '#FFFFFF', slideBg: '#FFFFFF', line: '#8A8A8A', ring: '#FFFFFF', bg: 'white-studio' },
  { id: 'pastel', name: 'Pastel tươi vui', card: '#FFD9CC', cardText: '#4A2F27', titleBg: '#3D6CA3', titleText: '#FFFFFF', slideBg: '#FFFDF8', line: '#C9674F', ring: '#FFFFFF', bg: 'sky' },
]);
export const THEME_KEYS = Object.freeze(['card', 'cardText', 'titleBg', 'titleText', 'slideBg', 'line', 'ring', 'bg']);
export const themeById = (id) => THEMES.find(t => t.id === id) || THEMES[0];
/** Settings patch for a theme (colours + portrait background). */
export function themePatch(id) { const t = themeById(id); const p = { theme: t.id }; for (const k of THEME_KEYS) p[k] = t[k]; return p; }

export const LAYOUTS = Object.freeze([
  { id: 'classic', name: 'Hai cột đối xứng', hint: 'Lãnh đạo ở trên, các thành viên chia hai cột, thẻ tên bên cạnh ảnh' },
  { id: 'tree', name: 'Cây tổ chức', hint: 'Lãnh đạo ở trên, đường nối xuống hàng thành viên (tối đa 4 người/hàng)' },
  { id: 'branches', name: 'Cây nhiều nhánh', hint: 'Lãnh đạo → các quản lý → thành viên dưới từng quản lý (chọn “Cấp” cho mỗi người)' },
  { id: 'grid', name: 'Lưới thẻ', hint: 'Thẻ dọc đều nhau, 5 người/hàng — hợp với đội ngũ đông' },
  { id: 'list', name: 'Danh sách', hint: 'Hai cột thẻ ngang gọn, đọc nhanh — hợp với danh bạ' },
]);
export const AVATAR_SHAPES = Object.freeze([['circle', 'Tròn'], ['rounded', 'Bo góc'], ['square', 'Vuông']]);

export const DEFAULTS = Object.freeze({
  ...themePatch('bronze'),
  avatarShape: 'circle',  // circle | rounded | square
  ringOn: true,           // white/theme ring around photos
  faceH: 0.25,      // face height as share of the portrait
  faceCY: 0.40,     // face centre (share of height from top)
  maxCY: 0.50,      // how far the face may drop to fill the bottom
  maxZoom: 1.30,    // extra zoom allowed for tight crops
  passportZoom: 1.6,// extra zoom for passport-style crops (would otherwise be a floating head)
  fade: 0.22,       // bottom fade length (share of source height) when the torso ends inside the frame
  size: 900,        // portrait output px
});

export const MAX_PEOPLE_PER_SLIDE = 10;

/**
 * Effective settings for one slide: deck settings + the slide's own style overrides
 * (slide.style = { theme?, avatarShape?, ringOn? }). Portrait background stays deck-wide.
 */
export function slideSettings(deck, slide) {
  const S = { ...DEFAULTS, ...(deck || {}) }, st = slide?.style || {};
  if (st.theme && THEMES.some(t => t.id === st.theme)) { const p = themePatch(st.theme); delete p.bg; Object.assign(S, p); }
  if (['circle', 'rounded', 'square'].includes(st.avatarShape)) S.avatarShape = st.avatarShape;
  if (typeof st.ringOn === 'boolean') S.ringOn = st.ringOn;
  return S;
}

// ---------- text ----------
export function cleanText(t) {
  return String(t ?? '').replace(/ /g, ' ').split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

export function normName(n) {
  n = String(n ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const m = n.match(/^(mrs|mr|ms)(?:\s*[.:]\s*|\s+)(.+)$/i);
  if (!m) return n;
  const h = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return `${h}. ${m[2].trim()}`;
}

export function slug(s) {
  let t = String(s ?? '').replace(/Đ/g, 'D').replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '');
  t = t.trim().replace(/^(mrs|mr|ms)(?:\s*[.:]\s*|\s+)/i, '');
  return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'person';
}

export function hex(c) { return String(c || '').replace('#', '').toUpperCase(); }

// ---------- layout ----------
/** Rows: optional leader alone on top, then pairs; an odd last person gets a centred row. */
export function buildTiers(items, hasLeader) {
  const rest = items.slice(), tiers = [];
  if (hasLeader && rest.length) tiers.push([rest.shift()]);
  for (let i = 0; i < rest.length; i += 2) tiers.push(rest.slice(i, i + 2));
  return tiers;
}

const box = (x, y, w, h) => ({ x, y, w, h });
/** Photo + ring boxes for a photo centred at (cx, cy) with diameter d. */
function photoBoxes(cx, cy, d) {
  const r = d >= 0.8 ? GEOM.RING : 0.025;
  return { photo: box(cx - d / 2, cy - d / 2, d, d), ring: box(cx - d / 2 - r, cy - d / 2 - r, d + 2 * r, d + 2 * r) };
}
function titleBox(slide, cy) {
  return slide.title ? { x: GEOM.TITLE_X, y: cy - GEOM.TITLE_H / 2, w: GEOM.TITLE_W, h: GEOM.TITLE_H, lines: splitTitle(slide.title) } : null;
}

/** Geometry of one slide (inches) for its layout. Shared by the HTML preview and the PPTX export. */
export function computeLayout(slide) {
  const fn = { tree: layoutTree, grid: layoutGrid, list: layoutList, branches: layoutBranches }[slide.layout] || layoutClassic;
  const out = fn(slide);
  out.layout = LAYOUTS.some(l => l.id === slide.layout) ? slide.layout : 'classic';
  out.connectors ||= [];
  for (const p of out.persons) {   // final text + font per card (same values drive preview and PPTX)
    const person = slide.people[p.index] || {};
    let name = displayName(person), titles = cleanText(person.title).split('\n').filter(Boolean);
    if (p.small && titles.length > 1) titles = [titles.join(' · ')];   // compact member rows: one title line
    let f = fitText(name, titles, p.text, p.fontName, p.fontTitle);
    if (p.small && !f.fits) {   // still too long: one line each, cut with an ellipsis
      const wPt = p.text.w * 72, clip = (s, pt, em) => { const n = Math.max(4, Math.floor(wPt / (pt * em))); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
      name = clip(name, 7, W_NAME); titles = titles.map(t => clip(t, 6, W_TITLE));
      f = fitText(name, titles, p.text, 7, 6);
    }
    p.lines = { name, titles };
    p.fontName = f.fontName; p.fontTitle = f.fontTitle; p.textFits = f.fits;
  }
  return out;
}

/** Text shown for a person (placeholder when the name is still empty). */
export const displayName = (p) => normName(p?.name) || 'Họ và tên';

// Average glyph widths (em) for Cambria Bold / Calibri Italic incl. Vietnamese diacritics — slightly conservative.
const W_NAME = 0.53, W_TITLE = 0.46, LH_NAME = 1.15, LH_TITLE = 1.2;
/** Lines a string wraps to in a box `widthPt` wide at `pt` points (greedy word wrap). */
export function wrapLines(text, widthPt, pt, em) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const cpl = Math.max(1, Math.floor(widthPt / (pt * em)));
  let lines = 1, len = 0;
  for (const w of words) {
    const n = w.length;
    if (len === 0) { lines += Math.floor(Math.max(0, n - 1) / cpl); len = n % cpl || cpl; }
    else if (len + 1 + n <= cpl) len += 1 + n;
    else { lines += 1 + Math.floor(Math.max(0, n - 1) / cpl); len = n % cpl || cpl; }
  }
  return lines;
}
/** Largest fonts (<= start, step 0.5pt, min 7/6pt) whose wrapped text fits the box. */
export function fitText(name, titleLines, box, fontName, fontTitle) {
  const wPt = box.w * 72, hPt = box.h * 72;
  const height = (fn, ft) => wrapLines(name, wPt, fn, W_NAME) * fn * LH_NAME + (titleLines.length ? 2 : 0) +
    titleLines.reduce((h, l) => h + wrapLines(l, wPt, ft, W_TITLE) * ft * LH_TITLE, 0);
  let fn = fontName, ft = fontTitle;
  while (height(fn, ft) > hPt && (fn > 7 || ft > 6)) { fn = Math.max(7, fn - 0.5); ft = Math.max(6, ft - 0.5 * (fontTitle / fontName)); }
  return { fontName: fn, fontTitle: Math.round(ft * 2) / 2, fits: height(fn, ft) <= hPt + 0.5 };
}

function layoutClassic(slide) {
  const G = GEOM, people = slide.people || [];
  const tiers = buildTiers(people.map((_, i) => i), !!slide.hasLeader);
  const leaderRow = !!slide.hasLeader && tiers.length > 0 && tiers[0].length === 1;
  const warnings = [];
  let top = G.TOP;
  if (slide.title && !leaderRow) top = G.TOP_WITH_TITLE;
  const n = tiers.length;
  let pitch = 0;
  if (n > 1) {
    pitch = Math.min(n > 3 ? G.MAX_PITCH : G.SPARSE_PITCH, (G.BOTTOM - top - G.D) / (n - 1));
    if (pitch < G.MIN_PITCH) warnings.push(tooMany(people.length));
  }
  const block = G.D + pitch * Math.max(0, n - 1);
  const y0 = top + ((G.BOTTOM - top) - block) / 2 + G.D / 2;
  const out = { title: titleBox(slide, leaderRow ? y0 : 0.75), persons: [], warnings, pitch, rows: n };
  tiers.forEach((tier, ti) => {
    const cy = y0 + ti * pitch;
    const slots = tier.length === 1 ? [[G.CENTER, 'R']] : [[G.COL_L, 'L'], [G.COL_R, 'R']];
    tier.forEach((idx, k) => {
      const [cx, side] = slots[k];
      const x0 = side === 'L' ? cx - G.CARD_W : cx;
      const yc = cy - G.CARD_H / 2;
      const tx0 = side === 'L' ? x0 + 0.18 : cx + G.D / 2 + 0.12;
      const tx1 = side === 'L' ? cx - G.D / 2 - 0.12 : x0 + G.CARD_W - 0.18;
      out.persons.push({
        index: idx, side, cx, cy, row: ti, align: 'left', fontName: 12, fontTitle: 9,
        card: box(x0, yc, G.CARD_W, G.CARD_H), text: box(tx0, yc + 0.05, tx1 - tx0, G.CARD_H - 0.10), ...photoBoxes(cx, cy, G.D),
      });
    });
  });
  return out;
}

const tooMany = (n) => `Slide có ${n} người — quá chật cho kiểu sơ đồ này, các hàng sẽ chồng lên nhau. Hãy tách bớt sang slide khác hoặc đổi kiểu sơ đồ.`;

/** Vertical card: photo on top overlapping the card's upper half, centred text below. */
function vcard(idx, cx, photoTop, d, cw, ch, fonts, row) {
  const cy = photoTop + d / 2, card = box(cx - cw / 2, cy, cw, ch);
  const ty = cy + d / 2 + 0.05;
  return { index: idx, cx, cy, row, align: 'center', fontName: fonts[0], fontTitle: fonts[1], card, text: box(card.x + 0.08, ty, cw - 0.16, card.y + ch - ty - 0.05), ...photoBoxes(cx, cy, d) };
}
/** Stack rows of vertical cards; returns persons + rows' photo tops. */
function vrows(slide, { d, cw, ch, gapX, perRow, fonts, maxGap, minGap }) {
  const G = GEOM, people = slide.people || [], idx = people.map((_, i) => i);
  const rows = [];
  const lead = !!slide.hasLeader && idx.length > 0;
  if (lead) rows.push([idx.shift()]);
  for (let i = 0; i < idx.length; i += perRow) rows.push(idx.slice(i, i + perRow));
  const U = d / 2 + ch, n = rows.length, warnings = [];
  const top = slide.title && !lead ? G.TOP_WITH_TITLE : G.TOP;
  const avail = G.BOTTOM - top;
  let gap = n > 1 ? Math.min(maxGap, (avail - n * U) / (n - 1)) : 0;
  if (n > 1 && gap < minGap) warnings.push(tooMany(people.length));
  const block = n * U + (n - 1) * gap, y0 = top + (avail - block) / 2;
  const persons = [], tops = [];
  rows.forEach((r, ri) => {
    const pt = y0 + ri * (U + gap); tops.push(pt);
    const total = r.length * cw + (r.length - 1) * gapX;
    r.forEach((i, k) => persons.push(vcard(i, G.SW / 2 - total / 2 + cw / 2 + k * (cw + gapX), pt, d, cw, ch, fonts, ri)));
  });
  return { rows, persons, tops, warnings, lead, U, gap };
}

function layoutTree(slide) {
  const d = 1.0, cw = 2.15, ch = 1.2;
  const r = vrows(slide, { d, cw, ch, gapX: 0.17, perRow: 4, fonts: [11, 8.5], maxGap: 0.6, minGap: 0.25 });
  const out = { title: titleBox(slide, r.lead ? r.tops[0] + d / 2 : 0.75), persons: r.persons, warnings: r.warnings, rows: r.rows.length, connectors: [] };
  if (r.lead && r.rows.length > 1) {
    const L = r.persons[0], y0 = L.card.y + L.card.h;
    const buses = [];
    for (let ri = 1; ri < r.rows.length; ri++) {
      const kids = r.persons.filter(p => p.row === ri), prevBottom = Math.max(...r.persons.filter(p => p.row === ri - 1).map(p => p.card.y + p.card.h));
      const bus = (prevBottom + kids[0].ring.y) / 2;
      buses.push({ bus, x1: Math.min(...kids.map(k => k.cx)), x2: Math.max(...kids.map(k => k.cx)) });
      for (const k of kids) out.connectors.push({ x1: k.cx, y1: bus, x2: k.cx, y2: k.ring.y });
    }
    out.connectors.push({ x1: L.cx, y1: y0, x2: L.cx, y2: buses[0].bus });
    if (buses.length === 1) out.connectors.push({ x1: buses[0].x1, y1: buses[0].bus, x2: buses[0].x2, y2: buses[0].bus });
    else {   // later rows hang off a spine running down the left margin
      const spine = Math.min(...r.persons.filter(p => p.row >= 1).map(p => p.card.x)) - 0.1;
      for (const b of buses) out.connectors.push({ x1: spine, y1: b.bus, x2: b.x2, y2: b.bus });
      out.connectors.push({ x1: spine, y1: buses[0].bus, x2: spine, y2: buses[buses.length - 1].bus });
    }
  }
  return out;
}

function layoutGrid(slide) {
  const r = vrows(slide, { d: 0.95, cw: 1.75, ch: 1.15, gapX: 0.12, perRow: 5, fonts: [10, 8], maxGap: 0.45, minGap: 0.1 });
  return { title: titleBox(slide, r.lead ? r.tops[0] + 0.475 : 0.75), persons: r.persons, warnings: r.warnings, rows: r.rows.length };
}

function layoutList(slide) {
  const G = GEOM, people = slide.people || [], idx = people.map((_, i) => i), warnings = [];
  const cw = 4.45, ch = 0.86, d = 0.7, xs = [G.SW / 2 - 0.1 - cw, G.SW / 2 + 0.1];
  const rows = [], lead = !!slide.hasLeader && idx.length > 0;
  if (lead) rows.push([idx.shift()]);
  for (let i = 0; i < idx.length; i += 2) rows.push(idx.slice(i, i + 2));
  const top = slide.title ? G.TOP_WITH_TITLE : G.TOP, avail = G.BOTTOM - top, n = rows.length;   // full-width rows: title always above
  let pitch = n > 1 ? Math.min(1.15, (avail - ch) / (n - 1)) : 0;
  if (n > 1 && pitch < ch + 0.08) warnings.push(tooMany(people.length));
  const block = ch + pitch * Math.max(0, n - 1), y0 = top + (avail - block) / 2;
  const persons = [];
  rows.forEach((r, ri) => {
    const y = y0 + ri * pitch;
    r.forEach((i, k) => {
      const x = r.length === 1 ? G.SW / 2 - cw / 2 : xs[k], cx = x + 0.12 + d / 2, cy = y + ch / 2;
      const tx = cx + d / 2 + 0.14;
      persons.push({ index: i, cx, cy, row: ri, align: 'left', fontName: 11, fontTitle: 8.5, card: box(x, y, cw, ch), text: box(tx, y + 0.05, x + cw - 0.14 - tx, ch - 0.10), ...photoBoxes(cx, cy, d) });
    });
  });
  return { title: titleBox(slide, 0.75), persons, warnings, rows: n };
}

/** Group people for the branches layout: leader (level 0), managers (level 1) and their members (level 2). */
export function branchGroups(people, hasLeader) {
  let leader = null; const branches = [];
  people.forEach((p, i) => {
    const lv = p.level ?? (i === 0 && hasLeader ? 0 : 1);
    if (lv === 0 && leader == null && hasLeader !== false) leader = i;
    else if (lv === 2 && branches.length) branches[branches.length - 1].members.push(i);
    else branches.push({ manager: i, members: [] });
  });
  return { leader, branches };
}

function layoutBranches(slide) {
  const G = GEOM, people = slide.people || [], warnings = [];
  const { leader, branches } = branchGroups(people, slide.hasLeader);
  const d = 1.0, cw = 2.1, ch = 1.2, gapX = 0.2, mh = 0.5, mgap = 0.08, md = 0.4, indent = 0.3;
  if (branches.length > 4) warnings.push(`Kiểu “Cây nhiều nhánh” tối đa 4 quản lý mỗi slide (đang có ${branches.length}).`);
  const top = slide.title && leader == null ? G.TOP_WITH_TITLE : G.TOP;
  const U = d / 2 + ch;
  const maxMembers = Math.max(0, ...branches.map(b => b.members.length));
  const membersH = maxMembers ? 0.18 + maxMembers * mh + (maxMembers - 1) * mgap : 0;
  const need = (leader != null ? U + 0.35 : 0) + U + membersH;
  if (need > G.BOTTOM - top + 1e-9) warnings.push(`Quá nhiều thành viên dưới một quản lý (tối đa ${leader != null ? 5 : 7}). Hãy tách sang slide khác.`);
  const y0 = top + Math.max(0, (G.BOTTOM - top - need) / 2);
  const persons = [], connectors = [];
  let mTop = y0;
  if (leader != null) { persons.push(vcard(leader, G.SW / 2, y0, d, cw, ch, [11, 8.5], 0)); mTop = y0 + U + 0.35; }
  const nb = Math.min(4, branches.length), total = nb * cw + (nb - 1) * gapX;
  branches.slice(0, 4).forEach((b, k) => {
    const cx = G.SW / 2 - total / 2 + cw / 2 + k * (cw + gapX), m = vcard(b.manager, cx, mTop, d, cw, ch, [11, 8.5], 1);
    persons.push(m);
    let y = m.card.y + ch + 0.18;
    const lx = m.card.x + 0.14;
    b.members.forEach((mi, j) => {
      const x = m.card.x + indent, w = cw - indent, pcx = x + 0.07 + md / 2, pcy = y + mh / 2, tx = pcx + md / 2 + 0.08;
      persons.push({ index: mi, cx: pcx, cy: pcy, row: 2 + j, small: true, align: 'left', fontName: 8.5, fontTitle: 7, card: box(x, y, w, mh), text: box(tx, y + 0.03, x + w - 0.06 - tx, mh - 0.06), ...photoBoxes(pcx, pcy, md) });
      connectors.push({ x1: lx, y1: pcy, x2: x, y2: pcy });
      y += mh + mgap;
    });
    if (b.members.length) connectors.push({ x1: lx, y1: m.card.y + ch, x2: lx, y2: persons[persons.length - 1].cy });
  });
  const mgrs = persons.filter(p => p.row === 1);
  if (leader != null && mgrs.length) {
    const L = persons[0], ya = L.card.y + L.card.h, yb = mgrs[0].ring.y, bus = (ya + yb) / 2;
    connectors.push({ x1: L.cx, y1: ya, x2: L.cx, y2: bus });
    if (mgrs.length > 1) connectors.push({ x1: mgrs[0].cx, y1: bus, x2: mgrs[mgrs.length - 1].cx, y2: bus });
    for (const m of mgrs) connectors.push({ x1: m.cx, y1: bus, x2: m.cx, y2: m.ring.y });
  }
  const hidden = branches.slice(4).reduce((n, b) => n + 1 + b.members.length, 0);
  return { title: titleBox(slide, leader != null ? y0 + d / 2 : 0.75), persons, connectors, warnings, rows: 3, hidden };
}

const intersects = (a, b, eps = 1e-6) =>
  a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;
const union = (...bs) => {
  const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
  return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
};

/** Geometry problems in a computed layout: off-slide / too close to the edge / overlaps. */
export function layoutIssues(L, margin = 0.3) {
  const G = GEOM, issues = [], eps = 1e-6;
  const inBounds = (b, what) => {
    if (b.x < margin - eps || b.y < margin - eps || b.x + b.w > G.SW - margin + eps || b.y + b.h > G.SH - margin + eps)
      issues.push(`${what} sát/ra ngoài mép slide`);
  };
  if (L.title) inBounds(L.title, 'Tiêu đề');
  const blocks = L.persons.map(p => {
    inBounds(p.card, `Thẻ #${p.index + 1}`); inBounds(p.ring, `Ảnh #${p.index + 1}`);
    if (intersects(p.text, p.ring)) issues.push(`Chữ #${p.index + 1} đè lên ảnh`);
    if (p.textFits === false) issues.push(`Chữ của #${p.index + 1} quá dài, không vừa thẻ — hãy rút gọn chức danh`);
    const t = p.text, c = p.card;
    if (t.x < c.x - eps || t.y < c.y - eps || t.x + t.w > c.x + c.w + eps || t.y + t.h > c.y + c.h + eps) issues.push(`Chữ #${p.index + 1} tràn khỏi thẻ`);
    return { i: p.index, b: union(p.card, p.ring) };
  });
  for (let a = 0; a < blocks.length; a++) {
    for (let b = a + 1; b < blocks.length; b++) if (intersects(blocks[a].b, blocks[b].b)) issues.push(`#${blocks[a].i + 1} chồng lên #${blocks[b].i + 1}`);
    if (L.title && intersects(blocks[a].b, { x: L.title.x - 0.1, y: L.title.y - 0.1, w: L.title.w + 0.2, h: L.title.h + 0.2 })) issues.push(`#${blocks[a].i + 1} quá sát / chồng lên tiêu đề`);
  }
  return issues;
}

/** Two balanced lines, keeping "SƠ ĐỒ TỔ CHỨC" / "CẬP NHẬT ĐỘI NGŨ" heads together. */
export function splitTitle(text) {
  const w = cleanText(text).replace(/\n/g, ' ').split(' ').filter(Boolean);
  if (w.length < 3) return [w.join(' ')];
  let k = 1, best = Infinity;
  for (let i = 1; i < w.length; i++) {
    const d = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length);
    if (d < best) { best = d; k = i; }
  }
  const PAIRS = new Set(['SƠ ĐỒ', 'TỔ CHỨC', 'LÃNH ĐẠO', 'ĐỘI NGŨ', 'CẬP NHẬT', 'DỰ ÁN', 'TẬP ĐOÀN', 'CÔNG TY', 'MIỀN BẮC', 'MIỀN NAM', 'MIỀN TRUNG', 'QUẢN LÝ', 'QUẢN TRỊ', 'HỘI ĐỒNG', 'GIÁM ĐỐC', 'VẬN HÀNH', 'KHU VỰC', 'PHÒNG BAN', 'NHÂN SỰ', 'KINH DOANH', 'PHÍA BẮC', 'PHÍA NAM', 'CHI NHÁNH', 'BAN ĐIỀU HÀNH', 'ĐIỀU HÀNH', 'CHIẾN LƯỢC', 'TÀI CHÍNH', 'KỸ THUẬT']);
  const inside = (i) => PAIRS.has(`${w[i - 1]} ${w[i]}`.toUpperCase());   // break before w[i] would split a word
  let best2 = Infinity;
  for (let i = 1; i < w.length; i++) {
    if (inside(i)) continue;
    const d = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length);
    if (d < best2) { best2 = d; k = i; }
  }
  for (const brk of ['CHỨC', 'NGŨ']) { const i = w.indexOf(brk); if (i >= 0 && i < w.length - 1) k = i + 1; }
  return [w.slice(0, k).join(' '), w.slice(k).join(' ')];
}

// ---------- portrait framing ----------
/**
 * Where to place a source image (W x H px, face centre/height in px) on an N x N portrait.
 * Mirrors the Python pipeline: same face size for everyone; tight crops drop the face a little,
 * then zoom a little, and only then fade the torso.
 */
export function computeFrame(src, S = DEFAULTS, adj = {}) {
  const N = S.size ?? DEFAULTS.size, { W, H, face } = src;
  const a = { zoom: 1, dx: 0, dy: 0, fade: null, ...adj };
  let scale = (S.faceH * N) / face.h;
  let cyT = S.faceCY;
  const bottom = (sc, c) => c * N + (H - face.cy) * sc;
  if (bottom(scale, cyT) < N) {   // drop the face just enough (in 0.5% steps), but no lower than maxCY
    const need = (N - (H - face.cy) * scale) / N;
    cyT = Math.min(S.maxCY, S.faceCY + Math.ceil((need - S.faceCY) / 0.005 - 1e-9) * 0.005);
  }
  if (bottom(scale, cyT) < N) {
    let zoom = S.maxZoom;
    if (N - bottom(scale * S.maxZoom, cyT) > 0.25 * N) zoom = Math.max(zoom, S.passportZoom ?? 1.6);
    scale = Math.min(scale * zoom, (N - cyT * N) / (H - face.cy));
  }
  scale *= a.zoom;
  const ox = 0.5 * N - face.cx * scale + a.dx * N;
  const oy = cyT * N - face.cy * scale + a.dy * N;
  return { N, scale, ox, oy, cyT, fadeFrac: a.fade ?? S.fade, faceFrac: (face.h * scale) / N };
}

/** Which source borders cut through the person (alpha > 40 on the outermost rows/cols). */
export function borderCuts(alpha, mw, mh, edgeX = 1, edgeY = 1) {
  const cuts = { L: false, R: false, T: false, B: false };
  for (let y = 0; y < mh; y++) for (let x = 0; x < edgeX; x++) {
    if (alpha[y * mw + x] > 40) cuts.L = true;
    if (alpha[y * mw + mw - 1 - x] > 40) cuts.R = true;
  }
  for (let y = 0; y < edgeY; y++) for (let x = 0; x < mw; x++) {
    if (alpha[y * mw + x] > 40) cuts.T = true;
    if (alpha[(mh - 1 - y) * mw + x] > 40) cuts.B = true;
  }
  return cuts;
}

/** Borders that are both cuts and visible inside the portrait for this frame -> 'LRTB' subset. */
export function frameHits(cuts, fr, srcW, srcH) {
  const N = fr.N;
  return (cuts.L && fr.ox > 1 ? 'L' : '') + (cuts.R && fr.ox + srcW * fr.scale < N - 1 ? 'R' : '') +
    (cuts.T && fr.oy > 1 ? 'T' : '') + (cuts.B && fr.oy + srcH * fr.scale < N - 1 ? 'B' : '');
}

/** Feather lengths in mask pixels for a frame. */
export function fadeLengths(fr, mw, mh, srcW, srcH) {
  const k = mw / srcW, kh = mh / srcH, base = Math.max(3, 0.06 * fr.N / fr.scale);
  const fbSrc = Math.min(Math.round(srcH * fr.fadeFrac), Math.max(4, Math.round(0.30 * fr.N / fr.scale)));
  return {
    side: Math.min(mw, Math.max(2, Math.round(base * k))),
    sideH: Math.min(mh, Math.max(2, Math.round(base * kh))),
    fb: Math.min(mh, Math.max(2, Math.round(fbSrc * kh))),
  };
}

export function easeRamp(n) {
  if (n <= 1) return [1];
  return Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / (n - 1)));
}

/**
 * Soften every source border that ends inside the portrait while cutting through the person.
 * alpha: Uint8ClampedArray (mw x mh) — may be lower-res than the source (srcW x srcH).
 * Returns { alpha: new array, hits: 'LRTB' subset }.
 */
export function featherAlpha(alpha, mw, mh, fr, srcW, srcH, cuts = null) {
  const a = new Uint8ClampedArray(alpha);
  cuts ||= borderCuts(alpha, mw, mh, Math.max(1, Math.round(2 * mw / srcW)), Math.max(1, Math.round(2 * mh / srcH)));
  const hits = frameHits(cuts, fr, srcW, srcH);
  const { side, sideH, fb } = fadeLengths(fr, mw, mh, srcW, srcH);
  const e = easeRamp(side), eh = easeRamp(sideH), ef = easeRamp(fb);
  if (hits.includes('L')) for (let y = 0; y < mh; y++) for (let x = 0; x < side; x++) a[y * mw + x] *= e[x];
  if (hits.includes('R')) for (let y = 0; y < mh; y++) for (let x = mw - side; x < mw; x++) a[y * mw + x] *= e[mw - 1 - x];
  if (hits.includes('T')) for (let y = 0; y < sideH; y++) for (let x = 0; x < mw; x++) a[y * mw + x] *= eh[y];
  if (hits.includes('B')) for (let y = mh - fb; y < mh; y++) for (let x = 0; x < mw; x++) a[y * mw + x] *= ef[mh - 1 - y];
  return { alpha: a, hits };
}

/** Separable box blur of an alpha mask (edge softness). r in mask px; r=0 returns a copy. */
export function boxBlurAlpha(alpha, w, h, r) {
  r = Math.max(0, Math.round(r));
  const out = new Uint8ClampedArray(alpha);
  if (!r) return out;
  const tmp = new Float32Array(w * h), win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += alpha[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / win;
      s += alpha[y * w + Math.min(w - 1, x + r + 1)] - alpha[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round(s / win);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Brightness / contrast / saturation in place on RGBA (values -1..1, 0 = unchanged). */
export function toneAdjust(rgba, { brightness = 0, contrast = 0, saturation = 0 } = {}) {
  if (!brightness && !contrast && !saturation) return rgba;
  const b = brightness * 255 * 0.5, c = Math.tan((contrast + 1) * Math.PI / 4), s = 1 + saturation;
  for (let i = 0; i < rgba.length; i += 4) {
    let r = rgba[i], g = rgba[i + 1], bl = rgba[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s;
    rgba[i] = (r - 128) * c + 128 + b; rgba[i + 1] = (g - 128) * c + 128 + b; rgba[i + 2] = (bl - 128) * c + 128 + b;
  }
  return rgba;
}

// ---------- background presets ----------
export const BG_CATEGORIES = Object.freeze([
  ['neutral', 'Trang nhã'], ['luxury', 'Sang trọng'], ['noble', 'Quý phái'], ['cheerful', 'Tươi vui'], ['corporate', 'Doanh nghiệp'], ['special', 'Đặc biệt'],
]);
const bg = (id, name, cat, type, colors, angle) => Object.freeze({ id, name, cat, type, colors: Object.freeze(colors), ...(angle != null ? { angle } : {}) });
export const BG_PRESETS = Object.freeze([
  bg('gray-classic', 'Xám cổ điển', 'neutral', 'solid', ['#C8C8C8']),
  bg('gray-warm', 'Xám ấm', 'neutral', 'radial', ['#DDD8D0', '#B5ADA2']),
  bg('gray-cool', 'Xám xanh', 'neutral', 'radial', ['#D8DEE4', '#A9B3BD']),
  bg('white-studio', 'Trắng studio', 'neutral', 'radial', ['#FFFFFF', '#DCDCDC']),
  bg('charcoal', 'Than chì', 'neutral', 'radial', ['#70737A', '#36383C']),
  bg('navy-night', 'Navy đêm', 'luxury', 'radial', ['#33507A', '#0D1A30']),
  bg('emerald', 'Lục bảo', 'luxury', 'radial', ['#2F735D', '#0D2B22']),
  bg('burgundy', 'Vang đỏ', 'luxury', 'radial', ['#843342', '#350D16']),
  bg('onyx', 'Đen onyx', 'luxury', 'radial', ['#444444', '#0C0C0C']),
  bg('mocha', 'Nâu mocha', 'luxury', 'radial', ['#A08664', '#45372A']),
  bg('champagne', 'Champagne', 'noble', 'linear', ['#F5E7C8', '#C6A465'], 160),
  bg('royal-purple', 'Tím hoàng gia', 'noble', 'radial', ['#715299', '#28183F']),
  bg('ivory-gold', 'Ngà & vàng', 'noble', 'radial', ['#FCF7EC', '#D4BA80']),
  bg('pearl', 'Ngọc trai', 'noble', 'linear', ['#F6F3EE', '#D3CCC2', '#EEE9E2'], 135),
  bg('bronze', 'Đồng cổ', 'noble', 'radial', ['#B8955E', '#5A4222']),
  bg('sky', 'Trời xanh', 'cheerful', 'linear', ['#C6E7FF', '#7CC0F2'], 180),
  bg('mint', 'Bạc hà', 'cheerful', 'linear', ['#D3F7EA', '#8BD9BD'], 180),
  bg('peach', 'Đào hồng', 'cheerful', 'linear', ['#FFE3D1', '#FFAF86'], 180),
  bg('sunshine', 'Nắng mai', 'cheerful', 'linear', ['#FFF5B8', '#FFCF5C'], 180),
  bg('coral', 'San hô', 'cheerful', 'linear', ['#FFC9BC', '#FF8775'], 180),
  bg('lavender', 'Oải hương', 'cheerful', 'linear', ['#ECE3FF', '#B6A1EE'], 180),
  bg('corp-blue', 'Xanh doanh nghiệp', 'corporate', 'linear', ['#5E90BB', '#2A4F7F'], 180),
  bg('teal', 'Xanh mòng két', 'corporate', 'radial', ['#3D9191', '#1A4C52']),
  bg('slate', 'Xám đá', 'corporate', 'linear', ['#8E9AA7', '#535E6B'], 180),
  bg('brand-sand', 'Cát thương hiệu', 'corporate', 'radial', ['#E8DFCF', '#BBA98C']),
  bg('blur', 'Nền gốc làm mờ', 'special', 'blur', []),
  bg('transparent', 'Trong suốt', 'special', 'none', []),
]);
export const DEFAULT_BG_ID = 'gray-classic';
export const presetById = (id) => BG_PRESETS.find(p => p.id === id) || null;

/** Normalise a background spec (preset id, custom object, or legacy hex string). */
export function resolveBg(spec) {
  if (!spec) return presetById(DEFAULT_BG_ID);
  if (typeof spec === 'string') return /^#[0-9a-f]{6}$/i.test(spec) ? { id: 'custom', name: 'Tuỳ chọn', cat: 'special', type: 'solid', colors: [spec] } : (presetById(spec) || presetById(DEFAULT_BG_ID));
  if (spec.id && spec.id !== 'custom') return presetById(spec.id) || presetById(DEFAULT_BG_ID);
  const colors = (spec.colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c));
  const type = ['solid', 'linear', 'radial'].includes(spec.type) ? spec.type : 'solid';
  return { id: 'custom', name: 'Tuỳ chọn', cat: 'special', type, colors: colors.length ? colors : ['#C8C8C8'], angle: spec.angle ?? 180 };
}

/** Gradient geometry for an N x N canvas. */
export function gradientGeometry(spec, N) {
  if (spec.type === 'radial') return { kind: 'radial', x0: N * 0.5, y0: N * 0.38, r0: 0, x1: N * 0.5, y1: N * 0.38, r1: N * 0.78 };
  if (spec.type === 'linear') {
    const a = ((spec.angle ?? 180) - 90) * Math.PI / 180, dx = Math.cos(a) * N / 2, dy = Math.sin(a) * N / 2;
    return { kind: 'linear', x0: N / 2 - dx, y0: N / 2 - dy, x1: N / 2 + dx, y1: N / 2 + dy };
  }
  return { kind: spec.type };
}
export const colorStops = (colors) => colors.map((c, i) => [colors.length === 1 ? 0 : i / (colors.length - 1), c]);

// ---------- untrusted input (project files) ----------
const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const clampNum = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
/** Keep only known settings with valid types and ranges. */
export function sanitizeSettings(s = {}) {
  const D = DEFAULTS, o = { ...D };
  for (const k of ['card', 'cardText', 'titleBg', 'titleText', 'slideBg', 'line', 'ring']) if (isHex(s[k])) o[k] = s[k];
  if (THEMES.some(t => t.id === s.theme) || s.theme === 'custom') o.theme = s.theme;
  if (['circle', 'rounded', 'square'].includes(s.avatarShape)) o.avatarShape = s.avatarShape;
  if (typeof s.ringOn === 'boolean') o.ringOn = s.ringOn;
  o.faceH = clampNum(s.faceH, 0.1, 0.5, D.faceH); o.faceCY = clampNum(s.faceCY, 0.2, 0.6, D.faceCY);
  o.maxCY = clampNum(s.maxCY, o.faceCY, 0.7, Math.max(o.faceCY, D.maxCY));
  o.maxZoom = clampNum(s.maxZoom, 1, 2, D.maxZoom); o.passportZoom = clampNum(s.passportZoom, 1, 2.5, D.passportZoom);
  o.fade = clampNum(s.fade, 0, 0.6, D.fade); o.size = Math.round(clampNum(s.size, 128, 4096, D.size));
  if (typeof s.bg === 'string' && (presetById(s.bg) || isHex(s.bg))) o.bg = s.bg;
  else if (s.bg && typeof s.bg === 'object') { const r = resolveBg(s.bg); o.bg = r.id === 'custom' ? { id: 'custom', type: r.type, colors: r.colors.slice(0, 4), angle: clampNum(r.angle, 0, 360, 180) } : r.id; }
  return o;
}
const IMG_DATA = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
/** One slide from a project file: whitelisted fields only; image sources must be inline data: images. */
export function sanitizeSlide(s = {}) {
  const style = {};
  if (THEMES.some(t => t.id === s.style?.theme)) style.theme = s.style.theme;
  if (['circle', 'rounded', 'square'].includes(s.style?.avatarShape)) style.avatarShape = s.style.avatarShape;
  if (typeof s.style?.ringOn === 'boolean') style.ringOn = s.style.ringOn;
  return {
    title: str(s.title, 200), layout: LAYOUTS.some(l => l.id === s.layout) ? s.layout : 'classic', hasLeader: !!s.hasLeader, style,
    people: (Array.isArray(s.people) ? s.people : []).slice(0, 60).map(p => ({
      name: str(p?.name, 200), title: str(p?.title, 600), level: [0, 1, 2].includes(p?.level) ? p.level : undefined,
      adj: { zoom: clampNum(p?.adj?.zoom, 0.3, 4, 1), dx: clampNum(p?.adj?.dx, -1, 1, 0), dy: clampNum(p?.adj?.dy, -1, 1, 0), fade: p?.adj?.fade == null ? null : clampNum(p.adj.fade, 0, 0.6, null) },
      src: typeof p?.src === 'string' && IMG_DATA.test(p.src) ? p.src : null,
    })),
  };
}

/** Re-pack a zip without directory entries (PptxGenJS adds them; some cloud viewers choke on them). */
export async function stripZipFolders(buf, JSZip, type = 'uint8array') {
  const src = await JSZip.loadAsync(buf), out = new JSZip();
  for (const [name, f] of Object.entries(src.files)) if (!f.dir) out.file(name, await f.async('uint8array'), { createFolders: false, date: f.date });
  return out.generateAsync({ type, compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

export function avatarFileName(index, name, ext) { return `${String(index + 1).padStart(2, '0')}_${slug(name)}.${ext}`; }

// ---------- masks ----------
export function smoothstep(lo, hi, v) { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); }

/** Bilinear resample of a float mask. */
export function resampleMask(src, sw, sh, dw, dh) {
  if (sw === dw && sh === dh) return Float32Array.from(src);
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sh / dh - 0.5)), y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sw / dw - 0.5)), x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), wx = fx - x0;
      const top = src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx;
      const bot = src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx;
      out[y * dw + x] = top * (1 - wy) + bot * wy;
    }
  }
  return out;
}

/** Background confidence -> foreground alpha (0..255) with a crisper edge. */
export function alphaFromBackground(bg, lo = 0.3, hi = 0.7) {
  const a = new Uint8ClampedArray(bg.length);
  for (let i = 0; i < bg.length; i++) a[i] = Math.round(255 * smoothstep(lo, hi, 1 - bg[i]));
  return a;
}

/** Face box from the "face-skin" confidence mask (fallback when the detector finds nothing). */
export function faceFromMask(conf, w, h, thr = 0.5) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (conf[y * w + x] > thr) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0 || (y1 - y0) < 3) return null;
  return { cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, h: y1 - y0 + 1 };
}

/** Last-resort face guess from the person alpha (top of the silhouette). */
export function faceFromAlpha(alpha, w, h, thr = 128) {
  let top = -1, bot = -1, sx = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > thr) {
    if (top < 0) top = y; bot = y; sx += x; n++;
  }
  if (n === 0) return { cx: w / 2, cy: h * 0.35, h: h * 0.25 };
  const fh = (bot - top) * 0.22;
  return { cx: sx / n, cy: top + fh * 0.7, h: Math.max(4, fh) };
}

export function hasTransparency(rgba, minShare = 0.02) {
  let t = 0; const n = rgba.length / 4;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) t++;
  return t / n > minShare;
}

// ---------- PPTX import ----------
const EMU = 914400;
const els = (node) => Array.from(node?.childNodes || []).filter(n => n.nodeType === 1);
const child = (node, name) => els(node).find(n => n.localName === name) || null;
const path = (node, ...names) => names.reduce((n, nm) => (n ? child(n, nm) : null), node);
function descendants(node, name, acc = []) { for (const c of els(node)) { if (c.localName === name) acc.push(c); descendants(c, name, acc); } return acc; }
const attr = (n, name) => n?.getAttribute(name) ?? null;
const num = (v, d = 0) => (v == null || v === '' ? d : Number(v));

export function resolvePath(baseDir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir + target).split('/'), out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}

export function relsMap(doc, baseDir) {
  const m = {};
  if (!doc) return m;
  for (const r of descendants(doc, 'Relationship')) m[attr(r, 'Id')] = resolvePath(baseDir, attr(r, 'Target'));
  return m;
}

function textOf(sp) {
  const body = child(sp, 'txBody');
  if (!body) return '';
  return cleanText(els(body).filter(n => n.localName === 'p').map(p => {
    let s = '';
    const walk = (n) => { for (const c of els(n)) { if (c.localName === 't') s += c.textContent; else if (c.localName === 'br') s += '\n'; else walk(c); } };
    walk(p);
    return s;
  }).join('\n'));
}

function xfrmOf(el, isGroup) {
  const x = path(el, isGroup ? 'grpSpPr' : 'spPr', 'xfrm');
  if (!x) return null;
  const off = child(x, 'off'), ext = child(x, 'ext'), chOff = child(x, 'chOff'), chExt = child(x, 'chExt');
  return {
    x: num(attr(off, 'x')), y: num(attr(off, 'y')), cx: num(attr(ext, 'cx')), cy: num(attr(ext, 'cy')),
    chx: num(attr(chOff, 'x')), chy: num(attr(chOff, 'y')), chcx: num(attr(chExt, 'cx')), chcy: num(attr(chExt, 'cy')),
  };
}

/** Flatten a slide's shape tree into items with absolute boxes (inches). */
export function flattenShapes(spTree) {
  const items = [];
  const walk = (node, tf, sx, sy, depth, parentGroup) => {
    for (const el of els(node)) {
      const ln = el.localName;
      if (ln !== 'sp' && ln !== 'pic' && ln !== 'grpSp') continue;
      const xf = xfrmOf(el, ln === 'grpSp');
      if (!xf) { if (ln === 'grpSp') walk(el, tf, sx, sy, depth + 1, parentGroup); continue; }
      const [ax, ay] = tf(xf.x, xf.y), w = xf.cx * sx, h = xf.cy * sy;
      const item = { kind: ln, el, depth, group: parentGroup, x: ax / EMU, y: ay / EMU, w: w / EMU, h: h / EMU, name: attr(path(el, ln === 'grpSp' ? 'nvGrpSpPr' : ln === 'pic' ? 'nvPicPr' : 'nvSpPr', 'cNvPr'), 'name') || '' };
      if (ln === 'sp') {
        item.txBox = attr(path(el, 'nvSpPr', 'cNvSpPr'), 'txBox') === '1';
        item.geom = attr(path(el, 'spPr', 'prstGeom'), 'prst');
        item.text = textOf(el);
      } else if (ln === 'pic') {
        const blip = path(el, 'blipFill', 'blip');
        item.embed = blip ? (blip.getAttribute('r:embed') || blip.getAttributeNS?.('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')) : null;
        const sr = path(el, 'blipFill', 'srcRect');
        item.crop = { l: num(attr(sr, 'l')) / 1e5, t: num(attr(sr, 't')) / 1e5, r: num(attr(sr, 'r')) / 1e5, b: num(attr(sr, 'b')) / 1e5 };
      }
      items.push(item);
      if (ln === 'grpSp') {
        const gsx = xf.chcx ? w / xf.chcx : sx, gsy = xf.chcy ? h / xf.chcy : sy;
        const ntf = (cx, cy) => [ax + (cx - xf.chx) * gsx, ay + (cy - xf.chy) * gsy];
        walk(el, ntf, gsx, gsy, depth + 1, item);
      }
    }
  };
  walk(spTree, (x, y) => [x, y], 1, 1, 0, null);
  return items;
}

const ctr = (b) => [b.x + b.w / 2, b.y + b.h / 2];
const inside = (pt, b) => pt[0] >= b.x && pt[0] <= b.x + b.w && pt[1] >= b.y && pt[1] <= b.y + b.h;

/** Turn flattened shapes into { title, hasLeader, people:[{name,title,pic}] } in display order. */
export function interpretSlide(items) {
  const top = items.filter(i => i.depth === 0);
  const pics = items.filter(i => i.kind === 'pic' && i.embed);
  const isGeomShape = (i) => i.kind === 'sp' && !i.txBox && i.geom;
  const titles = top.filter(i => isGeomShape(i) && i.text);
  const loose = top.filter(i => i.kind === 'sp' && i.txBox && i.text && i.y > 0);
  const cards = [];
  // (a) grouped cards: group with a direct geometric child + descendant texts
  for (const g of items.filter(i => i.kind === 'grpSp')) {
    const direct = items.filter(i => i.group === g);
    if (!direct.some(isGeomShape)) continue;
    const texts = [];
    const collect = (grp) => items.filter(i => i.group === grp).forEach(i => { if (i.kind === 'sp' && i.text) texts.push(i); if (i.kind === 'grpSp') collect(i); });
    collect(g);
    if (texts.length) cards.push({ box: g, texts });
  }
  // (b) ungrouped cards: top-level geometric shape without text + text boxes whose centre lies inside it
  const used = new Set(cards.flatMap(c => c.texts));
  for (const r of top.filter(i => isGeomShape(i) && !i.text && (i.geom === 'roundRect' || i.geom === 'rect'))) {
    const texts = loose.filter(t => !used.has(t) && inside(ctr(t), r));
    if (texts.length) { texts.forEach(t => used.add(t)); cards.push({ box: r, texts }); }
  }
  const people = cards.map(c => {
    const texts = c.texts.slice().sort((a, b) => a.y - b.y);
    let name = '', title = '';
    if (texts.length === 1) {
      // a single text block: ungrouped cards (our own export) are "name\ntitle…"; in a grouped card it's the role only
      const lines = texts[0].text.split('\n');
      if (c.box.kind === 'sp') { name = lines[0]; title = lines.slice(1).join('\n'); }
      else title = texts[0].text;
    } else { name = texts[0].text.replace(/\n/g, ' '); title = texts.slice(1).map(t => t.text).join('\n'); }
    if (!name) {
      const cands = loose.filter(L => !used.has(L) && Math.abs(L.x - c.box.x) < 0.6 && L.y > c.box.y - 0.1 && L.y < c.box.y + c.box.h);
      cands.sort((p, q) => Math.abs(p.x - c.box.x) - Math.abs(q.x - c.box.x));
      if (cands[0]) name = cands[0].text.replace(/\n/g, ' ');
    }
    if (name === displayName({})) name = '';   // our placeholder text means "no name yet"
    const m = /^Card (\d+)\|(\w+)\|([01])\|([012]?) - /.exec(c.box.name || '');
    return { box: c.box, name, title, meta: m ? { index: +m[1], layout: m[2], lead: m[3] === '1', level: m[4] === '' ? undefined : +m[4] } : null };
  });
  // pair photos with cards: greedy on centre distance, vertical weighted
  const cand = [];
  pics.forEach((p, pi) => people.forEach((c, ci) => {
    const [px, py] = ctr(p), [cx, cy] = ctr(c.box);
    cand.push([Math.abs(px - cx) + 2.5 * Math.abs(py - cy), pi, ci]);
  }));
  cand.sort((a, b) => a[0] - b[0]);
  const pu = new Set(), cu = new Set(), pairs = [];
  for (const [, pi, ci] of cand) { if (pu.has(pi) || cu.has(ci)) continue; pu.add(pi); cu.add(ci); pairs.push({ pic: pics[pi], card: people[ci] }); }
  const rowOf = (pr) => Math.round(ctr(pr.card.box)[1]);
  const metaAll = pairs.length > 0 && pairs.every(pr => pr.card.meta);
  if (metaAll) pairs.sort((a, b) => a.card.meta.index - b.card.meta.index);   // our own export: exact original order
  else pairs.sort((a, b) => rowOf(a) - rowOf(b) || ctr(a.pic)[0] - ctr(b.pic)[0]);
  const rows = [];
  for (const pr of pairs) { const r = rowOf(pr); if (!rows.length || rows[rows.length - 1].r !== r) rows.push({ r, n: 0 }); rows[rows.length - 1].n++; }
  const title = titles.sort((a, b) => a.y - b.y)[0]?.text.replace(/\n/g, ' ') || '';
  const meta0 = metaAll ? pairs[0].card.meta : null;
  return {
    title,
    layout: meta0 && LAYOUTS.some(l => l.id === meta0.layout) ? meta0.layout : undefined,
    hasLeader: meta0 ? meta0.lead : rows.length > 1 && rows[0].n === 1,
    people: pairs.map(pr => ({ rawName: pr.card.name, name: normName(pr.card.name), title: cleanText(pr.card.title), level: pr.card.meta?.level, pic: pr.pic })),
  };
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' };

/** Parse a .pptx (ArrayBuffer/Uint8Array) into a project skeleton. deps = { JSZip, DOMParser }. */
export const MAX_PPTX_BYTES = 150 * 1024 * 1024, MAX_XML_CHARS = 20 * 1024 * 1024;
export async function parsePptx(buf, { JSZip, DOMParser }) {
  if ((buf.byteLength ?? buf.length) > MAX_PPTX_BYTES) throw new Error('File quá lớn (tối đa 150 MB)');
  let zip;
  try { zip = await JSZip.loadAsync(buf); }
  catch { throw new Error('File không phải PowerPoint (.pptx) hợp lệ — không đọc được nội dung'); }
  const xml = async (p) => {
    const f = zip.file(p); if (!f) return null;
    if ((f._data?.uncompressedSize ?? 0) > MAX_XML_CHARS) throw new Error('Nội dung slide quá lớn bất thường — đã từ chối');
    const str = await f.async('string');
    if (str.length > MAX_XML_CHARS) throw new Error('Nội dung slide quá lớn bất thường — đã từ chối');
    if (/<!DOCTYPE|<!ENTITY/i.test(str)) throw new Error('File PPTX chứa khai báo XML không an toàn (DOCTYPE/ENTITY) — đã từ chối');
    return new DOMParser().parseFromString(str, 'application/xml');
  };
  const pres = await xml('ppt/presentation.xml');
  if (!pres) throw new Error('Không phải file PowerPoint (.pptx) hợp lệ');
  const presRels = relsMap(await xml('ppt/_rels/presentation.xml.rels'), 'ppt/');
  const sz = descendants(pres, 'sldSz')[0];
  const out = { slideSize: { w: num(attr(sz, 'cx'), 9144000) / EMU, h: num(attr(sz, 'cy'), 6858000) / EMU }, slides: [] };
  for (const sid of descendants(pres, 'sldId')) {
    const rid = sid.getAttribute('r:id') || sid.getAttributeNS?.('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const sp = presRels[rid];
    if (!sp) continue;
    const doc = await xml(sp);
    const dir = sp.slice(0, sp.lastIndexOf('/') + 1);
    const rels = relsMap(await xml(`${dir}_rels/${sp.slice(dir.length)}.rels`), dir);
    const spTree = descendants(doc, 'spTree')[0];
    const s = interpretSlide(flattenShapes(spTree));
    for (const p of s.people) {
      const mpath = rels[p.pic.embed], f = mpath && zip.file(mpath);
      const ext = (mpath || '').split('.').pop().toLowerCase();
      p.image = f ? { bytes: await f.async('uint8array'), mime: MIME[ext] || 'application/octet-stream', path: mpath, crop: p.pic.crop } : null;
      delete p.pic;
    }
    out.slides.push(s);
  }
  return out;
}

// ---------- PPTX export ----------
/**
 * Fill a PptxGenJS instance from a project.
 * project = { settings, slides:[{title, hasLeader, people:[{name,title}]}] }
 * getImage(slideIndex, personIndex) -> "image/jpeg;base64,..." | null
 */
export function buildPptx(pres, project, getImage) {
  const G = GEOM;
  pres.defineLayout({ name: 'ORG_4x3', width: G.SW, height: G.SH });
  pres.layout = 'ORG_4x3';
  pres.title = 'Org chart';
  const shadow = (blur, offset, opacity) => ({ type: 'outer', color: '000000', blur, offset, angle: 90, opacity });
  const shapeOf = (sh) => (sh === 'circle' ? pres.shapes.OVAL : sh === 'rounded' ? pres.shapes.ROUNDED_RECTANGLE : pres.shapes.RECTANGLE);
  const report = [];
  project.slides.forEach((slide, si) => {
    const S = slideSettings(project.settings, slide);
    const s = pres.addSlide();
    s.background = { color: hex(S.slideBg) };
    const L = computeLayout(slide);
    for (const c of L.connectors) {
      s.addShape(pres.shapes.LINE, { x: Math.min(c.x1, c.x2), y: Math.min(c.y1, c.y2), w: Math.max(0.0001, Math.abs(c.x2 - c.x1)), h: Math.max(0.0001, Math.abs(c.y2 - c.y1)), line: { color: hex(S.line), width: 1.25 }, objectName: 'Connector' });
    }
    if (L.title) {
      s.addText(L.title.lines.map((t, i, a) => ({ text: t, options: { breakLine: i < a.length - 1 } })), {
        shape: pres.shapes.ROUNDED_RECTANGLE, x: L.title.x, y: L.title.y, w: L.title.w, h: L.title.h, rectRadius: 0.16,
        fill: { color: hex(S.titleBg) }, line: { type: 'none' }, shadow: shadow(5, 1.5, 0.25),
        fontFace: 'Cambria', fontSize: 14, bold: true, color: hex(S.titleText), align: 'center', valign: 'middle', margin: 6,
        objectName: 'Slide title',
      });
    }
    for (const p of L.persons) {
      const person = slide.people[p.index], name = p.lines.name, titleLines = p.lines.titles;
      const meta = `Card ${p.index}|${L.layout}|${slide.hasLeader ? 1 : 0}|${person.level ?? ''}`;   // lets a re-import restore order / layout / level
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
        ...p.card, rectRadius: Math.min(0.18, p.card.h * 0.2), fill: { color: hex(S.card) }, line: { type: 'none' },
        shadow: shadow(p.small ? 2 : 4, p.small ? 0.5 : 1, 0.22), objectName: `${meta} - ${name}`,
      });
      const runs = [{ text: name, options: { fontFace: 'Cambria', fontSize: p.fontName, bold: true, color: hex(S.cardText), breakLine: titleLines.length > 0, paraSpaceAfter: p.small ? 0 : 3 } }];
      titleLines.forEach((t, i) => runs.push({ text: t, options: { fontFace: 'Calibri', fontSize: p.fontTitle, italic: true, color: hex(S.cardText), breakLine: i < titleLines.length - 1 } }));
      s.addText(runs, { ...p.text, margin: 0, align: p.align || 'left', valign: 'middle', isTextBox: true, objectName: `Text - ${name}` });
      if (S.ringOn) {
        s.addShape(shapeOf(S.avatarShape), { ...p.ring, ...(S.avatarShape === 'rounded' ? { rectRadius: p.ring.w * 0.16 } : {}), fill: { color: hex(S.ring) }, line: { type: 'none' }, shadow: shadow(p.small ? 3 : 6, p.small ? 0.5 : 1.5, 0.3), objectName: `Ring - ${name}` });
      }
      const data = getImage(si, p.index);
      if (data) s.addImage({ data, ...p.photo, ...(S.avatarShape === 'circle' ? { rounding: true } : {}), altText: name, objectName: `Photo - ${name}` });
      report.push({ slide: si + 1, name, hasImage: !!data });
    }
  });
  return report;
}

// ---------- assets manifest ----------
export function assetName(slideIndex, personIndex, name) {
  return `slide${slideIndex + 1}/${String(personIndex + 1).padStart(2, '0')}_${slug(name)}`;
}

export function buildManifest(project) {
  return {
    generator: 'org-chart-tool',
    settings: { ...DEFAULTS, ...(project.settings || {}) },
    slides: project.slides.map((s, si) => ({
      slide: si + 1, title: s.title || null, hasLeader: !!s.hasLeader,
      people: s.people.map((p, pi) => ({
        order: pi + 1, name: normName(p.name), title: cleanText(p.title),
        image: assetName(si, pi, p.name) + '.jpg', cutout: assetName(si, pi, p.name).replace('/', '/cutout/') + '.png',
      })),
    })),
  };
}
