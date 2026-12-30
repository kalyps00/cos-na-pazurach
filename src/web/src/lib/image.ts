/**
 * Kompresuje wybrane zdjęcie z telefonu/dysku po stronie przeglądarki
 * do lekkiego JPEG (maks. 640px, ~25–55 KB), gotowego do zapisu w D1.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 640,
  quality = 0.8,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Wybierz plik graficzny (JPG, PNG lub WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nie udało się wczytać wybranego zdjęcia.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Brak wsparcia dla przetwarzania obrazu w tej przeglądarce.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 240_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    if (dataUrl.length > 255_000) {
      throw new Error('Zdjęcie jest nadal zbyt duże po kompresji — wybierz mniejszy plik.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
