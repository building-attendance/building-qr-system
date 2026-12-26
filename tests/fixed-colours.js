// Finds every fixed colour of the app: a colour written in place, and not read from a token with var(--w-...). tests/contrast.test.js
// holds each one to rule V2 of docs/design.md, and fails on one that it does not know.
//
// What is read: every stylesheet, script, page and drawing in src/ and public/, with index.html and vite.config.js (the manifest). A colour
// is a hex value, a colour function (rgb(), hsl(), oklch(), color-mix() and the rest) or a CSS colour name, also inside a data address.
//
// What it cannot see: a colour put together while the app runs ('#' + value), the pixels of a picture, the colours of code that is not in
// the repository (Leaflet's stylesheet, Google's button), and a colour name in a script away from anything that says "colour" (see COLOURISH).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAst } from 'vite'
import { cssDeclarations, lineOf } from './css-declarations.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// The colour names of CSS Color 4. `transparent` and `currentColor` are not fixed colours, and a system colour follows the theme.
const NAMES = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue
  chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki
  darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
  darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod
  gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue
  lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple
  mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
  navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink
  plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
  slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
  yellowgreen`.split(/\s+/)
const NAME = new RegExp(`(?<![\\w-])(?:${NAMES.join('|')})(?![\\w(-])`, 'gi')
const FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk|light-dark)\(/gi
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi

/** A name (of a property, an attribute, a variable) whose value is a colour, so that a word such as `red` in it is one. */
const COLOURISH = /colou?r|background|border|outline|shadow|gradient|filter|csstext|^(fill|stroke|bg|style)$|^--/i

/** A data address as the browser reads it: a drawing is decoded, any other file is dropped. */
const openDataAddresses = (text) => {
  const opened = text.replace(/data:([\w/+.-]*)[^,"')]*;base64,([\w+/=]+)/g, (_, type, body) => (type === 'image/svg+xml' ? Buffer.from(body, 'base64').toString('utf8') : ' '))
  return opened.includes('data:') ? opened.replace(/%[0-9a-f]{2}/gi, (code) => decodeURIComponent(/%[0-7]/.test(code) ? code : '%20')) : opened
}

/** The colours of one value, as they are written. `names` also looks for the colour names. */
export function coloursIn(value, { names = true } = {}) {
  let text = openDataAddresses(value)
  const found = []
  for (let match; (match = new RegExp(FUNCTION).exec(text)); ) {
    let end = match.index + match[0].length
    for (let depth = 1; end < text.length && depth > 0; end++) depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0
    found.push(text.slice(match.index, end))
    text = `${text.slice(0, match.index)} ${text.slice(end)}`
  }
  found.push(...(text.match(HEX) ?? []))
  if (names) found.push(...(text.match(NAME) ?? []))
  return found
}

const cssColours = (source) =>
  cssDeclarations(source).flatMap((d) => coloursIn(d.value).map((colour) => ({ line: d.line, where: d.where, property: d.property, colour })))

/** The colours of a page or a drawing: hex values and functions anywhere, names in the attributes that hold a colour. */
function markupColours(source) {
  const text = source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '))
  const found = []
  const add = (at, where, property, value, names) => {
    for (const colour of coloursIn(value, { names })) found.push({ line: lineOf(text, at), where, property, colour })
  }
  const rest = text.replace(/<([a-z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi, (tag, name, attributes, at) => {
    for (const m of attributes.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const names = COLOURISH.test(m[1]) || (m[1] === 'content' && /theme-color/.test(attributes))
      add(at, `<${name}>`, m[1], m[2] ?? m[3], names)
    }
    return tag.replace(/[^\n]/g, ' ')
  })
  const hasStyles = /<style/i.test(text)
  for (const m of rest.matchAll(/[^\n]+/g)) add(m.index, 'text', '', m[0], hasStyles) // outside the tags: the body of a <style>
  return found
}

/** The name that a node gives to the value under it: a variable, a function, a key, an attribute, or what is assigned to. */
const nameOf = (key) => key?.name?.name ?? key?.name ?? key?.value ?? (key?.type === 'MemberExpression' ? nameOf(key.property) : undefined)

/** The colours in the strings of a script. `where` is the chain of names around the string (`qrDataUrl.color.dark`). */
function scriptColours(source, file) {
  const found = []
  const add = (node, names, inColour, value) => {
    const inside = /<\w/.test(value) ? markupColours(value).map((c) => c.colour) : coloursIn(value, { names: inColour })
    for (const colour of inside) found.push({ line: lineOf(source, node.start), where: names.join('.'), property: names[names.length - 1] ?? '', colour })
  }
  const visit = (node, names, inColour) => {
    if (Array.isArray(node)) return node.forEach((child) => visit(child, names, inColour))
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'Literal' && typeof node.value === 'string') return add(node, names, inColour, node.value)
    if (node.type === 'TemplateElement') return add(node, names, inColour, node.value.cooked ?? '')
    if (node.type === 'JSXText' || node.type === 'ImportDeclaration') return
    const enter = (key, value, inherited = inColour) => {
      const name = nameOf(key)
      visit(value, name === undefined ? names : [...names, String(name)], inherited || COLOURISH.test(String(name ?? '')))
    }
    if (node.type === 'VariableDeclarator') return enter(node.id, node.init)
    if (node.type === 'Property') return enter(node.key, node.value)
    if (node.type === 'JSXAttribute') return enter(node.name, node.value, false)
    if (node.type === 'AssignmentExpression') return enter(node.left, node.right)
    if (node.type === 'FunctionDeclaration') return enter(node.id, [...node.params, node.body])
    if (node.type === 'CallExpression' && /^set(Attribute|Property)$/.test(nameOf(node.callee) ?? '')) return enter(node.arguments[0], node.arguments.slice(1))
    for (const key of Object.keys(node)) visit(node[key], names, inColour)
  }
  visit(parseAst(source, { lang: file.endsWith('x') ? 'jsx' : 'js' }, file).body, [], false)
  return found
}

const READERS = { css: cssColours, js: scriptColours, mjs: scriptColours, jsx: scriptColours, html: markupColours, svg: markupColours, json: markupColours, webmanifest: markupColours }
const PIXELS_AND_FONTS = /\.(png|jpe?g|webp|avif|gif|ico|woff2?|mp[34])$/i

/** Every fixed colour of one file: { file, line, where (the selector, the tag or the chain of names), property, colour }. */
export function fixedColoursOf(file, source) {
  const reader = READERS[file.split('.').pop()]
  if (!reader) throw new Error(`${file}: tests/fixed-colours.js does not know how to read the colours of this kind of file. Add a reader for it.`)
  return reader(source, file).map((colour) => ({ file, ...colour }))
}

const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))

/** Every fixed colour of the app, in the order of the files. */
export const fixedColours = () =>
  [...walk('src'), ...walk('public'), 'index.html', 'vite.config.js']
    .filter((file) => !PIXELS_AND_FONTS.test(file))
    .sort()
    .flatMap((file) => fixedColoursOf(file, fs.readFileSync(path.join(ROOT, file), 'utf8')))
