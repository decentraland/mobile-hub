import type { PayoutRow } from './api'

export const PAYOUT_COLUMNS = ['place_id', 'amount_usdc', 'tx_url', 'paid_to'] as const
export const MAX_PAYOUT_ROWS = 1000

/** Excel prefixes a UTF-8 CSV with it, and it would otherwise be part of the first column's name. */
const BYTE_ORDER_MARK = 0xfeff

export type ParsedPayouts = { rows: PayoutRow[] } | { error: string }

/** RFC 4180 as spreadsheets write it: quoted cells may hold commas, line breaks and doubled quotes. */
function parseCells(text: string): string[][] {
  const lines: string[][] = []
  let line: string[] = []
  let cell = ''
  let quoted = false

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
    } else if (char === '"') {
      quoted = true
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

  return lines.filter(cells => cells.some(value => value.trim() !== ''))
}

/**
 * The payments CSV as rows for the service. Only the file's shape is judged here: whether a place,
 * an amount, a link or a wallet is acceptable is the service's preview to say, row by row. Columns
 * are found by name, in any order, and extra ones are ignored.
 */
export function parsePayoutsCsv(text: string): ParsedPayouts {
  const [header, ...lines] = parseCells(text.charCodeAt(0) === BYTE_ORDER_MARK ? text.slice(1) : text)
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

  const [placeId, amount, txUrl, paidTo] = PAYOUT_COLUMNS.map(column => names.indexOf(column))
  return {
    rows: lines.map(cells => ({
      place_id: (cells[placeId] ?? '').trim(),
      amount_usdc: (cells[amount] ?? '').trim(),
      tx_url: (cells[txUrl] ?? '').trim(),
      paid_to: (cells[paidTo] ?? '').trim(),
    })),
  }
}
