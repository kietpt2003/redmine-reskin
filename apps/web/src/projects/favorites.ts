// Kept on this device, separately for each Redmine account.
const key = (userId: number) => `estuary.favoriteProjects.v1.${userId}`;

export function readFavorites(userId: number): number[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? '[]');
    return Array.isArray(stored)
      ? [...new Set(stored.filter((id): id is number => Number.isSafeInteger(id) && id > 0))]
      : [];
  } catch {
    return [];
  }
}

/** Reads the stored list again first, so another open tab's changes are kept. Throws if storage is unavailable. */
export function toggleFavorite(userId: number, projectId: number): number[] {
  const current = readFavorites(userId);
  const next = current.includes(projectId)
    ? current.filter((id) => id !== projectId)
    : [...current, projectId];
  localStorage.setItem(key(userId), JSON.stringify(next));
  return next;
}
