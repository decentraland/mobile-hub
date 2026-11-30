import { describe, it, expect } from 'vitest'
import { creatorsToCsv, cyclePlacesToCsv } from './csv'
import type { AdminCreator, AdminCyclePlace } from './api'

const CREATOR: AdminCreator = {
  address: '0x1ea71fa41e7fe758c147eaaaf6a1b3cb0200acec',
  first_name: '=HYPERLINK("https://evil.example","Ada")',
  last_name: 'O"Hara',
  email: '+ada@example.com',
  email_verified_at: null,
  status: 'active',
  enrolled_at: '2026-11-02T10:00:00.000Z',
  terms_version: 1,
  payout_wallet: { address: '0x52908400098527886E0F7030069857D2E4169EE7', updated_at: '2026-11-20T09:00:00.000Z' },
}

describe('creatorsToCsv', () => {
  it('neutralises formula-looking cells and escapes quotes, since creators type their own names', () => {
    const [header, row] = creatorsToCsv([CREATOR]).split('\n')

    expect(header).toBe('address,first_name,last_name,email,email_verified_at,status,enrolled_at,terms_version,payout_wallet,payout_wallet_updated_at,verified')
    expect(row).toBe(
      `"0x1ea71fa41e7fe758c147eaaaf6a1b3cb0200acec","'=HYPERLINK(""https://evil.example"",""Ada"")","O""Hara","'+ada@example.com","","active","2026-11-02T10:00:00.000Z","1","0x52908400098527886E0F7030069857D2E4169EE7","2026-11-20T09:00:00.000Z","false"`
    )
  })
})

describe('cyclePlacesToCsv', () => {
  it('writes one row per place with its cycle, and guards the title a creator typed', () => {
    const place: AdminCyclePlace = {
      place_id: 'p-1',
      address: '0x1ea71fa41e7fe758c147eaaaf6a1b3cb0200acec',
      status: 'not_eligible',
      reasons: ['terms_outdated', 'excluded'],
      title: '=cmd',
      world: true,
      world_name: 'mine.dcl.eth',
      base_position: '0,0',
      first_seen_at: '2026-11-02T10:00:00.000Z',
      removed_at: null,
    }

    expect(cyclePlacesToCsv(3, [place]).split('\n')).toEqual([
      'cycle_id,place_id,title,world_name,base_position,owner,status,reasons,first_seen_at,removed_at',
      `"3","p-1","'=cmd","mine.dcl.eth","0,0","0x1ea71fa41e7fe758c147eaaaf6a1b3cb0200acec","not_eligible","terms_outdated excluded","2026-11-02T10:00:00.000Z",""`,
    ])
  })
})
