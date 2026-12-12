import { describe, expect, it } from '@jest/globals';

import {
  discardUpload,
  isPendingDoc,
  localPreview,
  mergeUploads,
  retryUpload,
  sendFiles,
  stableKey,
  type UploadDoc,
  uploadStateOf,
  useUploadJobs,
} from '../lib/upload-outbox';

// Same cases in is-manager (src/lib/__tests__/upload-outbox.test.ts).

const ME = 'me';

function stored(id: string, over: Partial<UploadDoc> = {}): UploadDoc {
  return {
    id,
    signedUrl: `https://cdn/${id}`,
    thumbUrl: `https://cdn/${id}.thumb`,
    batchId: null,
    fileName: `${id}.jpg`,
    fileType: 'PHOTO',
    uploadedBy: ME,
    createdAt: new Date().toISOString(),
    isRead: false,
    ...over,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const jobsOf = (conversation: string) =>
  useUploadJobs.getState().jobs.filter((j) => j.conversation === conversation);

describe('upload-outbox', () => {
  it('shows picked photos at once as one pending album', () => {
    const conv = 'dm:a';
    const upload = deferred<UploadDoc[]>();
    sendFiles({
      conversation: conv,
      files: [
        { uri: 'file:///1.jpg', name: '1.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///2.jpg', name: '2.jpg', mimeType: 'image/jpeg' },
      ],
      upload: () => upload.promise,
      onSent: () => {},
      meId: ME,
      serverDocs: [],
      extra: {},
    });
    const shown = mergeUploads<UploadDoc>([], jobsOf(conv), ME);
    expect(shown).toHaveLength(2);
    expect(shown.every(isPendingDoc)).toBe(true);
    expect(shown[0].batchId).toBe(shown[1].batchId);
    expect(shown[0].thumbUrl).toBe('file:///1.jpg');
    expect(uploadStateOf(shown[0])).toMatchObject({ progress: 0, failed: false });
    discardUpload(jobsOf(conv)[0].id);
  });

  it('hides my socket-echoed copy until the upload answers, then swaps in place', async () => {
    const conv = 'dm:b';
    const upload = deferred<UploadDoc[]>();
    let sent: UploadDoc[] = [];
    const old = stored('old');
    sendFiles({
      conversation: conv,
      files: [{ uri: 'file:///x.jpg', name: 'x.jpg', mimeType: 'image/jpeg' }],
      prepare: async () => [{ uri: 'file:///x-small.jpg', name: 'x.jpg', mimeType: 'image/jpeg' }],
      upload: () => upload.promise,
      onSent: (real) => {
        sent = real;
      },
      meId: ME,
      serverDocs: [old],
      extra: {},
    });
    const localId = jobsOf(conv)[0].docs[0].id;
    await flush(); // prepare ran

    // The server's copy arrives over the socket before the HTTP answer.
    const echo = stored('real-1');
    const theirs = stored('theirs', { uploadedBy: 'peer' });
    const during = mergeUploads([old, echo, theirs], jobsOf(conv), ME);
    expect(during.map((d) => d.id)).toEqual(['old', 'theirs', localId]);

    upload.resolve([echo]);
    await flush();
    expect(jobsOf(conv)).toHaveLength(0);
    expect(sent).toEqual([echo]);
    expect(stableKey('real-1')).toBe(localId);
    // The picked file the bubble already shows stays, not the network copy
    // (and not the compressed one either: a new picture would redraw).
    expect(localPreview('real-1')).toBe('file:///x.jpg');
    const after = mergeUploads([old, echo], jobsOf(conv), ME);
    expect(after.find((d) => d.id === 'real-1')?.thumbUrl).toBe('file:///x.jpg');
  });

  it('keeps a failed upload with a retry, and runs prepare only once', async () => {
    const conv = 'dm:c';
    let prepared = 0;
    let attempts = 0;
    const errors: unknown[] = [];
    sendFiles({
      conversation: conv,
      files: [{ uri: 'file:///y.jpg', name: 'y.jpg', mimeType: 'image/jpeg' }],
      prepare: async () => {
        prepared += 1;
        return [{ uri: 'file:///y-small.jpg', name: 'y.jpg', mimeType: 'image/jpeg' }];
      },
      upload: async (_files, onProgress) => {
        attempts += 1;
        onProgress(42);
        if (attempts === 1) throw new Error('offline');
        return [stored('real-y')];
      },
      onSent: () => {},
      onError: (e) => errors.push(e),
      meId: ME,
      serverDocs: [],
      extra: {},
    });
    await flush();
    await flush();
    const job = jobsOf(conv)[0];
    expect(job.status).toBe('failed');
    expect(errors).toHaveLength(1);
    const shown = mergeUploads<UploadDoc>([], jobsOf(conv), ME);
    expect(uploadStateOf(shown[0])).toMatchObject({ failed: true, progress: 40 });

    retryUpload(job.id);
    await flush();
    await flush();
    expect(jobsOf(conv)).toHaveLength(0);
    expect(prepared).toBe(1);
    expect(attempts).toBe(2);
  });

  it('a failed job does not hide later own documents', async () => {
    const conv = 'dm:d';
    sendFiles({
      conversation: conv,
      files: [{ uri: 'file:///z.pdf', name: 'z.pdf', mimeType: 'application/pdf' }],
      upload: async () => {
        throw new Error('too large');
      },
      onSent: () => {},
      meId: ME,
      serverDocs: [],
      extra: {},
    });
    await flush();
    const mine = stored('later');
    const shown = mergeUploads([mine], jobsOf(conv), ME);
    expect(shown.map((d) => d.id)).toContain('later');
    expect(shown[shown.length - 1].fileType).toBe('DOCUMENT');
    discardUpload(jobsOf(conv)[0].id);
    expect(jobsOf(conv)).toHaveLength(0);
  });
});
