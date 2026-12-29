const paths = {
  chevron: 'm9 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  back: 'm11 5-7 7 7 7M4 12h16',
  reload: 'M20 10a8 8 0 1 0-1.8 7M20 4v6h-6',
  link: 'M10 14 14 10M8.5 10.5 6 13a4 4 0 0 0 5.6 5.6l2.8-2.8a4 4 0 0 0 0-5.6M15.5 13.5 18 11a4 4 0 0 0-5.6-5.6L9.6 8.2a4 4 0 0 0 0 5.6',
  outside: 'M7 17 17 7M7 7h10v10',
}
export type Glyph = keyof typeof paths
export function icon(React: any, n: Glyph, size = 16) {
  const h = React.createElement
  return h(
    'svg',
    {
      className: 'dw-svg',
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: paths[n] }),
  )
}
