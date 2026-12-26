// Symbols for the events in a life, drawn in white on the colour of their kind.

const SIZE = 26
/** Drawn on a 24 × 24 grid with lines, and filled where class="f" says so. */
const SHAPES = {
  birth: '<path class="f" d="M12 4l2.3 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.8 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  baptism: '<path class="f" d="M12 4c3 4 5 6.5 5 9.5a5 5 0 0 1-10 0C7 10.5 9 8 12 4z"/>',
  home: '<path d="M4.5 12L12 5l7.5 7M7 10.5V19h10v-8.5M10.5 19v-4.5h3V19"/>',
  work: '<path d="M5 9h14v9H5zM9 9V6h6v3M5 13h14"/>',
  move: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  soldier: '<path d="M12 4l7 2.5V12c0 4-3 6.5-7 8-4-1.5-7-4-7-8V6.5z"/>',
  wedding: '<circle cx="9" cy="13" r="4.5"/><circle cx="15" cy="13" r="4.5"/>',
  child: '<circle class="f" cx="12" cy="6.5" r="2.5"/><path d="M12 9v6M7.5 9.5L12 12l4.5-2.5M9 20l3-5 3 5"/>',
  death: '<path d="M12 4v16M7 9h10"/>',
  burial: '<path d="M7 19v-9a5 5 0 0 1 10 0v9M4.5 19h15M12 9.5v5M10 11.5h4"/>',
  other: '<path d="M7 20V5M7 5.5h10l-2.5 3.5L17 12.5H7"/>'
}

const drawing = name => `<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name].replaceAll('class="f"', 'fill="#fff"')}</g>`
const disc = (name, colour, x = 0) => `<g data-symbol="${name}" transform="translate(${x} 0)"><circle cx="13" cy="13" r="12" fill="${colour}" stroke="#fff" stroke-width="2"/><g transform="translate(3.4 3.4) scale(.8)">${drawing(name)}</g></g>`

const svg = (width, content, scale = 1) => `<svg width="${width * scale}" height="${SIZE * scale}" viewBox="0 0 ${width} ${SIZE}" aria-hidden="true">${content}</svg>`

/** One symbol, for a list. */
export const symbol = (name, colour) => svg(SIZE, disc(name, colour)).replace('<svg', '<svg class="symbol"')

/** Several in a row, for one marker: [width, height, svg]. */
export function symbols (list, scale = 1) {
  const width = SIZE + (list.length - 1) * (SIZE - 3)
  return [width * scale, SIZE * scale, svg(width, list.map(([name, colour], i) => disc(name, colour, i * (SIZE - 3))).join(''), scale)]
}
