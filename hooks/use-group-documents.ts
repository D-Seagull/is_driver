import { useEffect } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';

import type { DocReplyPreviewLite } from './use-direct-messages';
import type { GroupMessageReplyPreview } from './use-groups';

export type FileDocType = 'PHOTO' | 'DOCUMENT' | 'AUDIO';

// ─── Group document ───────────────────────────────────────────────────────

export interface GroupDocumentFull {
  id: string;
  groupId: string;
  uploadedBy: string;
  fileUrl: string;
  signedUrl: string;
  /** Small preview for bubbles and thumbnails; null for documents and for
   *  photos uploaded before previews existed. Galleries use signedUrl. */
  thumbUrl?: string | null;
  fileName: string;
  fileType: FileDocType;
  /** Shared by files sent in one message (an album). */
  batchId?: string | null;
  publicId: string | null;
  isRead: boolean;
  createdAt: string;
  deletedAt?: string | null;
  /** Voice messages (fileType AUDIO): length in ms. */
  durationMs?: number | null;
  /** Voice messages: loudness bars ("12,40,…"), absent on older ones. */
  waveform?: string | null;
  caption?: string | null;
  /** Reply pointing at a GroupMessage. */
  replyToMessageId?: string | null;
  replyTo?: GroupMessageReplyPreview | null;
  /** Reply pointing at another GroupMessageDocument. */
  replyToDocumentId?: string | null;
  replyToDocument?: DocReplyPreviewLite | null;
  uploader: { id: string; firstName: string; lastName: string | null; role: string };
  reactions?: { id: string; userId: string; emoji: string }[];
}

const QUERY_KEY = (groupId: string) =>
  ['group-documents', groupId] as const;

// ─── Queries ──────────────────────────────────────────────────────────────

export function useGroupDocuments(groupId: string) {
  return useQuery<GroupDocumentFull[]>({
    queryKey: QUERY_KEY(groupId),
    queryFn: async () => {
      const res = await api.get(`/group-messages/documents/group/${groupId}`);
      return res.data;
    },
    enabled: !!groupId,
  });
}

// ─── Mutations ────────────────────────────────────────────────────────────

export function useUploadGroupDocs(groupId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      files,
      replyToMessageId,
      replyToDocumentId,
      caption,
      durationMs,
      waveform,
      onProgress,
    }: {
      files: { uri: string; name: string; type: string }[];
      replyToMessageId?: string | null;
      replyToDocumentId?: string | null;
      caption?: string | null;
      durationMs?: number | null;
      waveform?: string | null;
      /** 0–100 as the bytes go out. */
      onProgress?: (percent: number) => void;
    }) => {
      const form = new FormData();
      form.append('groupId', groupId);
      if (replyToMessageId) form.append('replyToMessageId', replyToMessageId);
      if (replyToDocumentId)
        form.append('replyToDocumentId', replyToDocumentId);
      if (caption) form.append('caption', caption);
      if (durationMs) form.append('durationMs', String(durationMs));
      if (waveform) form.append('waveform', waveform);
      files.forEach((f) => {
        form.append('files', {
          uri: f.uri,
          name: f.name,
          type: f.type,
        } as unknown as Blob);
      });
      const res = await api.post(
        '/group-messages/documents/upload-many',
        form,
        {
          headers: { 'Content-Type': 'multipart/form-data' },
          // Albums on a slow mobile connection take longer than a minute.
          timeout: 5 * 60_000,
          onUploadProgress: (e) => {
            if (e.total) onProgress?.(Math.round((e.loaded / e.total) * 100));
          },
        },
      );
      return res.data as GroupDocumentFull[];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY(groupId) });
    },
  });
}

/** Deletes the whole album `id` belongs to (just `id` when it isn't in one). */
export function useDeleteGroupDocAlbum(groupId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/group-messages/documents/${id}/album`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY(groupId) });
    },
  });
}

export function useDeleteGroupDoc(groupId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/group-messages/documents/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY(groupId) });
    },
  });
}

// ─── Realtime sync ────────────────────────────────────────────────────────

export function useGroupDocsSocketSync(groupId: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!groupId) return;
    const socket = getSocket();

    const onNew = (doc: GroupDocumentFull) => {
      if (doc.groupId !== groupId) return;
      queryClient.setQueryData<GroupDocumentFull[]>(
        QUERY_KEY(groupId),
        (prev = []) => {
          if (prev.some((d) => d.id === doc.id)) return prev;
          return [doc, ...prev];
        },
      );
    };

    const onDeleted = ({ id }: { id: string }) => {
      // Soft delete — patch row so the chat shows a tombstone.
      queryClient.setQueryData<GroupDocumentFull[]>(
        QUERY_KEY(groupId),
        (prev = []) =>
          prev.map((d) =>
            d.id === id
              ? { ...d, deletedAt: new Date().toISOString(), signedUrl: '' }
              : d,
          ),
      );
    };

    socket.on('new_group_document', onNew);
    socket.on('group_document_deleted', onDeleted);
    return () => {
      socket.off('new_group_document', onNew);
      socket.off('group_document_deleted', onDeleted);
    };
  }, [groupId, queryClient]);
}
