// Table helpers: semantic, sortable headers, skeleton rows, pager.
import { esc } from '../core/dom.js';

export function tableHTML({ columns, rows, rowAttrs = null, sortKey = null, sortDir = 'desc', empty = '', clickable = true, selectedId = null, compact = false }) {
  if (!rows || !rows.length) return empty;
  const head = columns
    .map((c) => {
      const cls = c.align === 'right' ? ' class="right"' : '';
      if (!c.sortable) return `<th${cls} scope="col">${esc(c.label)}</th>`;
      const active = sortKey === c.sortKey;
      const arrow = active ? `<span class="arrow" aria-hidden="true">${sortDir === 'asc' ? '▲' : '▼'}</span>` : '';
      return `<th${cls} scope="col" aria-sort="${active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort" data-sort="${esc(c.sortKey)}">${esc(c.label)}${arrow}</button></th>`;
    })
    .join('');
  const body = rows
    .map((row) => {
      const attrs = rowAttrs ? rowAttrs(row) : '';
      const selected = selectedId !== null && selectedId !== undefined && String(row.id) === String(selectedId) ? ' is-selected' : '';
      const cells = columns
        .map((c) => `<td${c.align === 'right' ? ' class="right"' : ''}>${c.render ? c.render(row) : esc(row[c.key] ?? '')}</td>`)
        .join('');
      return `<tr class="${clickable ? 'is-clickable' : ''}${selected}" ${attrs}>${cells}</tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table class="data${compact ? ' compact' : ''}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function skeletonTable(cols = 5, rows = 6) {
  const widths = [42, 78, 30, 92, 58, 68];
  const head = Array.from({ length: cols }, (_, i) => `<th><span class="skel" style="width:${widths[i % widths.length]}px;height:8px"></span></th>`).join('');
  const body = Array.from(
    { length: rows },
    (_, r) =>
      `<tr>${Array.from({ length: cols }, (_, i) => `<td><span class="skel" style="width:${widths[(i + r) % widths.length]}%;max-width:150px"></span></td>`).join('')}</tr>`
  ).join('');
  return `<div class="table-wrap"><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function pagerHTML(total, limit, offset) {
  if (total <= limit) return `<div class="pager"><span class="pager-info">${total} ${total === 1 ? 'event' : 'events'}</span></div>`;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(total, offset + limit);
  return `<div class="pager">
    <span class="pager-info">Showing ${from}–${to} of ${total}</span>
    <div class="row gap-2">
      <button type="button" class="btn btn-sm" data-page="prev" ${offset <= 0 ? 'disabled' : ''}>← Prev</button>
      <button type="button" class="btn btn-sm" data-page="next" ${to >= total ? 'disabled' : ''}>Next →</button>
    </div>
  </div>`;
}
