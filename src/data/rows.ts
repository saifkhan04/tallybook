import type { SyncFields } from '../domain/model.ts';

/** The sync fields for a row this device creates or changes now. */
export const syncFields = (now: Date): SyncFields => ({
  ownerId: null,
  updatedAt: now.toISOString(),
  deletedAt: null,
});

/** True for a row that hasn't been deleted. */
export const live = <T extends { deletedAt: string | null }>(row: T) => row.deletedAt === null;
