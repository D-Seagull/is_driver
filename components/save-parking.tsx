import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { isAxiosError } from 'axios';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { savePlace, type NewPlace } from '@/lib/places-api';

type PlaceType = 'free' | 'paid' | 'industrial';

const TYPES: { key: PlaceType; color: string; facts: Pick<NewPlace, 'kind' | 'fee'> }[] = [
  { key: 'free', color: '#15803d', facts: { kind: 'PARKING', fee: false } },
  { key: 'paid', color: '#1d4ed8', facts: { kind: 'PARKING', fee: true } },
  { key: 'industrial', color: '#7c3aed', facts: { kind: 'INDUSTRIAL', fee: null } },
];

/**
 * "Save a parking": the driver found a good place and shares it with the
 * dispatchers. The position is pasted from Google Maps — the app itself
 * doesn't ask for the phone's location.
 */
export function SaveParking() {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? 'light'];
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<PlaceType>('free');
  const [guarded, setGuarded] = useState(false);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setOpen(false);
    setPosition('');
    setName('');
    setType('free');
    setGuarded(false);
  };

  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (text) setPosition(text.slice(0, 2000));
  };

  const canSave = !!position.trim() && !saving;
  const submit = async () => {
    if (!canSave) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      const { created, parking } = await savePlace({
        position: position.trim(),
        name: name.trim() || t('saveParking.defaultName'),
        guarded,
        ...TYPES.find((x) => x.key === type)!.facts,
      });
      close();
      Alert.alert(
        created ? t('saveParking.saved') : t('saveParking.already'),
        parking.name,
      );
    } catch (err) {
      // 400 = no coordinates in what was pasted; the rest is the network.
      const bad = isAxiosError(err) && err.response?.status === 400;
      Alert.alert(
        t('common.error'),
        t(bad ? 'saveParking.badPosition' : 'saveParking.failed'),
      );
    } finally {
      setSaving(false);
    }
  };

  const input = [
    styles.input,
    { backgroundColor: c.background, borderColor: c.border, color: c.foreground },
  ];

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.open,
          { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Ionicons name="location-outline" size={20} color={c.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.openTitle, { color: c.foreground }]}>
            {t('saveParking.title')}
          </Text>
          <Text style={[styles.hint, { color: c.mutedForeground }]}>
            {t('saveParking.subtitle')}
          </Text>
        </View>
        <Ionicons name="add" size={20} color={c.primary} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={styles.backdrop} onPress={close}>
            <Pressable
              style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}
              onPress={() => Keyboard.dismiss()}
            >
              <Text style={[styles.title, { color: c.foreground }]}>
                {t('saveParking.title')}
              </Text>
              <Text style={[styles.hint, { color: c.mutedForeground }]}>
                {t('saveParking.how')}
              </Text>
              <Pressable
                onPress={() => void Linking.openURL('https://www.google.com/maps').catch(() => {})}
                hitSlop={6}
              >
                <Text style={[styles.link, { color: c.primary }]}>
                  {t('saveParking.openMaps')}
                </Text>
              </Pressable>

              <View style={styles.row}>
                <TextInput
                  style={[input, { flex: 1 }]}
                  value={position}
                  onChangeText={setPosition}
                  placeholder={t('saveParking.position')}
                  placeholderTextColor={c.mutedForeground}
                  accessibilityLabel={t('saveParking.position')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={2000}
                />
                <Pressable
                  onPress={() => void paste()}
                  accessibilityRole="button"
                  accessibilityLabel={t('saveParking.paste')}
                  style={({ pressed }) => [
                    styles.paste,
                    { borderColor: c.border, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Ionicons name="clipboard-outline" size={18} color={c.foreground} />
                </Pressable>
              </View>

              <TextInput
                style={input}
                value={name}
                onChangeText={setName}
                placeholder={t('saveParking.name')}
                placeholderTextColor={c.mutedForeground}
                accessibilityLabel={t('saveParking.name')}
                maxLength={90}
              />

              <View style={styles.types}>
                {TYPES.map((x) => {
                  const on = x.key === type;
                  return (
                    <Pressable
                      key={x.key}
                      onPress={() => setType(x.key)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      style={[
                        styles.type,
                        {
                          borderColor: on ? x.color : c.border,
                          borderWidth: on ? 2 : 1,
                        },
                      ]}
                    >
                      <View style={[styles.dot, { backgroundColor: x.color }]} />
                      <Text style={[styles.typeText, { color: c.foreground }]}>
                        {t(`saveParking.type.${x.key}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.row}>
                <Text style={[styles.typeText, { flex: 1, color: c.foreground }]}>
                  {t('saveParking.guarded')}
                </Text>
                <Switch
                  value={guarded}
                  onValueChange={setGuarded}
                  accessibilityLabel={t('saveParking.guarded')}
                />
              </View>

              <View style={[styles.row, { justifyContent: 'flex-end' }]}>
                <Pressable onPress={close} style={styles.action}>
                  <Text style={[styles.actionText, { color: c.mutedForeground }]}>
                    {t('common.cancel')}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void submit()}
                  disabled={!canSave}
                  style={[
                    styles.action,
                    { backgroundColor: canSave ? c.primary : c.muted },
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={c.mutedForeground} />
                  ) : (
                    <Text
                      style={[
                        styles.actionText,
                        { color: canSave ? c.primaryForeground : c.mutedForeground },
                      ]}
                    >
                      {t('common.save')}
                    </Text>
                  )}
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    padding: Spacing.md,
  },
  openTitle: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 13, lineHeight: 18 },
  link: { fontSize: 13, fontWeight: '600' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  title: { fontSize: 17, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: 15,
  },
  paste: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  type: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 99,
    paddingHorizontal: Spacing.md,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  typeText: { fontSize: 14 },
  action: {
    minWidth: 96,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  actionText: { fontSize: 15, fontWeight: '600' },
});
