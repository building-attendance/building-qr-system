// Reads the declarations of a stylesheet, for the tests that hold the design rules (tests/design-css.test.js, tests/fixed-colours.js).

/** The text with every comment turned into spaces (the line breaks stay, so that a line number is still right). */
export const blankComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))

export const lineOf = (text, index) => text.slice(0, index).split('\n').length

/**
 * Every declaration of a stylesheet: { line, where (the selector of the rule it is in, spaces collapsed), property (lower case), value }.
 * A rule inside @media, @supports or @layer reports its own selector; the declaration of an @page or @font-face reports the at-rule.
 */
export function cssDeclarations(source) {
  const text = blankComments(source)
  const found = []
  const open = [] // the preludes of the blocks that are open now
  let start = 0 // where the current statement began
  let depth = 0 // parentheses
  let quote = null
  const declare = (raw, at) => {
    const statement = raw.trim()
    const colon = statement.indexOf(':')
    if (!statement || statement.startsWith('@') || colon < 1 || open.length === 0) return
    const property = statement.slice(0, colon).trim().toLowerCase()
    if (!/^-{0,2}[a-z][a-z0-9-]*$/.test(property)) return
    const where = [...open].reverse().find((prelude) => !prelude.startsWith('@')) ?? open[open.length - 1]
    found.push({ line: lineOf(text, at + raw.indexOf(statement)), where, property, value: statement.slice(colon + 1).trim() })
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (depth > 0) continue
    else if (ch === '{') {
      open.push(text.slice(start, i).trim().replace(/\s+/g, ' '))
      start = i + 1
    } else if (ch === ';' || ch === '}') {
      declare(text.slice(start, i), start)
      if (ch === '}') open.pop()
      start = i + 1
    }
  }
  return found
}
