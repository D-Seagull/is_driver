import { beforeEach, expect, it, jest } from '@jest/globals';

import type { AuthUser } from '@/lib/auth-api';
import { setAppLanguage } from '@/lib/i18n';
import {
  pickLoginLanguage,
  readLoginLanguage,
  saveLoginLanguage,
} from '@/lib/login-language';

const mockStore = new Map<string, string>();
const mockUpdateMe = jest.fn<(p: unknown) => Promise<unknown>>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => void mockStore.set(k, v),
    removeItem: async (k: string) => void mockStore.delete(k),
  },
}));
jest.mock('@/lib/auth-api', () => ({ updateMe: (p: unknown) => mockUpdateMe(p) }));
jest.mock('@/lib/i18n', () => ({ setAppLanguage: jest.fn() }));

const user = { id: 'u1', role: 'DRIVER', language: 'UK' } as unknown as AuthUser;

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
});

it('applies the pick at once and keeps it until it is saved', async () => {
  pickLoginLanguage('pl');
  expect(setAppLanguage).toHaveBeenCalledWith('pl');
  expect(await readLoginLanguage()).toBe('PL');
});

it('saves the pick to the profile and forgets it', async () => {
  pickLoginLanguage('pl');
  const saved = { ...user, language: 'PL' };
  mockUpdateMe.mockResolvedValueOnce(saved);
  expect(await saveLoginLanguage('PL', user)).toBe(saved);
  expect(mockUpdateMe).toHaveBeenCalledWith({ language: 'PL' });
  expect(await readLoginLanguage()).toBeNull();
});

it('keeps the pick when the save fails', async () => {
  pickLoginLanguage('pl');
  mockUpdateMe.mockRejectedValueOnce(new Error('offline'));
  expect(await saveLoginLanguage('PL', user)).toBeNull();
  expect(await readLoginLanguage()).toBe('PL');
});

it('does not call the server when the profile already has it', async () => {
  pickLoginLanguage('uk');
  expect(await saveLoginLanguage('UK', user)).toBeNull();
  expect(mockUpdateMe).not.toHaveBeenCalled();
  expect(await readLoginLanguage()).toBeNull();
});
