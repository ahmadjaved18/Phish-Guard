// Risk dial: calibrated semicircular arc with threshold ticks; needle sweeps on mount.
import { esc, prefersReducedMotion } from '../core/dom.js';
import { riskBand } from '../core/format.js';

const CX = 120;
const CY = 104;
const R = 84;
const VB_H = 168;

function polar(t, radius) {
  const a = Math.PI * (1 - t);
  return [CX + radius * Math.cos(a), CY - radius * Math.sin(a)];
}

function arcPath(t0, t1, radius) {
  const [x0, y0] = polar(t0, radius);
  const [x1, y1] = polar(t1, radius);
  const large = t1 - t0 > 0.5 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${radius} ${radius} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function tickMark(val) {
  const [x1, y1] = polar(val, R - 8);
  const [x2, y2] = polar(val, R + 7);
  const [lx, ly] = polar(val, R + 17);
  const anchor = val < 0.12 ? 'start' : val > 0.88 ? 'end' : 'middle';
  return {
    line: `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--text)" stroke-width="1.2"/>`,
    label: `<text class="gauge-tick-label" x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}">${val.toFixed(2)}</text>`,
  };
}

export function riskGauge({ risk = 0, threshold = 0.5, q = 0.75, size = 'md', caption = '', animate = true }) {
  const r = Math.max(0, Math.min(1, Number(risk) || 0));
  const t = Math.max(0.02, Math.min(0.97, Number(threshold) || 0.5));
  const qq = Math.max(t + 0.01, Math.min(0.99, Number(q) || 0.75));
  const band = riskBand(r, Number(threshold) || 0.5, Number(q) || 0.75);
  const wrap = document.createElement('div');
  wrap.className = `gauge gauge-${size} band-${band}`;

  const baseTicks = [0, 0.25, 0.5, 0.75, 1]
    .map((v) => {
      const [x1, y1] = polar(v, R + 3);
      const [x2, y2] = polar(v, R + 8);
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--line-strong)" stroke-width="1"/>`;
    })
    .join('');
  const tT = tickMark(t);
  const tQ = tickMark(qq);

  wrap.innerHTML = `
    <svg viewBox="0 0 240 ${VB_H}" role="img" aria-label="Risk score ${Math.round(r * 100)} percent, ${esc(band)} band">
      <path d="${arcPath(0, t, R)}" fill="none" stroke="var(--safe)" stroke-width="9"/>
      <path d="${arcPath(t, qq, R)}" fill="none" stroke="var(--accent)" stroke-width="9"/>
      <path d="${arcPath(qq, 1, R)}" fill="none" stroke="var(--danger)" stroke-width="9"/>
      ${baseTicks}
      ${tT.line}${tT.label}${tQ.line}${tQ.label}
      <g class="gauge-needle-g" transform="rotate(0 ${CX} ${CY})">
        <line class="gauge-needle" x1="${CX}" y1="${CY}" x2="${CX - (R - 16)}" y2="${CY}"/>
      </g>
      <circle class="gauge-hub" cx="${CX}" cy="${CY}" r="3.2"/>
    </svg>
    <div class="gauge-center"><span class="gauge-val">${Math.round(r * 100)}</span><span class="gauge-unit">%</span></div>
    ${caption ? `<div class="gauge-caption">${esc(caption)}</div>` : ''}`;

  const needle = wrap.querySelector('.gauge-needle-g');
  const target = r * 180;
  if (animate && !prefersReducedMotion()) {
    const dur = 820;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      needle.setAttribute('transform', `rotate(${(target * eased).toFixed(2)} ${CX} ${CY})`);
      if (p < 1 && needle.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  } else {
    needle.setAttribute('transform', `rotate(${target.toFixed(2)} ${CX} ${CY})`);
  }
  return wrap;
}
