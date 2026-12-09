import { api } from './api';
import type { MessageReactionRow } from '@/hooks/use-message-reactions';

export interface DriverDocument {
  id: string;
  tripId: string;
  fileName: string;
  fileUrl: string;
  fileType: 'PHOTO' | 'DOCUMENT' | 'AUDIO';
  uploadedBy: string;
  isRead: boolean;
  createdAt: string;
  /** Set when deleted (also when the file vanished from storage — then
   *  `signedUrl` is ""). Such files can't be shown or opened. */
  deletedAt?: string | null;
  signedUrl: string;
  /** Small preview for bubbles and thumbnails; null for documents and for
   *  photos uploaded before previews existed. Galleries use signedUrl. */
  thumbUrl?: string | null;
  /** Files sent together in one message share it (an album); null otherwise. */
  batchId?: string | null;
  caption?: string | null;
  /** Voice messages (fileType AUDIO): length in ms. */
  durationMs?: number | null;
  /** Voice messages: loudness bars ("12,40,…"), absent on older ones. */
  waveform?: string | null;
  reactions?: MessageReactionRow[];
  uploader?: { id: string; firstName: string; lastName: string | null; role: string };
  trip?: {
    id: string;
    title: string;
    orderNumber: string | null;
    createdAt?: string;
    stops?: { address: string | null }[];
  };
}

export async function fetchTripDocuments(tripId: string): Promise<DriverDocument[]> {
  const { data } = await api.get<DriverDocument[]>(`/documents/trip/${tripId}`);
  return data;
}

export async function fetchTruckDocuments(truckId: string): Promise<DriverDocument[]> {
  const { data } = await api.get<DriverDocument[]>(`/documents/truck/${truckId}`);
  return data;
}

export async function fetchDocumentDownloadUrl(id: string): Promise<string> {
  const { data } = await api.get<{ url: string }>(`/documents/${id}/download`);
  return data.url;
}

export async function deleteDocument(id: string): Promise<void> {
  await api.delete(`/documents/${id}`);
}

/** Deletes the whole album `id` belongs to (just `id` when it isn't in one). */
export async function deleteDocumentAlbum(id: string): Promise<void> {
  await api.delete(`/documents/${id}/album`);
}

export interface UploadFileLocal {
  uri: string;
  name: string;
  mimeType: string;
}

export async function uploadDocuments(
  tripId: string,
  files: UploadFileLocal[],
  opts: {
    durationMs?: number | null;
    waveform?: string | null;
    /** 0–100 as the bytes go out. */
    onProgress?: (percent: number) => void;
  } = {},
): Promise<DriverDocument[]> {
  const fd = new FormData();
  fd.append('tripId', tripId);
  if (opts.durationMs) fd.append('durationMs', String(opts.durationMs));
  if (opts.waveform) fd.append('waveform', opts.waveform);
  for (const f of files) {
    // React Native FormData accepts { uri, name, type } shape.
    fd.append('files', {
      uri: f.uri,
      name: f.name,
      type: f.mimeType,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }
  const { data } = await api.post<DriverDocument[]>('/documents/upload-many', fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => {
      if (e.total) opts.onProgress?.(Math.round((e.loaded / e.total) * 100));
    },
    // Albums on a slow mobile connection take longer than a minute.
    timeout: 5 * 60_000,
  });
  return data;
}
