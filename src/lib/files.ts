// Cloud Storage helpers: shrink phone photos before they go up (data bundles are
// precious), upload with progress, and fetch a file's address to show or open it.
import { getFiles } from './firebase';

/** A phone photo resized to at most `max` px on its long side, as JPEG; other files unchanged. */
export async function shrinkImage(file: File, max = 1600): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 600_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

/** A safe file name for a storage path. */
export const safeName = (name: string, type: string) => {
  const base =
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w.\- ]+/g, '_')
      .slice(0, 80) || 'file';
  const ext = type === 'image/jpeg' ? 'jpg' : type === 'application/pdf' ? 'pdf' : (name.split('.').pop() ?? 'bin');
  return `${base}.${ext.slice(0, 5)}`;
};

/** Uploads to `path`, calling onProgress with 0–100. Needs the internet. */
export async function upload(path: string, blob: Blob, onProgress?: (pct: number) => void): Promise<void> {
  const { ref, uploadBytesResumable } = await import('firebase/storage');
  const task = uploadBytesResumable(ref(await getFiles(), path), blob, { contentType: blob.type });
  await new Promise<void>((ok, fail) =>
    task.on(
      'state_changed',
      (s) => onProgress?.(Math.round((s.bytesTransferred / Math.max(1, s.totalBytes)) * 100)),
      fail,
      () => ok(),
    ),
  );
}

const urls = new Map<string, string>();
/** The address to show or open a stored file; null when offline or not allowed. */
export async function fileUrl(path: string): Promise<string | null> {
  if (urls.has(path)) return urls.get(path)!;
  try {
    const { getDownloadURL, ref } = await import('firebase/storage');
    const url = await getDownloadURL(ref(await getFiles(), path));
    urls.set(path, url);
    return url;
  } catch {
    return null;
  }
}
