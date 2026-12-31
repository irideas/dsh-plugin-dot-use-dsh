const paths = {
  down: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12M6 18 18 6',
  search: 'M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2.3 5.7L22 22',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 8v.1',
  chevron: 'm9 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  back: 'm11 5-7 7 7 7M4 12h16',
  reload: 'M20 10a8 8 0 1 0-1.8 7M20 4v6h-6',
  outside: 'M7 17 17 7M7 7h10v10',
}
declare const dotUseDshLogo: string
export type Glyph = keyof typeof paths | 'logo'
export function icon(React: any, n: Glyph, size = 16) {
  const h = React.createElement
  if (n === 'logo')
    return h('img', { src: dotUseDshLogo, alt: '', width: size, height: size, 'aria-hidden': true })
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
