import type { PayoutRow } from './api'

export const PAYOUT_COLUMNS = ['place_id', 'amount_usdc', 'tx_url', 'paid_to'] as const
export const MAX_PAYOUT_ROWS = 1000

/** Excel prefixes a UTF-8 CSV with it, and it would otherwise be part of the first column's name. */
const BYTE_ORDER_MARK = 0xfeff

export type ParsedPayouts = { rows: PayoutRow[] } | { error: string }

/**
 * RFC 4180 as spreadsheets write it: a cell that starts with a quote may hold commas, line breaks and
 * doubled quotes. A quote anywhere else in a cell is an ordinary character, so one stray quote cannot
 * swallow the rows after it. `unclosed` is the line a quoted cell was opened on and never closed.
 */
function parseCells(text: string): { lines: string[][]; unclosed: number | null } {
  const lines: string[][] = []
  let line: string[] = []
  let cell = ''
  let quoted = false
  let opened = 0

  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"'
        index++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"' && cell === '') {
      quoted = true
      opened = lines.length + 1
    } else if (char === ',') {
      line.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++
      line.push(cell)
      lines.push(line)
      line = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (cell !== '' || line.length > 0) {
    line.push(cell)
    lines.push(line)
  }

  return { lines: lines.filter(cells => cells.some(value => value.trim() !== '')), unclosed: quoted ? opened : null }
}

/**
 * The payments CSV as rows for the service. Only the file's shape is judged here: whether a place,
 * an amount, a link or a wallet is acceptable is the service's preview to say, row by row. Columns
 * are found by name, in any order, and extra ones are ignored; `owner` is read when it is there.
 */
export function parsePayoutsCsv(text: string): ParsedPayouts {
  const { lines: all, unclosed } = parseCells(text.charCodeAt(0) === BYTE_ORDER_MARK ? text.slice(1) : text)
  if (unclosed !== null) {
    return { error: `A quoted cell opened on line ${unclosed} is never closed.` }
  }
  const [header, ...lines] = all
  if (!header) {
    return { error: 'The file is empty.' }
  }

  const names = header.map(name => name.trim().toLowerCase())
  const missing = PAYOUT_COLUMNS.filter(column => !names.includes(column))
  if (missing.length > 0) {
    return { error: `The header row is missing ${missing.join(', ')}. It needs ${PAYOUT_COLUMNS.join(', ')}.` }
  }
  if (lines.length === 0) {
    return { error: 'The file has a header and no rows.' }
  }
  if (lines.length > MAX_PAYOUT_ROWS) {
    return { error: `The file has ${lines.length} rows; an upload takes at most ${MAX_PAYOUT_ROWS}.` }
  }
  // An unquoted 1,000.00 is two cells, and would shift every value after it one column over.
  const wide = lines.findIndex(cells => cells.length > header.length)
  if (wide !== -1) {
    return {
      error: `Row ${wide + 1} has more cells than the header. Quote any value that contains a comma, like "1,000.00".`,
    }
  }

  const [placeId, amount, txUrl, paidTo] = PAYOUT_COLUMNS.map(column => names.indexOf(column))
  const owner = names.indexOf('owner')
  return {
    rows: lines.map(cells => ({
      place_id: (cells[placeId] ?? '').trim(),
      amount_usdc: (cells[amount] ?? '').trim(),
      tx_url: (cells[txUrl] ?? '').trim(),
      paid_to: (cells[paidTo] ?? '').trim(),
      ...(owner !== -1 && (cells[owner] ?? '').trim() !== '' && { owner: (cells[owner] ?? '').trim() }),
    })),
  }
}
