import { describe, it, expect } from 'vitest'
import { parsePayoutsCsv } from './payouts-csv'

const TX = 'https://polygonscan.com/tx/0xabc'

describe('parsePayoutsCsv', () => {
  it('reads the four columns by name, in any order, and ignores the rest', () => {
    const csv = `title,paid_to,AMOUNT_USDC,place_id,tx_url\nNeon Arcade,0xAAA,212.40,arcade,${TX}\n`

    expect(parsePayoutsCsv(csv)).toEqual({
      rows: [{ place_id: 'arcade', amount_usdc: '212.40', tx_url: TX, paid_to: '0xAAA' }],
    })
  })

  it('reads what a spreadsheet exports: a byte-order mark, CRLF, quoted cells and blank lines', () => {
    const csv = `${String.fromCharCode(0xfeff)}place_id,amount_usdc,tx_url,paid_to,note\r\n"arcade","1,5",${TX},0xAAA,"said ""hi""\nagain"\r\n\r\nplaza,2,${TX},0xBBB,\r\n`

    expect(parsePayoutsCsv(csv)).toEqual({
      rows: [
        { place_id: 'arcade', amount_usdc: '1,5', tx_url: TX, paid_to: '0xAAA' },
        { place_id: 'plaza', amount_usdc: '2', tx_url: TX, paid_to: '0xBBB' },
      ],
    })
  })

  it('keeps a short row, with its missing cells empty, for the preview to refuse', () => {
    expect(parsePayoutsCsv('place_id,amount_usdc,tx_url,paid_to\narcade,5')).toEqual({
      rows: [{ place_id: 'arcade', amount_usdc: '5', tx_url: '', paid_to: '' }],
    })
  })

  it('reads the holder a row pays when the file has an owner column, and leaves it out otherwise', () => {
    expect(parsePayoutsCsv(`place_id,owner,amount_usdc,tx_url,paid_to\narcade,0xOWNER,5,${TX},0xAAA\nplaza,,6,${TX},0xBBB`)).toEqual({
      rows: [
        { place_id: 'arcade', owner: '0xOWNER', amount_usdc: '5', tx_url: TX, paid_to: '0xAAA' },
        { place_id: 'plaza', amount_usdc: '6', tx_url: TX, paid_to: '0xBBB' },
      ],
    })
  })

  it('keeps a quote inside an unquoted cell as text, so it cannot swallow the rows after it', () => {
    const parsed = parsePayoutsCsv(`place_id,amount_usdc,tx_url,paid_to,note\narcade,5,${TX},0xAAA,6" wide\nplaza,6,${TX},0xBBB,`)

    expect(parsed).toEqual({
      rows: [
        { place_id: 'arcade', amount_usdc: '5', tx_url: TX, paid_to: '0xAAA' },
        { place_id: 'plaza', amount_usdc: '6', tx_url: TX, paid_to: '0xBBB' },
      ],
    })
  })

  it('refuses a quoted cell that is never closed, and a row with more cells than the header', () => {
    expect(parsePayoutsCsv(`place_id,amount_usdc,tx_url,paid_to\narcade,"5,${TX},0xAAA\nplaza,6,${TX},0xBBB`)).toEqual({
      error: 'A quoted cell opened on line 2 is never closed.',
    })
    expect(parsePayoutsCsv(`place_id,amount_usdc,tx_url,paid_to\narcade,1,000.00,${TX},0xAAA`)).toEqual({
      error: expect.stringContaining('Row 1 has more cells than the header'),
    })
  })

  it('names what is wrong with a file it cannot use', () => {
    expect(parsePayoutsCsv('')).toEqual({ error: 'The file is empty.' })
    expect(parsePayoutsCsv('place_id,amount\narcade,5')).toEqual({
      error: expect.stringContaining('missing amount_usdc, tx_url, paid_to'),
    })
    expect(parsePayoutsCsv('place_id,amount_usdc,tx_url,paid_to\n')).toEqual({ error: 'The file has a header and no rows.' })
    expect(parsePayoutsCsv(`place_id,amount_usdc,tx_url,paid_to\n${'a,1,x,y\n'.repeat(1001)}`)).toEqual({
      error: expect.stringContaining('1001 rows'),
    })
  })
})
