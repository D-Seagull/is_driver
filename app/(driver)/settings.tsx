import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Image as ExpoImage } from 'expo-image';
import { Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  // eslint-disable-next-line no-restricted-imports -- the screen container reserves the Android nav bar (tuned to fit without scrolling)
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing, ThemeColors } from '@/constants/theme';
import { bottomBarPadding } from '@/lib/insets';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useThemeMode, type ThemeMode } from '@/hooks/use-theme';
import {
  DriverLanguage,
  DriverUserStatus,
  deleteAccount,
  deleteAvatar,
  updateMe,
  uploadAvatar,
} from '@/lib/auth-api';
import { fullName, initials } from '@/lib/format';
import { setAppLanguage } from '@/lib/i18n';
import { AppVersion } from '@/components/app-version';
import { StatusDot } from '@/components/status-dot';
import { PresenceStatusSheet } from '@/components/presence-status-sheet';
import { ReliableNotifications } from '@/components/reliable-notifications';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { useAlertPrefs } from '@/store/alert-prefs';
import { useAuthStore, useUser } from '@/store/auth';
import { uploadErrorText } from '@/lib/upload-error';

// The five languages the app ships UI translations for.
const LANGUAGE_LABELS: Partial<Record<DriverLanguage, string>> = {
  EN: 'English',
  UK: 'Українська',
  PL: 'Polski',
  LT: 'Lietuvių',
  RU: 'Русский',
};

export default function DriverSettingsScreen() {
  const { t, i18n } = useTranslation();
  const c = Colors[useColorScheme() ?? 'light'];
  const { mode: themeMode, setMode: setThemeMode } = useThemeMode();
  const THEME_OPTIONS: { key: ThemeMode; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'system', icon: 'phone-portrait-outline' },
    { key: 'light', icon: 'sunny-outline' },
    { key: 'dark', icon: 'moon-outline' },
  ];
  const insets = useSafeAreaInsets();
  // Shorter phones (e.g. Xiaomi Mi 9 SE) can't fit the whole settings page —
  // scale spacing/sizes down so it fits without a scroll on small screens.
  const { height: screenH } = useWindowDimensions();
  const compact = screenH < 880;
  const user = useUser();
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [language, setLanguage] = useState<DriverLanguage>(
    (user?.language as DriverLanguage | undefined) ?? 'EN',
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState<'upload' | 'delete' | null>(
    null,
  );
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [savedHint, setSavedHint] = useState(false);
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const currentStatus = (user?.status as DriverUserStatus | undefined) ?? 'ONLINE';

  // Notification feedback toggles — persisted per device, applied instantly.
  const sound = useAlertPrefs((s) => s.sound);
  const vibration = useAlertPrefs((s) => s.vibration);
  const setSound = useAlertPrefs((s) => s.setSound);
  const setVibration = useAlertPrefs((s) => s.setVibration);

  // Sync when the underlying user changes (e.g. after avatar upload).
  const [syncedUser, setSyncedUser] = useState(user);
  if (user !== syncedUser) {
    setSyncedUser(user);
    if (user) {
      setFirstName(user.firstName ?? '');
      setLastName(user.lastName ?? '');
      setLanguage((user.language as DriverLanguage | undefined) ?? 'EN');
    }
  }

  const isProfileDirty =
    firstName.trim() !== (user?.firstName ?? '') ||
    (lastName.trim() || null) !== (user?.lastName ?? null);
  const canSaveProfile =
    firstName.trim().length >= 1 && isProfileDirty && !savingProfile;

  const handleSaveProfile = async () => {
    if (!canSaveProfile) return;
    setSavingProfile(true);
    try {
      const me = await updateMe({
        firstName: firstName.trim(),
        lastName: lastName.trim() || null,
      });
      setUser(me);
      setSavedHint(true);
      setTimeout(() => setSavedHint(false), 2000);
    } catch (err) {
      Alert.alert(t('common.error'), t('settings.errors.saveProfile'));
      console.warn('[settings] updateMe failed', err);
    } finally {
      setSavingProfile(false);
    }
  };

  // Language applies immediately on pick — no Save needed. Switches the UI at
  // once (setAppLanguage) and persists to the backend in the background.
  const handleSelectLanguage = async (value: DriverLanguage) => {
    setLangPickerOpen(false);
    const current = (user?.language as DriverLanguage | undefined) ?? 'EN';
    setLanguage(value);
    if (value === current) return;
    setAppLanguage(value);
    try {
      const me = await updateMe({ language: value });
      setUser(me);
    } catch (err) {
      console.warn('[settings] language update failed', err);
      Alert.alert(t('common.error'), t('settings.errors.saveProfile'));
    }
  };

  const handlePickAvatar = async () => {
    if (avatarBusy) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        t('settings.errors.photoPermTitle'),
        t('settings.errors.photoPermBody'),
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setAvatarBusy('upload');
    try {
      const me = await uploadAvatar({
        uri: asset.uri,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
      });
      setUser(me);
    } catch (err) {
      Alert.alert(
        t('common.error'),
        uploadErrorText(err, t, t('settings.errors.uploadAvatar')),
      );
      console.warn('[settings] uploadAvatar failed', err);
    } finally {
      setAvatarBusy(null);
    }
  };

  const handleRemoveAvatar = async () => {
    if (avatarBusy) return;
    setAvatarBusy('delete');
    try {
      const me = await deleteAvatar();
      setUser(me);
    } catch (err) {
      Alert.alert(t('common.error'), t('settings.errors.deleteAvatar'));
      console.warn('[settings] deleteAvatar failed', err);
    } finally {
      setAvatarBusy(null);
    }
  };

  const handleLogout = () => {
    Alert.alert(t('settings.logoutConfirm.title'), t('settings.logoutConfirm.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.logoutConfirm.confirm'),
        style: 'destructive',
        onPress: logout,
      },
    ]);
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      t('settings.deleteAccountConfirm.title'),
      t('settings.deleteAccountConfirm.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.deleteAccountConfirm.confirm'),
          style: 'destructive',
          onPress: async () => {
            setDeletingAccount(true);
            try {
              await deleteAccount();
              // The token is dead the moment the request returns, so drop the
              // session rather than leaving the app on a screen that can no
              // longer fetch anything.
              logout();
            } catch (e: any) {
              // The server refuses on one business rule (last admin standing) —
              // show its message rather than a generic failure.
              const msg =
                e?.response?.data?.message ??
                t('settings.deleteAccountConfirm.error');
              Alert.alert(
                t('settings.deleteAccountConfirm.error'),
                Array.isArray(msg) ? msg[0] : String(msg),
              );
              setDeletingAccount(false);
            }
          },
        },
      ],
    );
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: c.background,
          // Reserve the Android nav bar so the content area ends above it.
          // With the tighter spacing below, the page fits without scrolling.
          paddingBottom:
            Platform.OS === 'android'
              ? Math.max(insets.bottom, compact ? 12 : 48)
              : 0,
        },
      ]}
    >
      <Stack.Screen options={{ title: t('settings.title') }} />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          flexGrow: 1,
          padding: compact ? Spacing.sm : Spacing.md,
          paddingBottom: compact ? Spacing.sm : Spacing.md,
          // Tighter on Android / small screens so everything clears the nav
          // bar without a scroll; roomier on iOS where there's more space.
          gap: compact
            ? Spacing.sm
            : Platform.OS === 'android'
              ? Spacing.sm
              : Spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Avatar block ─────────────────────────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.avatar.title')}>
          <View style={styles.avatarRow}>
            <View
              style={[
                styles.avatarWrap,
                compact && { width: 48, height: 48, borderRadius: 24 },
                { backgroundColor: c.muted },
              ]}
            >
              {user?.avatar ? (
                <ExpoImage
                  source={{ uri: user.avatar }}
                  style={styles.avatarImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Text
                  style={[
                    styles.avatarText,
                    { color: c.mutedForeground },
                  ]}
                >
                  {initials(user)}
                </Text>
              )}
              {avatarBusy && (
                <View style={styles.avatarBusy}>
                  <ActivityIndicator size="small" color={c.primary} />
                </View>
              )}
            </View>
            <View style={{ flex: 1, gap: Spacing.xs }}>
              <Text style={[styles.name, { color: c.foreground }]}>
                {fullName(user) || t('settings.driverFallback')}
              </Text>
              <Text
                style={[styles.role, { color: c.mutedForeground }]}
              >
                {user?.phone ?? user?.email ?? user?.role}
              </Text>
              <View style={styles.avatarButtons}>
                <Pressable
                  onPress={handlePickAvatar}
                  disabled={!!avatarBusy}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    {
                      backgroundColor: c.primary,
                      opacity: pressed || avatarBusy ? 0.7 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name="camera-outline"
                    size={14}
                    color={c.primaryForeground}
                  />
                  <Text
                    style={[
                      styles.actionText,
                      { color: c.primaryForeground },
                    ]}
                  >
                    {user?.avatar ? t('settings.avatar.change') : t('common.upload')}
                  </Text>
                </Pressable>
                {user?.avatar && (
                  <Pressable
                    onPress={handleRemoveAvatar}
                    disabled={!!avatarBusy}
                    style={({ pressed }) => [
                      styles.actionBtnOutline,
                      {
                        borderColor: c.border,
                        opacity: pressed || avatarBusy ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={14}
                      color={c.foreground}
                    />
                    <Text
                      style={[
                        styles.actionText,
                        { color: c.foreground },
                      ]}
                    >
                      {t('settings.avatar.remove')}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
        </SectionCard>

        {/* ── Status ───────────────────────────────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.status.title')}>
          <Pressable
            onPress={() => setStatusPickerOpen(true)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: c.card,
                borderColor: c.border,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <StatusDot
              user={user}
              isOnline
              size={12}
              ring={c.card}
            />
            <Text style={[styles.rowText, { color: c.foreground }]}>
              {t(`status.${currentStatus}`)}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={c.mutedForeground}
            />
          </Pressable>
        </SectionCard>

        {/* ── Name fields ──────────────────────────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.name.title')}>
          <View style={{ gap: Spacing.md }}>
            <FieldLabel colors={c}>{t('settings.name.first')}</FieldLabel>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: c.card,
                  borderColor: c.border,
                  color: c.foreground,
                },
              ]}
              value={firstName}
              onChangeText={setFirstName}
              placeholder={t('settings.name.firstPlaceholder')}
              placeholderTextColor={c.mutedForeground}
              autoCapitalize="words"
            />
            <FieldLabel colors={c}>{t('settings.name.last')}</FieldLabel>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: c.card,
                  borderColor: c.border,
                  color: c.foreground,
                },
              ]}
              value={lastName}
              onChangeText={setLastName}
              placeholder={t('settings.name.lastPlaceholder')}
              placeholderTextColor={c.mutedForeground}
              autoCapitalize="words"
            />
          </View>
        </SectionCard>

        {/* ── Save button + saved hint ─────────────────────────────── */}
        <View style={{ gap: Spacing.xs }}>
          <Pressable
            onPress={handleSaveProfile}
            disabled={!canSaveProfile}
            style={({ pressed }) => [
              styles.saveBtn,
              {
                backgroundColor: canSaveProfile ? c.primary : c.muted,
                opacity: pressed && canSaveProfile ? 0.85 : 1,
              },
            ]}
          >
            {savingProfile ? (
              <ActivityIndicator color={c.primaryForeground} />
            ) : (
              <Text
                style={[
                  styles.saveText,
                  {
                    color: canSaveProfile
                      ? c.primaryForeground
                      : c.mutedForeground,
                  },
                ]}
              >
                {t('settings.saveChanges')}
              </Text>
            )}
          </Pressable>
          {savedHint && (
            <Text
              style={[
                styles.savedHint,
                { color: c.primary },
              ]}
            >
              {t('settings.saved')}
            </Text>
          )}
        </View>

        {/* ── Language ─────────────────────────────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.language.title')}>
          <Pressable
            onPress={() => setLangPickerOpen(true)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: c.card,
                borderColor: c.border,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Ionicons
              name="language-outline"
              size={18}
              color={c.foreground}
            />
            <Text style={[styles.rowText, { color: c.foreground }]}>
              {LANGUAGE_LABELS[language] ?? 'English'}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={c.mutedForeground}
            />
          </Pressable>
        </SectionCard>

        {/* ── Theme (system / light / dark) ────────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.theme.title')}>
          <View style={styles.segment}>
            {THEME_OPTIONS.map((opt) => {
              const active = opt.key === themeMode;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setThemeMode(opt.key)}
                  style={[
                    styles.segmentBtn,
                    {
                      borderColor: c.border,
                      backgroundColor: active ? c.primary : 'transparent',
                    },
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={16}
                    color={active ? c.primaryForeground : c.mutedForeground}
                  />
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? c.primaryForeground : c.foreground },
                    ]}
                  >
                    {t(`settings.theme.${opt.key}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SectionCard>

        {/* ── Notifications (sound / vibration) ────────────────────── */}
        <SectionCard colors={c} compact={compact} title={t('settings.notifications.title')}>
          <View style={{ gap: Spacing.sm }}>
            <View style={[styles.row, { backgroundColor: c.card, borderColor: c.border }]}>
              <Ionicons name="volume-medium-outline" size={18} color={c.foreground} />
              <Text style={[styles.rowText, { color: c.foreground }]}>
                {t('settings.notifications.sound')}
              </Text>
              <Switch value={sound} onValueChange={setSound} trackColor={{ true: c.primary }} />
            </View>
            <View style={[styles.row, { backgroundColor: c.card, borderColor: c.border }]}>
              <Ionicons name="phone-portrait-outline" size={18} color={c.foreground} />
              <Text style={[styles.rowText, { color: c.foreground }]}>
                {t('settings.notifications.vibration')}
              </Text>
              <Switch value={vibration} onValueChange={setVibration} trackColor={{ true: c.primary }} />
            </View>
          </View>
        </SectionCard>

        {/* ── Reliable notifications (Android) — lock screen, DND for the
            alarm, battery. Renders nothing on iOS. ─────────────────── */}
        {Platform.OS === 'android' && (
          <SectionCard colors={c} compact={compact} title={t('settings.reliable.title')}>
            <ReliableNotifications colors={c} alarm />
          </SectionCard>
        )}

        {/* ── Logout block ─────────────────────────────────────────── */}
        <Pressable
          onPress={handleLogout}
          style={({ pressed }) => [
            styles.logoutBtn,
            {
              backgroundColor: c.card,
              borderColor: c.destructive ?? '#dc2626',
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Ionicons
            name="log-out-outline"
            size={18}
            color={c.destructive ?? '#dc2626'}
          />
          <Text
            style={[
              styles.logoutText,
              { color: c.destructive ?? '#dc2626' },
            ]}
          >
            {t('settings.logout')}
          </Text>
        </Pressable>

        {/* Account erasure. Store policy requires an in-app path to it, but it
            is a rare, irreversible action — so it sits below logout as plain
            muted text rather than competing with the real controls. */}
        <Pressable
          onPress={handleDeleteAccount}
          disabled={deletingAccount}
          hitSlop={8}
          style={({ pressed }) => [
            styles.deleteAccountBtn,
            { opacity: pressed || deletingAccount ? 0.6 : 1 },
          ]}
        >
          {deletingAccount ? (
            <ActivityIndicator size="small" color={c.mutedForeground} />
          ) : (
            <Text
              style={[styles.deleteAccountText, { color: c.mutedForeground }]}
            >
              {t('settings.deleteAccount')}
            </Text>
          )}
        </Pressable>

        {/* Store policy wants the privacy policy reachable from inside the
            app, not only from the listing. Opened in the system browser
            rather than a WebView, so the driver can see the real address of
            what they are reading. */}
        <View style={styles.legalRow}>
          <Pressable
            onPress={() => WebBrowser.openBrowserAsync(`${PRIVACY_URL}?lang=${i18n.language}`)}
            hitSlop={8}
          >
            <Text style={[styles.legalLink, { color: c.mutedForeground }]}>
              {t('settings.privacyPolicy')}
            </Text>
          </Pressable>
          <Text style={[styles.legalLink, { color: c.mutedForeground }]}>·</Text>
          <Pressable
            onPress={() => WebBrowser.openBrowserAsync(`${TERMS_URL}?lang=${i18n.language}`)}
            hitSlop={8}
          >
            <Text style={[styles.legalLink, { color: c.mutedForeground }]}>
              {t('settings.terms')}
            </Text>
          </Pressable>
        </View>
        <AppVersion color={c.mutedForeground} />
      </ScrollView>

      {/* ── Status picker — shared sheet with the full set of statuses
          (Online / Busy / Away / Sleep ▶ / Vacation ▶) ── */}
      <PresenceStatusSheet
        open={statusPickerOpen}
        onClose={() => setStatusPickerOpen(false)}
      />

      {/* ── Language picker modal ──────────────────────────────────── */}
      <Modal
        transparent
        visible={langPickerOpen}
        animationType="fade"
        onRequestClose={() => setLangPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setLangPickerOpen(false)}
        >
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: c.card,
                paddingBottom: bottomBarPadding(insets, Spacing.sm) + Spacing.xl,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text
              style={[styles.modalTitle, { color: c.foreground }]}
            >
              {t('settings.language.pick')}
            </Text>
            {(Object.entries(LANGUAGE_LABELS) as [DriverLanguage, string][]).map(
              ([value, label]) => {
                const selected = value === language;
                return (
                  <Pressable
                    key={value}
                    onPress={() => void handleSelectLanguage(value)}
                    style={({ pressed }) => [
                      styles.modalItem,
                      {
                        backgroundColor: selected
                          ? c.muted
                          : pressed
                            ? c.muted
                            : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={[styles.modalItemText, { color: c.foreground }]}
                    >
                      {label}
                    </Text>
                    {selected && (
                      <Ionicons
                        name="checkmark"
                        size={20}
                        color={c.primary}
                      />
                    )}
                  </Pressable>
                );
              },
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function SectionCard({
  title,
  children,
  colors: c,
  compact = false,
}: {
  title: string;
  children: React.ReactNode;
  colors: ThemeColors;
  compact?: boolean;
}) {
  return (
    <View style={{ gap: compact || Platform.OS === 'android' ? Spacing.xs : Spacing.sm }}>
      <Text style={[styles.sectionTitle, { color: c.mutedForeground }]}>
        {title.toUpperCase()}
      </Text>
      <View
        style={[
          styles.sectionBody,
          compact && { padding: Spacing.sm },
          { backgroundColor: c.card, borderColor: c.border },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

function FieldLabel({
  children,
  colors: c,
}: {
  children: React.ReactNode;
  colors: ThemeColors;
}) {
  return (
    <Text style={[styles.fieldLabel, { color: c.mutedForeground }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  sectionBody: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
  },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatarWrap: {
    width: Platform.OS === 'android' ? 60 : 72,
    height: Platform.OS === 'android' ? 60 : 72,
    borderRadius: Platform.OS === 'android' ? 30 : 36,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 24, fontWeight: '700' },
  avatarBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  name: { fontSize: 16, fontWeight: '700' },
  role: { fontSize: 13 },
  avatarButtons: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.sm,
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  actionText: { fontSize: 12, fontWeight: '600' },
  fieldLabel: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'android' ? 8 : 10,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  rowText: { flex: 1, fontSize: 15 },
  segment: { flexDirection: 'row', gap: Spacing.sm },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingVertical: 9,
  },
  segmentText: { fontSize: 13, fontWeight: '600' },
  saveBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: Radius.md,
  },
  saveText: { fontSize: 15, fontWeight: '700' },
  savedHint: { fontSize: 12, textAlign: 'center' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  logoutText: { fontSize: 15, fontWeight: '700' },
  deleteAccountBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    minHeight: 44,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  legalLink: { fontSize: 12, textDecorationLine: 'underline' },
  deleteAccountText: {
    fontSize: 13,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  modalTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.sm,
    textAlign: 'center',
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.sm,
  },
  modalItemText: { fontSize: 15 },
});
