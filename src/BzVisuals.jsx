// Бюрджет — визуальные элементы дизайн-системы.
// Стили — в byurdzhet-theme.css (классы bz-*). Работают только внутри .mini-shell.personal-ui.
import React, { useId } from 'react';

// Смысловые цвета. Используйте их, а не произвольные hex.
// Внутри SVG цвет передаётся через style: var() в атрибутах SVG работает не везде.
export const BZ = {
  out: 'var(--bz-out)', in: 'var(--bz-in)', move: 'var(--bz-move)', plan: 'var(--bz-plan)',
  gold: 'var(--bz-gold)', mint: 'var(--bz-mint)', lav: 'var(--bz-lav)', teal: 'var(--bz-teal)',
};

// Плитка: <BzTile color={BZ.plan} as="button" onClick={...}>…</BzTile>
export function BzTile({ color, as: Tag = 'div', className = '', style, children, ...rest }) {
  return <Tag className={'bz-tile ' + className} style={{ ...(color ? { '--c': color } : null), ...style }} {...rest}>{children}</Tag>;
}

// Значок: <BzBadge color={category.color}><Icon name={category.icon}/></BzBadge>
export function BzBadge({ color, size, children }) {
  return <span className="bz-badge" aria-hidden="true" style={{ ...(color ? { '--c': color } : null), ...(size ? { width: size, height: size } : null) }}>{children}</span>;
}

// Метка: <BzPill color={BZ.plan}>через 3 дня</BzPill>
export function BzPill({ color, children }) {
  return <span className="bz-pill" style={color ? { '--c': color } : undefined}>{children}</span>;
}

// Кольцо заполнения: value — доля (0.57 = 57%). Больше 1 — превышение, кольцо полное.
export function BzRing({ value, color = BZ.mint, size = 38, label }) {
  const id = useId().replace(/:/g, '');
  const r = 15, v = Math.max(0, Math.min(1, value || 0));
  const text = label ?? Math.round((value || 0) * 100);
  return (
    <svg className="bz-ring" viewBox="0 0 36 36" width={size} height={size} role="img" aria-label={`${Math.round((value || 0) * 100)}%`}>
      <defs>
        <linearGradient id={'r' + id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: color }} />
          <stop offset="1" style={{ stopColor: color, stopOpacity: .45 }} />
        </linearGradient>
      </defs>
      <circle cx="18" cy="18" r={r} fill="none" stroke="#ffffff14" strokeWidth="3.2" />
      <circle className="bz-ring-arc" cx="18" cy="18" r={r} fill="none" stroke={`url(#r${id})`} strokeWidth="3.2" strokeLinecap="round"
        pathLength="100" strokeDasharray="100 100" strokeDashoffset={(100 - v * 100).toFixed(1)}
        style={{ '--bz-ring-v': 100 }} transform="rotate(-90 18 18)" />
      <text x="18" y="21.5" textAnchor="middle" fontSize={size < 34 ? 9.5 : 10}>{text}</text>
    </svg>
  );
}

// Мини-график по дням внизу плитки: <BzTile><…/><BzSpark points={balances} color={BZ.move}/></BzTile>
export function BzSpark({ points, color = BZ.mint, height = 30 }) {
  const id = useId().replace(/:/g, '');
  const pts = points && points.length > 1 ? points : [points?.[0] || 0, points?.[0] || 0];
  const W = 120, mn = Math.min(...pts), mx = Math.max(...pts), rg = mx - mn || 1;
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * W).toFixed(1)} ${(height - 3 - ((v - mn) / rg) * (height - 9)).toFixed(1)}`).join(' ');
  return (
    <svg className="bz-spark" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true" style={{ height }}>
      <defs>
        <linearGradient id={'s' + id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: color, stopOpacity: .38 }} />
          <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${height} L0 ${height}Z`} fill={`url(#s${id})`} />
      <path d={line} fill="none" style={{ stroke: color }} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
