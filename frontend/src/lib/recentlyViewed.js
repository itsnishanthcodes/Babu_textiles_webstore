// Products this shopper opened, newest first. Kept in this browser only.
const KEY = 'dss_recently_viewed';
const LIMIT = 12;

export function readRecentlyViewed() {
  try {
    const ids = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function recordRecentlyViewed(id) {
  if (!id) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...readRecentlyViewed().filter((x) => x !== id)].slice(0, LIMIT)));
  } catch {
    // storage full or blocked: the row simply doesn't appear
  }
}
