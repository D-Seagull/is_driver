import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { InsetScrollView } from '@/components/inset-list';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { guideDoc, splitGuides } from '@/lib/guides';
import type { AppLocale } from '@/lib/i18n';
import { openRemoteFile } from '@/lib/open-file';

export default function HelpScreen() {
  const { t, i18n } = useTranslation();
  const c = Colors[useColorScheme() ?? 'light'];
  const { own, others } = splitGuides(i18n.language);
  // Android downloads the PDF before opening it — a few seconds on mobile data.
  const [opening, setOpening] = useState<AppLocale | null>(null);

  const open = async (locale: AppLocale) => {
    if (opening) return;
    setOpening(locale);
    try {
      await openRemoteFile(guideDoc(locale));
    } catch (e) {
      console.warn('[help] guide did not open', e);
      Alert.alert(t('documents.cannotOpen'), t('help.openError'));
    } finally {
      setOpening(null);
    }
  };

  return (
    <InsetScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.content}
    >
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
        <View style={styles.cardHead}>
          <Ionicons name="book-outline" size={28} color={c.primary} />
          <View style={styles.flex}>
            <Text style={[styles.title, { color: c.foreground }]}>{t('help.guideTitle')}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{own.label} · PDF</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={opening !== null}
          onPress={() => open(own.locale)}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: c.primary, opacity: pressed || opening ? 0.75 : 1 },
          ]}
        >
          {opening === own.locale ? (
            <ActivityIndicator size="small" color={c.primaryForeground} />
          ) : (
            <Text style={[styles.buttonText, { color: c.primaryForeground }]}>{t('help.open')}</Text>
          )}
        </Pressable>
      </View>

      <Text style={[styles.section, { color: c.mutedForeground }]}>{t('help.otherLanguages')}</Text>
      {others.map((g) => (
        <Pressable
          key={g.locale}
          accessibilityRole="button"
          disabled={opening !== null}
          onPress={() => open(g.locale)}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: pressed ? c.muted : c.card, borderColor: c.border },
          ]}
        >
          <Text style={[styles.rowText, { color: c.foreground }]}>{g.label}</Text>
          {opening === g.locale ? (
            <ActivityIndicator size="small" color={c.primary} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={c.mutedForeground} />
          )}
        </Pressable>
      ))}
    </InsetScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.md, gap: Spacing.sm },
  card: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  title: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 13, marginTop: 2 },
  button: {
    minHeight: 46,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  section: { fontSize: 13, fontWeight: '600', marginTop: Spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  rowText: { fontSize: 15, fontWeight: '500' },
});
