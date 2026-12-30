export const MAX_INSPO_IMAGES = 4;

/**
 * Parsuje kolumnę `inspo_image_url` z bazy D1, obsługując zarówno
 * nowy format (tablica JSON z wieloma zdjęciami), jak i pojedynczy URL/data-URI.
 */
export function parseInspoImages(raw: string | null | undefined): string[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
          .slice(0, MAX_INSPO_IMAGES);
      }
    } catch {
      return [];
    }
  }
  return [trimmed];
}

export function serializeInspoImages(images: string[]): string {
  const clean = images.map((s) => s.trim()).filter(Boolean).slice(0, MAX_INSPO_IMAGES);
  if (clean.length === 0) return '';
  return JSON.stringify(clean);
}
