import { sha256 } from 'ethereum-cryptography/sha256'
import { bytesToHex, utf8ToBytes } from 'ethereum-cryptography/utils'
import { config } from '../../config'

// A source build can be pointed at a local creators-data; a release build never reads the variable.
export const API_BASE: string =
  (import.meta.env.DEV && import.meta.env.VITE_CREATOR_FUND_API_URL) || config.get('CREATOR_FUND_API_URL')

// creators-data has one deployment, on .zone, which the production hub uses; the dev hub sets no
// URL and never shows the tab, so the backoffice is run from one place.
export const CREATOR_FUND_ENABLED = API_BASE !== ''

const ROOT = `${API_BASE}/v3/creator-fund`
const ADMIN = `${ROOT}/admin`

/** `useAuthenticatedFetch`'s shape: the third argument is extra signed metadata. */
export type AuthenticatedFetch = (
  url: string,
  init?: RequestInit,
  metadata?: Record<string, unknown>
) => Promise<Response>

export type CycleStatus = 'upcoming' | 'running' | 'closed'

export interface Cycle {
  id: number
  start_at: string
  end_at: string
  pool_usdc: number | null
  payout_at: string | null
  leaderboard_published_at: string | null
  status: CycleStatus
}

export interface Terms {
  version: number
  title: string
  published_at: string
  content: string
}

export interface NewsItem {
  id: number
  title: string
  body: string
  published_at: string
}

export type CreatorStatus = 'active' | 'suspended'

export interface PayoutWallet {
  address: string
  updated_at: string
}

export interface AdminCreator {
  address: string
  first_name: string
  last_name: string
  email: string
  email_verified_at: string | null
  status: CreatorStatus
  enrolled_at: string
  terms_version: number | null
  payout_wallet: PayoutWallet | null
}

export interface AdminCyclePlace {
  place_id: string
  address: string
  status: 'in_program' | 'not_eligible' | 'replaced'
  reasons: string[]
  title: string | null
  world: boolean
  world_name: string | null
  base_position: string
  first_seen_at: string
  removed_at: string | null
}

export type PlaceExclusionReason = 'content_policy' | 'excluded'
export type CreatorExclusionReason = 'internal' | 'excluded'

export interface PlaceExclusion {
  place_id: string
  reason: PlaceExclusionReason
  note: string | null
  added_at: string
}

export interface CreatorExclusion {
  address: string
  reason: CreatorExclusionReason
  note: string | null
  added_at: string
}

export interface Exclusions {
  places: PlaceExclusion[]
  creators: CreatorExclusion[]
}

export type SweepResult =
  | { status: 'swept'; creators: number; failures: number; inserted: number; updated: number; removed: number }
  | { status: 'skipped'; reason: 'locked' | 'no_running_cycle' }

export interface CycleInput {
  start_at: string
  end_at: string
  pool_usdc: number | null
  payout_at: string | null
}

/** One row of the payments CSV. The amount stays a string so it never passes through a float. */
export interface PayoutRow {
  place_id: string
  /** The holder the row pays; only needed when several wallets held the place in the cycle. */
  owner?: string
  amount_usdc: string
  tx_url: string
  paid_to: string
}

export interface PayoutRowIssue {
  code: string
  message: string
}

/** A row as the service resolved it: `errors` refuse the whole upload, `warnings` do not. */
export interface PayoutPreviewRow extends PayoutRow {
  row: number
  title: string | null
  world: string | null
  base_position: string | null
  creator: { address: string; first_name: string; last_name: string } | null
  errors: PayoutRowIssue[]
  warnings: PayoutRowIssue[]
}

export interface PayoutPreview {
  cycle_id: number
  rows: PayoutPreviewRow[]
  new_rows: number
  error_rows: number
  total_usdc: number
  warnings: string[]
}

export interface PayoutUpload {
  upload_id: string
  inserted: number
  total_usdc: number
}

export interface AdminCyclePayout {
  place_id: string
  address: string
  first_name: string | null
  last_name: string | null
  title: string | null
  /** The world's name, or null for a Genesis City place. */
  world: string | null
  base_position: string
  payout: {
    amount_usdc: number
    tx_url: string
    paid_to: string
    upload_id: string
    uploaded_at: string
    uploaded_by: string
  } | null
}

export interface AdminCyclePayouts {
  cycle: Cycle
  paid_usdc: number
  places: AdminCyclePayout[]
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `HTTP ${response.status}`
    try {
      const body = (await response.json()) as { error?: string; message?: string }
      message = body.message ?? body.error ?? message
    } catch {
      // a body that is not JSON keeps the status line
    }
    throw new Error(message)
  }
  return (await response.json()) as T
}

async function readNoContent(response: Response): Promise<void> {
  if (!response.ok) {
    await readJson(response)
  }
}

/**
 * A write whose body is bound to the signature: the service recomputes the body's sha256 and refuses
 * a signature whose `hashPayload` does not match it. `Uint8Array.from` keeps the bytes in this realm,
 * which the hash checks; jsdom's `TextEncoder` hands out another realm's.
 */
function hashPayload(raw: string): string {
  return bytesToHex(sha256(Uint8Array.from(utf8ToBytes(raw))))
}

function sendJson<T>(
  authenticatedFetch: AuthenticatedFetch,
  method: 'PUT' | 'POST',
  url: string,
  body: unknown
): Promise<T> {
  const raw = JSON.stringify(body)
  return authenticatedFetch(
    url,
    { method, headers: { 'Content-Type': 'application/json' }, body: raw },
    { hashPayload: hashPayload(raw) }
  ).then(response => readJson<T>(response))
}

function putJson<T>(authenticatedFetch: AuthenticatedFetch, url: string, body: unknown): Promise<T> {
  return sendJson<T>(authenticatedFetch, 'PUT', url, body)
}

function putNoContent(authenticatedFetch: AuthenticatedFetch, url: string, body: unknown): Promise<void> {
  const raw = JSON.stringify(body)
  return authenticatedFetch(
    url,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: raw },
    { hashPayload: hashPayload(raw) }
  ).then(readNoContent)
}

function del(authenticatedFetch: AuthenticatedFetch, url: string): Promise<void> {
  return authenticatedFetch(url, { method: 'DELETE' }).then(readNoContent)
}

/** The gate: 200 for a wallet in the service's admin list, 403 for anyone else. */
export async function isAdmin(authenticatedFetch: AuthenticatedFetch): Promise<boolean> {
  const response = await authenticatedFetch(`${ADMIN}/me`)
  return response.ok
}

export const getCycles = (): Promise<Cycle[]> =>
  fetch(`${ROOT}/cycles`)
    .then(response => readJson<{ cycles: Cycle[] }>(response))
    .then(body => body.cycles)

/** Null until any terms are published. */
export const getTerms = (): Promise<Terms | null> =>
  fetch(`${ROOT}/terms`).then(response => (response.status === 404 ? null : readJson<Terms>(response)))

export const getNews = (): Promise<NewsItem[]> =>
  fetch(`${ROOT}/news`)
    .then(response => readJson<{ news: NewsItem[] }>(response))
    .then(body => body.news)

export const getCreators = (authenticatedFetch: AuthenticatedFetch): Promise<AdminCreator[]> =>
  authenticatedFetch(`${ADMIN}/creators`)
    .then(response => readJson<{ creators: AdminCreator[] }>(response))
    .then(body => body.creators)

export const getExclusions = (authenticatedFetch: AuthenticatedFetch): Promise<Exclusions> =>
  authenticatedFetch(`${ADMIN}/exclusions`).then(response => readJson<Exclusions>(response))

export const getCyclePlaces = (authenticatedFetch: AuthenticatedFetch, cycleId: number): Promise<AdminCyclePlace[]> =>
  authenticatedFetch(`${ADMIN}/cycles/${cycleId}/places`)
    .then(response => readJson<{ places: AdminCyclePlace[] }>(response))
    .then(body => body.places)

export const putCycle = (authenticatedFetch: AuthenticatedFetch, id: number, input: CycleInput): Promise<Cycle> =>
  putJson<Cycle>(authenticatedFetch, `${ADMIN}/cycles/${id}`, input)

export const publishTerms = (
  authenticatedFetch: AuthenticatedFetch,
  version: number,
  input: { title: string; content: string }
): Promise<Terms> => putJson<Terms>(authenticatedFetch, `${ADMIN}/terms/${version}`, input)

export const putNews = (
  authenticatedFetch: AuthenticatedFetch,
  id: number,
  input: { title: string; body: string }
): Promise<NewsItem> => putJson<NewsItem>(authenticatedFetch, `${ADMIN}/news/${id}`, input)

export const deleteNews = (authenticatedFetch: AuthenticatedFetch, id: number): Promise<void> =>
  del(authenticatedFetch, `${ADMIN}/news/${id}`)

export const setCreatorStatus = (
  authenticatedFetch: AuthenticatedFetch,
  address: string,
  status: CreatorStatus
): Promise<AdminCreator> =>
  putJson<AdminCreator>(authenticatedFetch, `${ADMIN}/creators/${address.toLowerCase()}`, { status })

export const excludePlace = (
  authenticatedFetch: AuthenticatedFetch,
  placeId: string,
  input: { reason: PlaceExclusionReason; note: string | null }
): Promise<void> => putNoContent(authenticatedFetch, `${ADMIN}/exclusions/places/${encodeURIComponent(placeId)}`, input)

export const includePlace = (authenticatedFetch: AuthenticatedFetch, placeId: string): Promise<void> =>
  del(authenticatedFetch, `${ADMIN}/exclusions/places/${encodeURIComponent(placeId)}`)

export const excludeCreator = (
  authenticatedFetch: AuthenticatedFetch,
  address: string,
  input: { reason: CreatorExclusionReason; note: string | null }
): Promise<void> => putNoContent(authenticatedFetch, `${ADMIN}/exclusions/creators/${address.toLowerCase()}`, input)

export const includeCreator = (authenticatedFetch: AuthenticatedFetch, address: string): Promise<void> =>
  del(authenticatedFetch, `${ADMIN}/exclusions/creators/${address.toLowerCase()}`)

export const runSweep = (authenticatedFetch: AuthenticatedFetch): Promise<SweepResult> =>
  authenticatedFetch(`${ADMIN}/sweep`, { method: 'PUT' }).then(response => readJson<SweepResult>(response))

export const getCyclePayouts = (authenticatedFetch: AuthenticatedFetch, cycleId: number): Promise<AdminCyclePayouts> =>
  authenticatedFetch(`${ADMIN}/cycles/${cycleId}/payouts`).then(response => readJson<AdminCyclePayouts>(response))

/** Resolves the rows against the cycle's snapshot. Writes nothing. */
export const previewPayouts = (
  authenticatedFetch: AuthenticatedFetch,
  cycleId: number,
  rows: PayoutRow[]
): Promise<PayoutPreview> =>
  sendJson<PayoutPreview>(authenticatedFetch, 'POST', `${ADMIN}/cycles/${cycleId}/payouts/preview`, { rows })

export type RecordOutcome = { recorded: true; upload: PayoutUpload } | { recorded: false; preview: PayoutPreview }

/**
 * Records every row or none. A cycle takes one upload: a second one is refused until the first is
 * removed. Rows the service refuses at this point, because something changed since the preview, come
 * back as its own preview, so the reasons can be shown instead of a bare refusal.
 */
export async function recordPayouts(
  authenticatedFetch: AuthenticatedFetch,
  cycleId: number,
  rows: PayoutRow[]
): Promise<RecordOutcome> {
  const raw = JSON.stringify({ rows })
  const response = await authenticatedFetch(
    `${ADMIN}/cycles/${cycleId}/payouts`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw },
    { hashPayload: hashPayload(raw) }
  )
  if (response.status === 409) {
    const body = (await response.json()) as { error?: string; message?: string; preview?: PayoutPreview }
    if (body.preview) {
      return { recorded: false, preview: body.preview }
    }
    throw new Error(body.message ?? body.error ?? 'HTTP 409')
  }

  return { recorded: true, upload: await readJson<PayoutUpload>(response) }
}

export const removePayoutUpload = (
  authenticatedFetch: AuthenticatedFetch,
  cycleId: number,
  uploadId: string
): Promise<void> => del(authenticatedFetch, `${ADMIN}/cycles/${cycleId}/payouts/uploads/${uploadId}`)

export const setLeaderboardPublished = (
  authenticatedFetch: AuthenticatedFetch,
  cycleId: number,
  published: boolean
): Promise<Cycle> => putJson<Cycle>(authenticatedFetch, `${ADMIN}/cycles/${cycleId}/leaderboard`, { published })
