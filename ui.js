// ui.js — small shared UI helpers (status bar, busy state, downloads).
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let busy = 0, timer;
export const isBusy = () => busy > 0;
export function status(text, prog = null, actions = null) {
  $('statusbar').classList.toggle('show', !!text);
  $('statusText').textContent = text || '';
  $('statusProg').style.display = prog == null ? 'none' : '';
  if (prog != null) $('statusProg').value = prog;
  const a = $('statusActions'); a.innerHTML = '';
  (actions || []).forEach(b => a.appendChild(b));
}
export function flash(text, ms = 3500, actions) { status(text, null, actions); clearTimeout(timer); timer = setTimeout(() => { if (!busy) status(''); }, ms); }
export async function withBusy(fn) {
  busy++; document.body.dataset.busy = '1';
  try { return await fn(); } finally { if (--busy === 0) delete document.body.dataset.busy; }
}

/** Download, plus a Share button where Web Share supports files (iOS: save to Files / Drive). */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const actions = [];
  if (navigator.canShare?.({ files: [file] })) {
    const b = document.createElement('button'); b.textContent = 'Chia sẻ / Lưu…';
    b.onclick = () => navigator.share({ files: [file], title: filename }).catch(() => {});
    actions.push(b);
  }
  flash(`Đã tạo ${filename} (${(blob.size / 1024 / 1024).toFixed(1)} MB)`, actions.length ? 12000 : 4000, actions);
}
