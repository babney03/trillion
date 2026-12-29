// Photos on records. Each picture is shrunk on the phone, kept in the
// device's own photo store (IndexedDB) so it works with no signal, and copied
// to the account when signed in. The records only hold a reference.

const DB = "keelson-photos";
const STORE = "photos";

export interface PhotoRow {
  id: string;
  blob: Blob;
  uploaded: boolean;
}

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const putPhoto = (row: PhotoRow) => tx("readwrite", (s) => s.put(row)).then(() => announce());
export const getPhoto = (id: string) => tx<PhotoRow | undefined>("readonly", (s) => s.get(id));
export const allPhotos = () => tx<PhotoRow[]>("readonly", (s) => s.getAll());
export const deletePhotoLocal = (id: string) => tx("readwrite", (s) => s.delete(id));

// Tell the uploader there is something new.
const announce = () => window.dispatchEvent(new Event("keelson:photos"));

export const photoId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");

// Shrink to at most 1600 px on the long side, as a JPEG. A phone photo of
// several megabytes comes out around 200–400 KB.
export async function shrink(file: File, max = 1600): Promise<{ blob: Blob; w: number; h: number }> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("shrink"))), "image/jpeg", 0.74));
  return { blob, w, h };
}

const send = (path: string, init: RequestInit) =>
  fetch(path, { credentials: "same-origin", ...init, headers: { "X-Keelson": "1", ...(init.headers || {}) } });

// Copy photos not yet in the account. Stops at the first sign-in problem.
let uploading = false;
export async function uploadPending(): Promise<void> {
  if (uploading || !navigator.onLine) return;
  uploading = true;
  try {
    const rows = (await allPhotos()).filter((r) => !r.uploaded);
    for (const r of rows) {
      const res = await send(`/api/photo?id=${r.id}`, { method: "PUT", body: r.blob, headers: { "Content-Type": "image/jpeg" } });
      if (res.status === 401 || res.status === 402) break; // signed out, or no plan: keep it on the device for now
      if (res.ok) await tx("readwrite", (s) => s.put({ ...r, uploaded: true }));
    }
  } catch {
    /* offline: try again later */
  } finally {
    uploading = false;
  }
}

// A viewable URL for a photo: from this device, or from the account.
export async function photoUrl(id: string): Promise<string | null> {
  try {
    const row = await getPhoto(id);
    if (row) return URL.createObjectURL(row.blob);
  } catch {
    /* no local store */
  }
  try {
    const res = await send(`/api/photo?id=${id}`, { method: "GET" });
    if (!res.ok) return null;
    const blob = await res.blob();
    await tx("readwrite", (s) => s.put({ id, blob, uploaded: true })).catch(() => {});
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deletePhotos(ids: string[]) {
  for (const id of ids) {
    await deletePhotoLocal(id).catch(() => {});
    await send(`/api/photo?id=${id}`, { method: "DELETE" }).catch(() => {});
  }
}

// For backup files: the photos a set of records uses, as data URLs.
export async function photosForBackup(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const url = await photoUrl(id);
    if (!url) continue;
    const blob = await (await fetch(url)).blob();
    URL.revokeObjectURL(url);
    out[id] = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as string);
      fr.readAsDataURL(blob);
    });
  }
  return out;
}

export async function restorePhotos(photos: Record<string, string>) {
  for (const [id, dataUrl] of Object.entries(photos)) {
    if (!/^[a-z0-9]{8,32}$/.test(id) || !dataUrl.startsWith("data:image/")) continue;
    const blob = await (await fetch(dataUrl)).blob();
    await putPhoto({ id, blob, uploaded: false });
  }
}
