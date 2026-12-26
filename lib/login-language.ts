import AsyncStorage from '@react-native-async-storage/async-storage';

import { updateMe, type AuthUser, type DriverLanguage } from '@/lib/auth-api';
import { setAppLanguage, type AppLocale } from '@/lib/i18n';

// A language picked on the sign-in screen, not yet saved to the profile. After
// sign-in the app follows `user.language`, so without this the server value
// would switch the driver's fresh pick straight back.
const PICK_KEY = 'login_language_pick';

/** The driver chose a language before signing in: apply now, save after sign-in. */
export function pickLoginLanguage(locale: AppLocale) {
  setAppLanguage(locale);
  void AsyncStorage.setItem(PICK_KEY, locale.toUpperCase()).catch(() => {});
}

export async function readLoginLanguage(): Promise<DriverLanguage | null> {
  const pick = await AsyncStorage.getItem(PICK_KEY).catch(() => null);
  return pick as DriverLanguage | null;
}

/** Saved, or overridden by a later choice in Settings. */
export async function clearLoginLanguage() {
  await AsyncStorage.removeItem(PICK_KEY).catch(() => {});
}

/**
 * Save the pick to the profile. Returns the fresh user, or null when there was
 * nothing to change or the save failed — then the pick stays for the next launch.
 */
export async function saveLoginLanguage(
  pick: DriverLanguage,
  user: AuthUser,
): Promise<AuthUser | null> {
  try {
    const me = user.language === pick ? null : await updateMe({ language: pick });
    await clearLoginLanguage();
    return me;
  } catch {
    return null;
  }
}
