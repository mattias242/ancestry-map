// How exact is a GEDCOM date? A date becomes the first and last day it can mean.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DAY = 86400000
export const YEAR = 365.25
/** "About" in a family tree is often counted from an age in a church book. */
const ABOUT = 5 * YEAR
const ABOUT_WORDS = /\b(?:ABT|EST|CAL|CA|CIRCA|UNGEFÄR|OMKRING)\b/i

const dayNumber = (year, month, day) => {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  return date.getTime() / DAY
}

/** {day, month, year} for the first date in the text. */
function parts (text) {
  const m = /(?:(\d{1,2})\s+)?(?:([A-Z]{3})[A-Z]*\s+)?\b(\d{3,4})\b/i.exec(text)
  if (!m) return null
  const month = MONTHS.indexOf(m[2]?.toUpperCase())
  return { day: month >= 0 && m[1] ? Number(m[1]) : null, month: month >= 0 ? month : null, year: Number(m[3]) }
}

function single (text) {
  const p = parts(text)
  if (!p || p.year < 1000) return null
  const { day, month, year } = p
  const about = ABOUT_WORDS.test(text) ? ABOUT : 0
  const from = dayNumber(year, month ?? 0, day ?? 1)
  const to = day ? from : month === null ? dayNumber(year, 11, 31) : dayNumber(year, month + 1, 0)
  return { from: from - about, to: to + about }
}

/** "184" for 1840-something: trees with real dates before the year 1000 are rare. */
export const lacksDigit = text => { const p = parts(text); return p !== null && p.year < 1000 }

/** {from, to} in days, or null when the text holds no usable year. */
export function span (text) {
  const between = /^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/i.exec(text)
  if (between) {
    const [a, b] = [single(between[1]), single(between[2])]
    return a && b ? { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) } : a ?? b
  }
  const found = single(text)
  if (!found) return null
  if (/^(?:BEF|TO)\b/i.test(text)) return { from: -Infinity, to: found.to }
  if (/^(?:AFT|FROM)\b/i.test(text)) return { from: found.from, to: Infinity }
  return found
}

/** Is there such a day? Sweden did have a 30 February, in 1712. */
export function exists (text) {
  const p = parts(text)
  if (!p || p.day === null) return true
  if (p.year === 1712 && p.month === 1 && p.day === 30) return true
  return p.day >= 1 && p.day <= new Date(Date.UTC(2000 + p.year % 400, p.month + 1, 0)).getUTCDate()
}
