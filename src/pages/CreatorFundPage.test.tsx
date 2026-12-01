import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CreatorFundPage } from './CreatorFundPage'
import * as api from '../features/creator-fund/api'
import { useAuthenticatedFetch } from '../hooks/useAuthenticatedFetch'

vi.mock('../features/creator-fund/api')
vi.mock('../hooks/useAuthenticatedFetch', () => ({ useAuthenticatedFetch: vi.fn() }))

const authenticatedFetch = vi.fn()

const RUNNING: api.Cycle = {
  id: 2,
  start_at: '2026-11-01T00:00:00.000Z',
  end_at: '2026-11-15T00:00:00.000Z',
  pool_usdc: 10000,
  payout_at: null,
  leaderboard_published_at: null,
  status: 'running',
}

const ADA: api.AdminCreator = {
  address: '0x1ea71fa41e7fe758c147eaaaf6a1b3cb0200acec',
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  email_verified_at: null,
  status: 'active',
  enrolled_at: '2026-11-02T10:00:00.000Z',
  terms_version: 1,
  payout_wallet: null,
}

describe('CreatorFundPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useAuthenticatedFetch).mockReturnValue(authenticatedFetch)
    vi.mocked(api.getCycles).mockResolvedValue([RUNNING])
    vi.mocked(api.getTerms).mockResolvedValue({ version: 1, title: 'Beta terms', published_at: RUNNING.start_at, content: '# Terms' })
    vi.mocked(api.getNews).mockResolvedValue([])
    vi.mocked(api.getCreators).mockResolvedValue([ADA])
    vi.mocked(api.getExclusions).mockResolvedValue({ places: [], creators: [] })
    vi.mocked(api.getCyclePlaces).mockResolvedValue([])
  })

  it('shows the cycles, the current terms and the enrolled creators the service answers', async () => {
    render(<CreatorFundPage />)

    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
    expect(screen.getByText('running')).toBeTruthy()
    expect(screen.getByText(/Beta terms/)).toBeTruthy()
    expect(api.getCreators).toHaveBeenCalledWith(authenticatedFetch)
  })

  it('marks a creator verified only once the email is confirmed and a payout wallet is set', async () => {
    const paid = { address: '0x52908400098527886E0F7030069857D2E4169EE7', updated_at: '2026-11-20T09:00:00.000Z' }
    vi.mocked(api.getCreators).mockResolvedValue([
      ADA,
      { ...ADA, address: '0x2222222222222222222222222222222222222222', first_name: 'Grace', email_verified_at: paid.updated_at },
      { ...ADA, address: '0x3333333333333333333333333333333333333333', first_name: 'Joan', email_verified_at: paid.updated_at, payout_wallet: paid },
    ])
    render(<CreatorFundPage />)

    const row = async (name: string) => within((await screen.findByText(name)).closest('tr')!)
    expect((await row('Ada Lovelace')).queryByRole('img', { name: 'Verified' })).toBeNull()
    expect((await row('Ada Lovelace')).getByText('not confirmed')).toBeTruthy()
    expect((await row('Grace Lovelace')).queryByRole('img', { name: 'Verified' })).toBeNull()
    expect((await row('Grace Lovelace')).getByText('no payout wallet')).toBeTruthy()
    expect((await row('Joan Lovelace')).getByRole('img', { name: 'Verified' })).toBeTruthy()
    expect((await row('Joan Lovelace')).getByText(/pays to 0x5290/)).toBeTruthy()
  })

  it('suspends a creator only after the confirm dialog, then reloads', async () => {
    vi.mocked(api.setCreatorStatus).mockResolvedValue({ ...ADA, status: 'suspended' })
    render(<CreatorFundPage />)

    await userEvent.click(await screen.findByRole('button', { name: `Suspend ${ADA.address}` }))
    expect(api.setCreatorStatus).not.toHaveBeenCalled()

    const dialog = screen.getByRole('dialog', { name: 'Suspend creator' })
    expect(within(dialog).getByText('suspended')).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }))

    await waitFor(() => expect(api.setCreatorStatus).toHaveBeenCalledWith(authenticatedFetch, ADA.address, 'suspended'))
    await waitFor(() => expect(api.getCreators).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Creator suspended')
  })

  it('does nothing when the dialog is cancelled', async () => {
    render(<CreatorFundPage />)

    await userEvent.click(await screen.findByRole('button', { name: `Suspend ${ADA.address}` }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.setCreatorStatus).not.toHaveBeenCalled()
  })

  it('keeps the dialog open with the service message when the write is refused', async () => {
    vi.mocked(api.setCreatorStatus).mockRejectedValue(new Error('0x… is not enrolled'))
    render(<CreatorFundPage />)

    await userEvent.click(await screen.findByRole('button', { name: `Suspend ${ADA.address}` }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Suspend' }))

    expect(await within(screen.getByRole('dialog')).findByText('0x… is not enrolled')).toBeTruthy()
  })

  it('publishes the next terms version and warns that creators must re-accept', async () => {
    vi.mocked(api.publishTerms).mockResolvedValue({ version: 2, title: 'v2', published_at: RUNNING.start_at, content: 'x' })
    render(<CreatorFundPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Publish version 2' }))

    // The editor starts from the current version, so the fields are cleared before typing.
    const title = screen.getByLabelText('Terms title')
    expect(title).toHaveProperty('value', 'Beta terms')
    await userEvent.clear(title)
    await userEvent.type(title, 'v2')
    const content = screen.getByLabelText('Terms content')
    await userEvent.clear(content)
    await userEvent.type(content, 'New text')
    await userEvent.click(screen.getByRole('button', { name: 'Review' }))

    const dialog = screen.getByRole('dialog', { name: 'Publish terms version 2' })
    expect(within(dialog).getByText(/terms outdated/)).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))

    await waitFor(() =>
      expect(api.publishTerms).toHaveBeenCalledWith(authenticatedFetch, 2, { title: 'v2', content: 'New text' })
    )
  })

  it('refuses to review a cycle whose end is not after its start, and sends nothing', async () => {
    render(<CreatorFundPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'New cycle' }))
    await userEvent.type(screen.getByLabelText('Cycle start'), '2026-12-01T00:00')
    await userEvent.type(screen.getByLabelText('Cycle end'), '2026-12-01T00:00')
    await userEvent.click(screen.getByRole('button', { name: 'Review' }))

    expect(screen.getByText('Must be after the start')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Create cycle 3' })).toBeNull()
    expect(api.putCycle).not.toHaveBeenCalled()
  })

  describe('with a closed cycle to pay', () => {
    const CLOSED: api.Cycle = { ...RUNNING, id: 1, start_at: '2026-10-01T00:00:00.000Z', end_at: '2026-10-15T00:00:00.000Z', status: 'closed' }
    const ROW: api.PayoutRow = { place_id: 'arcade', amount_usdc: '212.40', tx_url: 'https://polygonscan.com/tx/0xabc', paid_to: '0xAAA' }
    const RESOLVED: api.PayoutPreviewRow = {
      ...ROW,
      row: 1,
      title: 'Neon Arcade',
      world: null,
      base_position: '52,-18',
      creator: { address: ADA.address, first_name: 'Ada', last_name: 'Lovelace' },
      errors: [],
      warnings: [],
    }
    const preview = (rows: api.PayoutPreviewRow[]): api.PayoutPreview => {
      const refused = rows.filter(row => row.errors.length > 0).length
      return {
        cycle_id: 1,
        rows,
        new_rows: rows.length - refused,
        error_rows: refused,
        total_usdc: 212.4,
        warnings: [],
      }
    }
    const upload = async (csv: string) =>
      userEvent.upload(await screen.findByLabelText('Payments CSV'), new File([csv], 'payments.csv', { type: 'text/csv' }))

    beforeEach(() => {
      vi.mocked(api.getCycles).mockResolvedValue([CLOSED, { ...RUNNING, id: 2 }])
      vi.mocked(api.getCyclePayouts).mockResolvedValue({ cycle: CLOSED, paid_usdc: 0, places: [] })
    })

    it('records an uploaded CSV only from its preview, then reloads the cycle', async () => {
      vi.mocked(api.previewPayouts).mockResolvedValue(preview([RESOLVED]))
      vi.mocked(api.recordPayouts).mockResolvedValue({ recorded: true, upload: { upload_id: 'u', inserted: 1, total_usdc: 212.4 } })
      render(<CreatorFundPage />)

      await upload(`place_id,amount_usdc,tx_url,paid_to\n${ROW.place_id},${ROW.amount_usdc},${ROW.tx_url},${ROW.paid_to}\n`)

      const dialog = await screen.findByRole('dialog', { name: 'Payments for cycle 1' })
      expect(api.previewPayouts).toHaveBeenCalledWith(authenticatedFetch, 1, [ROW])
      expect(within(dialog).getByText('Neon Arcade')).toBeTruthy()
      expect(api.recordPayouts).not.toHaveBeenCalled()

      await userEvent.click(within(dialog).getByRole('button', { name: 'Record 1 payment' }))

      expect(api.recordPayouts).toHaveBeenCalledWith(authenticatedFetch, 1, [ROW])
      expect(await screen.findByRole('status')).toHaveProperty('textContent', '1 payment recorded for cycle 1')
      await waitFor(() => expect(api.getCyclePayouts).toHaveBeenCalledTimes(2))
    })

    it('shows why a row is refused and will not record the file', async () => {
      const refused = { ...RESOLVED, title: null, creator: null, errors: [{ code: 'place_not_found', message: 'Place not found. Check the id.' }] }
      vi.mocked(api.previewPayouts).mockResolvedValue(preview([refused]))
      render(<CreatorFundPage />)

      await upload(`place_id,amount_usdc,tx_url,paid_to\nnowhere,5,${ROW.tx_url},${ROW.paid_to}\n`)

      const dialog = await screen.findByRole('dialog', { name: 'Payments for cycle 1' })
      expect(within(dialog).getByText('Place not found. Check the id.')).toBeTruthy()
      expect(within(dialog).getByRole('alert').textContent).toMatch(/1 of 1 rows cannot be recorded/)
      expect(within(dialog).getByRole('button', { name: 'Record payments' })).toHaveProperty('disabled', true)
    })

    it('keeps an upload on the cycle it was previewed against: the picker is locked while it reads', async () => {
      const OLDER: api.Cycle = { ...CLOSED, id: 3, start_at: '2026-09-01T00:00:00.000Z', end_at: '2026-09-15T00:00:00.000Z' }
      vi.mocked(api.getCycles).mockResolvedValue([OLDER, CLOSED])
      let answer: (preview: api.PayoutPreview) => void = () => undefined
      vi.mocked(api.previewPayouts).mockReturnValue(new Promise(resolve => (answer = resolve)))
      vi.mocked(api.recordPayouts).mockResolvedValue({ recorded: true, upload: { upload_id: 'u', inserted: 1, total_usdc: 212.4 } })
      render(<CreatorFundPage />)

      await upload(`place_id,amount_usdc,tx_url,paid_to\n${ROW.place_id},${ROW.amount_usdc},${ROW.tx_url},${ROW.paid_to}\n`)
      const picker = screen.getByLabelText('Payouts cycle')
      await waitFor(() => expect(picker).toHaveProperty('disabled', true))

      answer(preview([RESOLVED]))
      const dialog = await screen.findByRole('dialog', { name: 'Payments for cycle 1' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Record 1 payment' }))

      expect(api.recordPayouts).toHaveBeenCalledWith(authenticatedFetch, 1, [ROW])
    })

    it('shows the reasons when the service refuses the rows at Record, instead of a bare refusal', async () => {
      const refused = { ...RESOLVED, errors: [{ code: 'creator_suspended', message: 'The creator is suspended and cannot be paid.' }] }
      vi.mocked(api.previewPayouts).mockResolvedValue(preview([RESOLVED]))
      vi.mocked(api.recordPayouts).mockResolvedValue({ recorded: false, preview: preview([refused]) })
      render(<CreatorFundPage />)

      await upload(`place_id,amount_usdc,tx_url,paid_to\n${ROW.place_id},${ROW.amount_usdc},${ROW.tx_url},${ROW.paid_to}\n`)
      const dialog = await screen.findByRole('dialog', { name: 'Payments for cycle 1' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Record 1 payment' }))

      expect(await within(dialog).findByText('The creator is suspended and cannot be paid.')).toBeTruthy()
      expect(within(dialog).getByRole('button', { name: 'Record payments' })).toHaveProperty('disabled', true)
      expect(api.getCyclePayouts).toHaveBeenCalledTimes(1)
    })

    describe('once the cycle is paid', () => {
      const PAID: api.AdminCyclePayout = {
        place_id: 'arcade',
        address: ADA.address,
        first_name: 'Ada',
        last_name: 'Lovelace',
        title: 'Neon Arcade',
        world: null,
        base_position: '52,-18',
        payout: { amount_usdc: 212.4, tx_url: ROW.tx_url, paid_to: ROW.paid_to, upload_id: 'upload-1', uploaded_at: CLOSED.end_at, uploaded_by: ADA.address },
      }

      beforeEach(() => {
        vi.mocked(api.getCyclePayouts).mockResolvedValue({ cycle: CLOSED, paid_usdc: 212.4, places: [PAID] })
      })

      it('removes its upload only after the confirm dialog', async () => {
        vi.mocked(api.removePayoutUpload).mockResolvedValue(undefined)
        render(<CreatorFundPage />)

        await userEvent.click(await screen.findByRole('button', { name: /^Remove upload of/ }))
        expect(api.removePayoutUpload).not.toHaveBeenCalled()

        await userEvent.click(within(screen.getByRole('dialog', { name: 'Remove upload' })).getByRole('button', { name: 'Remove payments' }))

        expect(api.removePayoutUpload).toHaveBeenCalledWith(authenticatedFetch, 1, 'upload-1')
      })

      it('publishes the leaderboard after warning that the amounts become public', async () => {
        vi.mocked(api.setLeaderboardPublished).mockResolvedValue(CLOSED)
        render(<CreatorFundPage />)

        await userEvent.click(await screen.findByRole('button', { name: 'Publish leaderboard' }))
        const dialog = screen.getByRole('dialog', { name: 'Publish the leaderboard of cycle 1' })
        expect(within(dialog).getByText(/what each earned/)).toBeTruthy()

        await userEvent.click(within(dialog).getByRole('button', { name: 'Publish leaderboard' }))

        expect(api.setLeaderboardPublished).toHaveBeenCalledWith(authenticatedFetch, 1, true)
      })
    })

    it('offers no upload for a cycle that already has its payments', async () => {
      const paid: api.AdminCyclePayout = {
        place_id: 'arcade',
        address: ADA.address,
        first_name: 'Ada',
        last_name: 'Lovelace',
        title: 'Neon Arcade',
        world: null,
        base_position: '52,-18',
        payout: { amount_usdc: 212.4, tx_url: ROW.tx_url, paid_to: ROW.paid_to, upload_id: 'u', uploaded_at: CLOSED.end_at, uploaded_by: ADA.address },
      }
      vi.mocked(api.getCyclePayouts).mockResolvedValue({ cycle: CLOSED, paid_usdc: 212.4, places: [paid] })
      render(<CreatorFundPage />)

      expect(await screen.findByText(/remove this upload first/)).toBeTruthy()
      expect(screen.queryByLabelText('Payments CSV')).toBeNull()
    })

    it('refuses a file without the columns before asking the service', async () => {
      render(<CreatorFundPage />)

      await upload('scene,amount\narcade,5\n')

      expect((await screen.findByRole('alert')).textContent).toMatch(/missing place_id, amount_usdc, tx_url, paid_to/)
      expect(api.previewPayouts).not.toHaveBeenCalled()
    })
  })

  it('folds a section to its header and keeps it folded on the next visit', async () => {
    localStorage.clear()
    const { unmount } = render(<CreatorFundPage />)
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: /^Creators \(1\)/ }))

    expect(screen.queryByText('Ada Lovelace')).toBeNull()
    expect(screen.getByText('running')).toBeTruthy()

    unmount()
    render(<CreatorFundPage />)

    const creators = await screen.findByRole('button', { name: /^Creators \(1\)/ })
    expect(creators.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Ada Lovelace')).toBeNull()

    await userEvent.click(creators)
    expect(screen.getByText('Ada Lovelace')).toBeTruthy()
    localStorage.clear()
  })

  it('shows the load error with a Retry that refetches', async () => {
    vi.mocked(api.getCreators).mockRejectedValueOnce(new Error('Forbidden'))
    render(<CreatorFundPage />)

    await screen.findByText('Forbidden')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
  })
})
