import type { Rec } from './types'

/** A record on this device. Dirty until the server has it. */
export type Local = Rec & { dirty?: boolean }

/** Later than any earlier edit of the same record, even when this device's clock runs behind. */
export const stamp = (prev: Rec | undefined, now: number) => Math.max(now, (prev?.updatedAt ?? 0) + 1)

/** What to keep when the server sends a record this device may have changed meanwhile. */
export const merge = (mine: Local | undefined, theirs: Rec): Local => (mine?.dirty && mine.updatedAt >= theirs.updatedAt ? mine : theirs)
