import { useMemo } from 'react';
import { create } from 'zustand';

/*
 * Telegram-style instant file send for the phone chats — the twin of the web's
 * lib/outbox.ts.
 *
 * Picked files appear in the chat AT ONCE as ordinary attachment documents
 * built from the files on the phone, drawn by the same bubbles, with an upload
 * progress overlay. Compression and the upload run in the background — the
 * chat can be left meanwhile. When the server answers, the local documents are
 * swapped for the real ones in place: same list key, and the picture on the
 * phone keeps being shown, so nothing reloads or jumps. A failed upload stays
 * in the chat with a red mark: tap → retry / delete.
 *
 *  - jobs: what is still uploading (or failed), in a store — so a send keeps
 *    going when the chat is closed, and refetches can't drop it.
 *  - swapped: server id → the local key / picture it replaced, for the rest
 *    of the session.
 *
 * Same file in is-driver and is-manager — keep them in sync.
 */

export type UploadFileType = 'PHOTO' | 'DOCUMENT' | 'AUDIO';

/** What every chat attachment type (trip / DM / group) has in common. */
export interface UploadDoc {
  id: string;
  signedUrl: string;
  thumbUrl?: string | null;
  batchId?: string | null;
  fileName: string;
  fileType: UploadFileType;
  uploadedBy: string;
  createdAt: string;
  deletedAt?: string | null;
  caption?: string | null;
  durationMs?: number | null;
  waveform?: string | null;
  isRead: boolean;
}

/** A file on the phone, as the upload hooks take it. */
export interface LocalFile {
  uri: string;
  name: string;
  mimeType: string;
}

/** Present only on local documents that are not on the server yet. */
type PendingFields = { pending?: true; progress?: number; failed?: true; jobId?: string };

interface Job {
  id: string;
  /** Which chat it belongs to — "dm:<id>", "group:<id>", "trip:<id>". */
  conversation: string;
  docs: (UploadDoc & PendingFields)[];
  /** 0–100; 100 = bytes sent, server still processing. */
  progress: number;
  status: 'uploading' | 'failed';
  /** Server ids present when the job started — see mergeUploads. */
  knownIds: Set<string>;
  send: (onProgress: (percent: number) => void) => Promise<UploadDoc[]>;
  onSent: (real: UploadDoc[]) => void;
  onError?: (e: unknown) => void;
  /** The files actually uploaded (compressed), once prepared. */
  prepared: LocalFile[] | null;
}

export const useUploadJobs = create<{ jobs: Job[] }>(() => ({ jobs: [] }));

const getJob = (id: string) => useUploadJobs.getState().jobs.find((j) => j.id === id);
const patchJob = (id: string, fn: (j: Job) => Job) =>
  useUploadJobs.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? fn(j) : j)) }));
const removeJob = (id: string) =>
  useUploadJobs.setState((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }));

const swapped = new Map<string, { key: string; preview?: string }>();

/** List key for a document / album: stays the same across the swap. */
export function stableKey(id: string | null | undefined): string {
  if (!id) return '';
  return swapped.get(id)?.key ?? id;
}

/** The picture on the phone a sent photo was swapped from, if any. */
export function localPreview(id: string): string | undefined {
  return swapped.get(id)?.preview;
}

export function isPendingDoc(doc: object): boolean {
  return (doc as PendingFields).pending === true;
}

/** Upload state of a local document; null for a stored one. */
export function uploadStateOf(
  doc: object,
): { progress: number; failed: boolean; jobId: string } | null {
  const d = doc as PendingFields;
  if (!d.pending || !d.jobId) return null;
  return { progress: d.progress ?? 0, failed: !!d.failed, jobId: d.jobId };
}

function fileTypeOf(mimeType: string): UploadFileType {
  if (mimeType.startsWith('image/')) return 'PHOTO';
  if (mimeType.startsWith('audio/')) return 'AUDIO';
  return 'DOCUMENT';
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Show `files` in the chat now and upload them in the background.
 * `prepare` (photo compression) runs inside the job, once; `upload` gets its
 * result. `onSent` puts the stored documents into the chat's query cache.
 */
export function sendFiles<T extends UploadDoc>(opts: {
  conversation: string;
  files: LocalFile[];
  prepare?: () => Promise<LocalFile[]>;
  upload: (files: LocalFile[], onProgress: (percent: number) => void) => Promise<T[]>;
  onSent: (real: T[]) => void;
  onError?: (e: unknown) => void;
  meId: string;
  serverDocs: { id: string }[];
  caption?: string | null;
  durationMs?: number | null;
  waveform?: string | null;
  /** The type-specific fields (tripId / groupId / otherUserId, uploader, reply). */
  extra: Partial<T>;
}): void {
  if (opts.files.length === 0) return;
  const jobId = makeId();
  const batchId = opts.files.length > 1 ? `local-batch-${jobId}` : null;
  const now = Date.now();
  const docs = opts.files.map((f, i) => {
    const fileType = fileTypeOf(f.mimeType);
    return {
      ...opts.extra,
      id: `local-${jobId}-${i}`,
      signedUrl: f.uri,
      thumbUrl: fileType === 'PHOTO' ? f.uri : null,
      batchId,
      fileName: f.name,
      fileType,
      durationMs: fileType === 'AUDIO' ? (opts.durationMs ?? null) : null,
      waveform: fileType === 'AUDIO' ? (opts.waveform ?? null) : null,
      uploadedBy: opts.meId,
      // +i: albums are ordered by createdAt — keep the order they were sent.
      createdAt: new Date(now + i).toISOString(),
      deletedAt: null,
      caption: opts.caption ?? null,
      isRead: false,
      pending: true,
      jobId,
    } as UploadDoc & PendingFields;
  });

  const job: Job = {
    id: jobId,
    conversation: opts.conversation,
    docs,
    progress: 0,
    status: 'uploading',
    knownIds: new Set(opts.serverDocs.map((d) => d.id)),
    prepared: null,
    send: async (onProgress) => {
      const current = getJob(jobId);
      let files = current?.prepared ?? null;
      if (!files) {
        files = opts.prepare ? await opts.prepare() : opts.files;
        patchJob(jobId, (j) => ({ ...j, prepared: files }));
      }
      return opts.upload(files, onProgress);
    },
    onSent: (real) => opts.onSent(real as T[]),
    onError: opts.onError,
  };
  useUploadJobs.setState((s) => ({ jobs: [...s.jobs, job] }));
  void runJob(jobId);
}

async function runJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  patchJob(jobId, (j) => ({ ...j, status: 'uploading', progress: 0 }));
  let shown = 0;
  try {
    const real = await job.send((percent) => {
      // Re-render on whole steps only: progress events come in bursts.
      const step = Math.min(100, Math.floor(percent / 5) * 5);
      if (step === shown) return;
      shown = step;
      patchJob(jobId, (j) => ({ ...j, progress: step }));
    });
    const done = getJob(jobId);
    if (!done) return; // discarded meanwhile
    claim(done, real);
    // Same tick: the cache gets the stored files, the job goes. One render.
    done.onSent(real);
    removeJob(jobId);
  } catch (e) {
    if (!getJob(jobId)) return;
    patchJob(jobId, (j) => ({ ...j, status: 'failed' }));
    job.onError?.(e);
  }
}

/** Upload done: remember which local document each server one replaces. */
function claim(job: Job, real: UploadDoc[]) {
  real.forEach((doc, i) => {
    const local = job.docs[i];
    if (!local) return;
    swapped.set(doc.id, {
      key: local.id,
      // The very file the bubble has been showing since it was picked: the
      // same picture (already decoded, in memory), so nothing reloads or
      // blinks when the stored document takes its place. Full quality, too,
      // for the gallery and for saving / sharing.
      preview: local.fileType === 'PHOTO' ? local.signedUrl : undefined,
    });
    if (doc.batchId && local.batchId) swapped.set(doc.batchId, { key: local.batchId });
  });
}

export function retryUpload(jobId: string): void {
  void runJob(jobId);
}

export function discardUpload(jobId: string): void {
  removeJob(jobId);
}

/** Adds `real` to a cached document list, skipping ids already there. */
export function addToDocList<T extends { id: string }>(old: T[] | undefined, real: T[]): T[] {
  const list = old ?? [];
  const have = new Set(list.map((d) => d.id));
  return [...real.filter((d) => !have.has(d.id)), ...list];
}

/**
 * The chat's document list: server documents (own ones swapped from a local
 * copy keep showing the picture on the phone) plus the local ones.
 *
 * While a job uploads, its files can already arrive over the socket, before
 * the HTTP answer says which local file each one is. Own documents the oldest
 * uploading job didn't know about are hidden until claimed — otherwise they'd
 * flash in twice for a moment.
 */
export function mergeUploads<T extends UploadDoc>(
  server: T[],
  jobs: Job[],
  meId: string | undefined,
): T[] {
  const shown = server.map((d) => {
    const preview = swapped.get(d.id)?.preview;
    return preview && d.fileType === 'PHOTO' && !d.deletedAt ? { ...d, thumbUrl: preview } : d;
  });
  if (!jobs.length) return shown;
  const known = jobs.find((j) => j.status === 'uploading')?.knownIds;
  return [
    ...(known
      ? shown.filter((d) => d.uploadedBy !== meId || known.has(d.id) || swapped.has(d.id))
      : shown),
    ...jobs.flatMap((j) =>
      j.docs.map(
        (d) =>
          ({
            ...d,
            progress: j.progress,
            failed: j.status === 'failed' ? true : undefined,
          }) as unknown as T,
      ),
    ),
  ];
}

/** `server` documents of one chat merged with its uploads (see mergeUploads). */
export function useMergedUploads<T extends UploadDoc>(
  server: T[],
  conversation: string,
  meId: string | undefined,
): T[] {
  const jobs = useUploadJobs((s) => s.jobs);
  return useMemo(
    () =>
      mergeUploads(
        server,
        jobs.filter((j) => j.conversation === conversation),
        meId,
      ),
    [server, jobs, conversation, meId],
  );
}
