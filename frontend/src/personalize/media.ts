import { createSignal } from "solid-js";

const MB = 1024 * 1024;
export const MEDIA_LIMITS = { image: 20 * MB, video: 150 * MB, total: 500 * MB, count: 20 };
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/ogg"];
export const MEDIA_ACCEPT = [...IMAGE_TYPES, ...VIDEO_TYPES].join(",");

export interface MediaMeta { id: string; name: string; kind: "image" | "video"; type: string; size: number; addedAt: number }

export interface MediaBackend {
  list(): Promise<MediaMeta[]>;
  get(id: string): Promise<Blob | undefined>;
  put(meta: MediaMeta, blob: Blob): Promise<void>;
  remove(id: string): Promise<void>;
}

export const mediaKind = (type: string): MediaMeta["kind"] | null =>
  IMAGE_TYPES.includes(type) ? "image" : VIDEO_TYPES.includes(type) ? "video" : null;

export function validateMedia(file: { type: string; size: number }, existing: MediaMeta[]): string | null {
  const kind = mediaKind(file.type);
  if (!kind) return "不支持的格式，请选择 JPG、PNG、WebP、GIF、AVIF、BMP 图片或 MP4、WebM 视频";
  if (file.size <= 0) return "文件为空";
  if (file.size > MEDIA_LIMITS[kind]) return `${kind === "image" ? "图片" : "视频"}不能超过 ${MEDIA_LIMITS[kind] / MB} MB`;
  if (existing.length >= MEDIA_LIMITS.count) return `最多保存 ${MEDIA_LIMITS.count} 个自定义壁纸`;
  if (existing.reduce((sum, m) => sum + m.size, 0) + file.size > MEDIA_LIMITS.total) return `自定义壁纸总大小不能超过 ${MEDIA_LIMITS.total / MB} MB`;
  return null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("当前环境不支持本地媒体存储")); return; }
    const req = indexedDB.open("flu-personalize", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("meta", { keyPath: "id" });
      req.result.createObjectStore("blobs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("无法打开本地媒体存储"));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (meta: IDBObjectStore, blobs: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(["meta", "blobs"], mode);
      const req = run(t.objectStore("meta"), t.objectStore("blobs"));
      t.oncomplete = () => resolve((req ? req.result : undefined) as T);
      t.onerror = t.onabort = () => reject(t.error ?? new Error("本地媒体存储读写失败"));
    });
  } finally { db.close(); }
}

const idbBackend: MediaBackend = {
  list: () => tx<MediaMeta[]>("readonly", (m) => m.getAll()),
  get: (id) => tx<Blob | undefined>("readonly", (_, b) => b.get(id)),
  put: (meta, blob) => tx<void>("readwrite", (m, b) => { m.put(meta); b.put(blob, meta.id); }),
  remove: (id) => tx<void>("readwrite", (m, b) => { m.delete(id); b.delete(id); }),
};

let backend = idbBackend;
let loading: Promise<void> | null = null;
const urls = new Map<string, Promise<string | null>>();
const [mediaList, setMediaList] = createSignal<MediaMeta[]>([]);
export { mediaList };

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function setMediaBackend(next: MediaBackend | null): void {
  backend = next ?? idbBackend;
  loading = null;
  urls.clear();
  setMediaList([]);
}

export function loadMedia(): Promise<void> {
  loading ??= backend.list()
    .then((list) => { setMediaList(list.sort((a, b) => a.addedAt - b.addedAt)); })
    .catch(() => { loading = null; });
  return loading;
}

export async function addMedia(file: File): Promise<MediaMeta> {
  await loadMedia();
  const error = validateMedia(file, mediaList());
  if (error) throw new Error(error);
  const meta: MediaMeta = { id: newId(), name: file.name.slice(0, 80), kind: mediaKind(file.type)!, type: file.type, size: file.size, addedAt: Date.now() };
  await backend.put(meta, file);
  setMediaList((list) => [...list, meta]);
  return meta;
}

export async function removeMedia(id: string): Promise<void> {
  await backend.remove(id);
  setMediaList((list) => list.filter((m) => m.id !== id));
  const url = await urls.get(id);
  urls.delete(id);
  if (url) URL.revokeObjectURL(url);
}

export function mediaUrl(id: string): Promise<string | null> {
  let url = urls.get(id);
  if (!url) {
    url = backend.get(id).then((blob) => (blob ? URL.createObjectURL(blob) : null)).catch(() => null);
    urls.set(id, url);
    void url.then((u) => { if (!u) urls.delete(id); });
  }
  return url;
}
