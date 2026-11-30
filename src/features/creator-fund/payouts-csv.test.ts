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
