import type { AdminCreator, AdminCyclePlace } from './api'
import { isVerified } from './verification'

const COLUMNS: Array<[string, (creator: AdminCreator) => unknown]> = [
  ['address', creator => creator.address],
  ['first_name', creator => creator.first_name],
  ['last_name', creator => creator.last_name],
  ['email', creator => creator.email],
  ['email_verified_at', creator => creator.email_verified_at],
  ['status', creator => creator.status],
  ['enrolled_at', creator => creator.enrolled_at],
  ['terms_version', creator => creator.terms_version],
  ['payout_wallet', creator => creator.payout_wallet?.address],
  ['payout_wallet_updated_at', creator => creator.payout_wallet?.updated_at],
  ['verified', isVerified],
]

/**
 * Names and emails are typed by the creators themselves. A cell starting with `=`, `+`, `-` or `@`
 * is a formula to Excel and Sheets, so it is prefixed with an apostrophe, which they show as text.
 */
function cell(value: unknown): string {
  const text = String(value ?? '')
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${guarded.replace(/"/g, '""')}"`
}

export function creatorsToCsv(creators: AdminCreator[]): string {
  return [
    COLUMNS.map(([name]) => name).join(','),
    ...creators.map(creator => COLUMNS.map(([, read]) => cell(read(creator))).join(',')),
  ].join('\n')
}

const PLACE_COLUMNS: Array<[string, (place: AdminCyclePlace) => unknown]> = [
  ['place_id', place => place.place_id],
  ['title', place => place.title],
  ['world_name', place => place.world_name],
  ['base_position', place => place.base_position],
  ['owner', place => place.address],
  ['status', place => place.status],
  ['reasons', place => place.reasons.join(' ')],
  ['first_seen_at', place => place.first_seen_at],
  ['removed_at', place => place.removed_at],
]

/** A cycle's snapshot, one row per place and owning wallet. Titles are typed by creators, so cells are guarded too. */
export function cyclePlacesToCsv(cycleId: number, places: AdminCyclePlace[]): string {
  return [
    ['cycle_id', ...PLACE_COLUMNS.map(([name]) => name)].join(','),
    ...places.map(place => [cell(cycleId), ...PLACE_COLUMNS.map(([, read]) => cell(read(place)))].join(',')),
  ].join('\n')
}
