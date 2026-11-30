import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/auth';

/**
 * Platform-wide settings the ADMIN sets on the web ("App settings").
 * Same contract as is-fleet-frontend/src/hooks/use-app-settings.ts.
 */
export type LogoTheme = 'standard' | 'christmas';

export interface AppSettings {
  logoTheme: LogoTheme;
}

export const APP_SETTINGS_KEY = ['app-settings'] as const;

/** Public GET /app-settings. A missing endpoint / error = standard logo. */
export function useAppSettings() {
  return useQuery<AppSettings>({
    queryKey: APP_SETTINGS_KEY,
    queryFn: async () => (await api.get<AppSettings>('/app-settings')).data,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** `null` while the first read is in flight (so the logo doesn't flash). */
export function useLogoTheme(): LogoTheme | null {
  const { data, isPending, isError } = useAppSettings();
  if (isPending) return null;
  if (isError || !data) return 'standard';
  return data.logoTheme === 'christmas' ? 'christmas' : 'standard';
}

/** An admin's switch reaches the open app without a restart. */
export function useAppSettingsSocketSync() {
  const qc = useQueryClient();
  const token = useAuthStore((s) => s.token);

  useEffect(() => {
    if (!token) return;
    const socket = getSocket(token);
    const onChanged = (data: AppSettings) =>
      qc.setQueryData(APP_SETTINGS_KEY, data);
    socket.on('app_settings:changed', onChanged);
    return () => {
      socket.off('app_settings:changed', onChanged);
    };
  }, [qc, token]);
}
