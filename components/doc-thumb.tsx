import { Image, type ImageProps, type ImageSource } from 'expo-image';

import { stableKey } from '@/lib/upload-outbox';

/**
 * Photos of chats and documents are cached on the phone by DOCUMENT ID, not by
 * URL. Their URLs are signed and change (a re-sign every ~12 h, a new one after
 * each server restart), so caching by URL fetched the same photo again and
 * again. A document's file never changes, so its id is a safe key.
 *
 * The preview and the full photo get separate keys; a photo without a preview
 * shows the full one under the full key, which the gallery then reuses.
 *
 * Same file in is-driver and is-manager — keep them in sync.
 */

interface DocImageFields {
  id: string;
  thumbUrl?: string | null;
  signedUrl?: string | null;
}

export const fullPhotoKey = (id: string) => `doc:${id}:full`;
export const thumbPhotoKey = (id: string) => `doc:${id}:thumb`;

/** What a small tile shows: the preview when there is one, else the photo. */
export function docThumbSource(doc: DocImageFields): ImageSource {
  // A file on the phone (still uploading, or just sent — lib/upload-outbox):
  // shown straight from disk, never stored in the cache under the doc's key.
  if (doc.thumbUrl && !/^https?:/i.test(doc.thumbUrl)) return { uri: doc.thumbUrl };
  return doc.thumbUrl
    ? { uri: doc.thumbUrl, cacheKey: thumbPhotoKey(doc.id) }
    : { uri: doc.signedUrl ?? undefined, cacheKey: fullPhotoKey(doc.id) };
}

/** A document photo tile (bubble, list row, sheet), cached by id. */
export function DocThumb({
  doc,
  ...props
}: { doc: DocImageFields } & Omit<ImageProps, 'source'>) {
  return (
    <Image
      source={docThumbSource(doc)}
      cachePolicy="memory-disk"
      // Same key before and after an upload swaps in the stored document
      // (lib/upload-outbox) — a new key would blank the tile and redraw it.
      recyclingKey={stableKey(doc.id)}
      contentFit="cover"
      transition={0}
      {...props}
    />
  );
}
