import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackHandler,
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { AppLocale } from '@/lib/i18n';
import { pickLoginLanguage } from '@/lib/login-language';

/** Height the screen keeps free at the top (below the status bar) for the button. */
export const LANGUAGE_BAR_HEIGHT = 52;

// Each language in its own name, so a driver finds theirs on a screen they
// can't read. Russian deliberately has no flag, only a neutral "RU" badge —
// the same product decision as on the landing page.
const LANGUAGES: { code: AppLocale; name: string; flag?: ImageSourcePropType }[] = [
  { code: 'uk', name: 'Українська', flag: require('@/assets/images/flags/uk.png') },
  { code: 'en', name: 'English', flag: require('@/assets/images/flags/en.png') },
  { code: 'pl', name: 'Polski', flag: require('@/assets/images/flags/pl.png') },
  { code: 'lt', name: 'Lietuvių', flag: require('@/assets/images/flags/lt.png') },
  { code: 'ru', name: 'Русский' },
];

function Flag({ source }: { source?: ImageSourcePropType }) {
  const c = Colors[useColorScheme() ?? 'light'];
  if (!source) {
    return (
      <View style={[styles.flag, styles.badge, { backgroundColor: c.muted, borderColor: c.border }]}>
        <Text style={[styles.badgeText, { color: c.mutedForeground }]} allowFontScaling={false}>
          RU
        </Text>
      </View>
    );
  }
  return <Image source={source} style={[styles.flag, { borderColor: c.border }]} />;
}

/**
 * Flag button with a dropdown for the sign-in screen. Render it LAST in the
 * screen root: it lies over the content, so the open list gets the touches.
 */
export function LoginLanguagePicker() {
  const { t, i18n } = useTranslation();
  const c = Colors[useColorScheme() ?? 'light'];
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const current = LANGUAGES.find((l) => l.code === i18n.language) ?? LANGUAGES[1];

  // Android back closes the list first, not the app.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [open]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]}>
      {open && (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setOpen(false)}
          accessible={false}
        />
      )}
      <View style={[styles.anchor, { top: insets.top + Spacing.xs }]}>
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            setOpen((v) => !v);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${t('settings.language.title')}: ${current.name}`}
          accessibilityState={{ expanded: open }}
          style={[styles.trigger, { backgroundColor: c.card, borderColor: c.border }]}
        >
          <Flag source={current.flag} />
          <Text style={[styles.name, { color: c.foreground }]}>{current.name}</Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={c.mutedForeground}
          />
        </Pressable>
        {open && (
          <View style={[styles.menu, { backgroundColor: c.card, borderColor: c.border }]}>
            {LANGUAGES.map((l) => {
              const selected = l.code === current.code;
              return (
                <Pressable
                  key={l.code}
                  onPress={() => {
                    setOpen(false);
                    pickLoginLanguage(l.code);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={l.name}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.option,
                    (selected || pressed) && { backgroundColor: c.muted },
                  ]}
                >
                  <Flag source={l.flag} />
                  <Text style={[styles.name, styles.optionName, { color: c.foreground }]}>
                    {l.name}
                  </Text>
                  {selected && <Ionicons name="checkmark" size={18} color={c.primary} />}
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { pointerEvents: 'box-none' },
  anchor: { position: 'absolute', right: Spacing.lg, alignItems: 'flex-end' },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 40,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  menu: {
    marginTop: Spacing.xs,
    minWidth: 200,
    padding: Spacing.xs,
    borderWidth: 1,
    borderRadius: Radius.md,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 46,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.sm,
  },
  optionName: { flex: 1 },
  name: { fontSize: 14, fontWeight: '600' },
  flag: { width: 24, height: 16, borderRadius: 3, borderWidth: StyleSheet.hairlineWidth },
  badge: { alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 9, fontWeight: '700', lineHeight: 12 },
});
