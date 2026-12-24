import { Ionicons } from "@expo/vector-icons";
import axios from "axios";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { InsetScrollView } from "@/components/inset-list";
import {
  LANGUAGE_BAR_HEIGHT,
  LoginLanguagePicker,
} from "@/components/login-language-picker";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { apiErrorMessage } from "@/lib/api-error";
import { LOGIN_METHODS } from "@/lib/config";
import { cleanPhoneInput, isValidPhone } from "@/lib/phone-input";
import { useAuthStore } from "@/store/auth";

// Short "how to sign in" under the button, in this order.
const HELP_STEPS = ["number", "code", "noCode", "manager"] as const;

export default function PhoneScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const c = Colors[useColorScheme() ?? "light"];
  const insets = useSafeAreaInsets();
  const requestOtp = useAuthStore((s) => s.requestOtp);

  const [phone, setPhone] = useState("+48");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = phone.replace(/\D/g, "").length >= 9 && !submitting;

  const onSubmit = async () => {
    if (submitting) return;
    const clean = cleanPhoneInput(phone);
    // Checked here first: a number the server would refuse never leaves the
    // phone, the driver just gets the hint under the field.
    if (!isValidPhone(clean)) {
      setError(t("auth.errors.phoneFormat"));
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      // SMS switched off in this build: no code goes out yet — the code
      // screen lets the driver pick a method right away.
      if (LOGIN_METHODS.sms) await requestOtp(clean);
      router.push({
        pathname: "/(auth)/otp",
        params: { phone: clean, sms: LOGIN_METHODS.sms ? "1" : "0" },
      });
    } catch (e) {
      // Surface the real cause so the user can act: bad URL, server down, 400, etc.
      if (axios.isAxiosError(e)) {
        if (e.response?.status === 429) {
          // A code for this phone was issued under a minute ago (SMS, or
          // one the manager made) — it's still valid, go type it in.
          router.push({
            pathname: "/(auth)/otp",
            params: { phone: clean },
          });
        } else if (e.response) {
          // Always a string: the server's message can be nested
          // ({ message: { message: [...] } }) — rendering that object
          // crashed the app on iOS.
          setError(
            apiErrorMessage(
              e,
              t("auth.errors.server", { status: e.response.status }),
              t,
            ),
          );
        } else if (e.request) {
          setError(t("auth.errors.cannotReach"));
        } else {
          setError(e.message);
        }
      } else if (e instanceof Error) {
        setError(e.message);
      } else {
        setError(t("auth.errors.sendFailed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <InsetScrollView
        style={{ marginTop: insets.top + LANGUAGE_BAR_HEIGHT }}
        contentContainerStyle={styles.wrap}
        // The first tap on the button must send the code, not just hide the keyboard.
        keyboardShouldPersistTaps="handled"
        insetIOS
      >
        <View style={[styles.iconWrap, { backgroundColor: c.muted }]}>
          <Ionicons name="call-outline" size={36} color={c.mutedForeground} />
        </View>
        <Text style={[styles.title, { color: c.foreground }]}>
          {t("auth.phone.title")}
        </Text>
        <Text style={[styles.sub, { color: c.mutedForeground }]}>
          {t("auth.phone.subtitle")}
        </Text>
        <TextInput
          value={phone}
          // Typed or pasted: kept to digits and one leading "+" (a number
          // pasted over the prefilled "+48" doesn't become "+48+48…").
          onChangeText={(text) => {
            setPhone(cleanPhoneInput(text));
            if (error) setError(null);
          }}
          placeholder="+48500000000"
          placeholderTextColor={c.mutedForeground}
          keyboardType="phone-pad"
          style={[
            styles.input,
            {
              color: c.foreground,
              backgroundColor: c.card,
              borderColor: c.input,
              borderRadius: Radius.md,
            },
          ]}
        />
        {error && (
          <Text style={[styles.error, { color: c.destructive }]}>{error}</Text>
        )}
        <Pressable
          onPress={onSubmit}
          disabled={!canSubmit}
          style={({ pressed }) => [
            styles.btn,
            {
              backgroundColor: c.primary,
              opacity: !canSubmit ? 0.5 : pressed ? 0.85 : 1,
              borderRadius: Radius.md,
            },
          ]}
        >
          {submitting ? (
            <ActivityIndicator color={c.primaryForeground} />
          ) : (
            <Text style={[styles.btnText, { color: c.primaryForeground }]}>
              {t("auth.phone.sendCode")}
            </Text>
          )}
        </Pressable>

        <View
          style={[
            styles.help,
            { backgroundColor: c.card, borderColor: c.border, borderRadius: Radius.md },
          ]}
        >
          <Text style={[styles.helpTitle, { color: c.foreground }]}>
            {t("auth.phone.help.title")}
          </Text>
          {HELP_STEPS.map((key, i) => (
            <View key={key} style={styles.step}>
              <View style={[styles.stepNum, { backgroundColor: c.muted }]}>
                <Text style={[styles.stepNumText, { color: c.primary }]}>{i + 1}</Text>
              </View>
              <Text style={[styles.stepText, { color: c.mutedForeground }]}>
                {t(`auth.phone.help.${key}`, { button: t("auth.phone.sendCode") })}
              </Text>
            </View>
          ))}
        </View>
      </InsetScrollView>
      <LoginLanguagePicker />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    gap: Spacing.md,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.sm,
  },
  title: { fontSize: 26, fontWeight: "700" },
  sub: { fontSize: 14, marginBottom: Spacing.md },
  input: {
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    fontSize: 16,
  },
  error: { fontSize: 13, marginTop: -Spacing.xs },
  btn: {
    paddingVertical: Spacing.md,
    alignItems: "center",
    marginTop: Spacing.sm,
  },
  btnText: { fontSize: 16, fontWeight: "700" },
  help: {
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  helpTitle: { fontSize: 14, fontWeight: "700" },
  step: { flexDirection: "row", gap: Spacing.sm },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: { fontSize: 11, fontWeight: "700" },
  stepText: { flex: 1, fontSize: 13, lineHeight: 19 },
});
