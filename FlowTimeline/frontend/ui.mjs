import { confidence, fieldDate, numeric, stageColor, states, statusTone, val } from './model.mjs'

const iconPaths = {
  timeline: '<path d="M3 6h18M3 12h18M3 18h18"/><rect x="7" y="4" width="5" height="4" rx="1" fill="var(--surface)"/><rect x="12" y="10" width="5" height="4" rx="1" fill="var(--surface)"/><rect x="5" y="16" width="5" height="4" rx="1" fill="var(--surface)"/>',
  deliveries: '<path d="M4 6.5 12 3l8 3.5v11L12 21l-8-3.5zM4 6.5l8 4 8-4M12 10.5V21M8 4.8l8 3.8"/>',
  images: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 5a3 3 0 0 1 0 6m1 3a4 4 0 0 1 4 4v2"/>',
  bonus: '<path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v5M8 3v5M3 10h18m-13 5h2m4 0h2"/>',
  replan: '<path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 12-2l2 3M4 15l2 3a7 7 0 0 0 12-2"/>',
  warn: '<path d="M12 3 2.8 20h18.4L12 3zM12 9v5m0 3h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m12-9c0 6-4 4-7 5s-5 3-5 4"/>',
  fullscreen: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  restore: '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>',
  moon: '<path d="M20.2 15A8.7 8.7 0 0 1 9 3.8 8.7 8.7 0 1 0 20.2 15Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  filter: '<path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="8" cy="6" r="2" fill="var(--surface)"/><circle cx="15" cy="12" r="2" fill="var(--surface)"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  minus: '<path d="M5 12h14"/>', plus: '<path d="M5 12h14m-7-7v14"/>',
  today: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  link: '<path d="M14 4h6v6m0-6-9 9m6 0v6H5V7h6"/>',
  grip: '<path d="M9 7h.01M15 7h.01M9 12h.01m6 0h.01M9 17h.01m6 0h.01" stroke-width="3"/>',
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
export const icon = name => `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name] ?? ''}</svg>`
export const button = (action, label, glyph, { value = '', cls = '', labelOnly = false, attrs = '' } = {}) =>
  `<button type="button" class="${cls}${labelOnly ? ' icon-button' : ''}" data-action="${action}" data-value="${esc(value)}" ${labelOnly ? `aria-label="${esc(label)}" title="${esc(label)}"` : ''} ${attrs}>${glyph ? icon(glyph) : ''}${labelOnly ? '' : esc(label)}</button>`
export const field = (entry, formatter = value => typeof value === 'number' ? numeric.format(value) : value) => {
  const value = val(entry)
  if (value == null) return `<span class="unknown" title="${esc(entry?.reason ?? states[entry?.availability] ?? 'Desconhecido')}">${entry?.availability && entry.availability !== 'unknown' ? states[entry.availability] : '—'}</span>`
  const note = [entry.simulated ? 'Simulado' : confidence[entry.confidence], entry.source, entry.rule].filter(Boolean).join(' · ')
  return `<span title="${esc(note)}">${esc(formatter(value))}</span>`
}
export const dateField = entry => field(entry, value => {
  const date = fieldDate(entry)
  return date !== '—' && typeof value === 'string' && value.length > 10
    ? `${date} às ${value.slice(11)}${entry.timezone ? ` (${entry.timezone})` : ' (fuso desconhecido)'}` : date
})
export const badge = status => `<span class="status ${statusTone(status ?? '')}"><i></i>${esc(status ?? 'Status desconhecido')}</span>`
export const stageBadge = stage => `<span class="stage" style="--stage:${stageColor(stage)}">${esc(stage)}</span>`
export const item = (label, content) => `<div><dt>${esc(label)}</dt><dd>${content}</dd></div>`
export const blank = (title, hint = '') => `<div class="empty"><span class="empty-icon">${icon('search')}</span><strong>${esc(title)}</strong>${hint ? `<p>${esc(hint)}</p>` : ''}</div>`
export const options = (pairs, selected) => pairs.map(([value, label]) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`).join('')
export const select = (name, pairs, current, placeholder = 'Todos') => `<select data-input="${esc(name)}" aria-label="${esc(placeholder)}">${options([['', placeholder], ...pairs], current)}</select>`
