import { Ionicons } from "@expo/vector-icons";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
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

import { apiErrorMessage } from "@/lib/api-error";
import { OtpFallback } from "@/components/otp-fallback";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { MOCK_AUTH } from "@/lib/config";
import { useAuthStore } from "@/store/auth";

export default function OtpScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { phone = "", sms = "1" } = useLocalSearchParams<{
    phone?: string;
    sms?: string;
  }>();
  // Was an SMS sent on the way here? (No, when SMS is switched off.)
  const smsSent = sms !== "0";
  const c = Colors[useColorScheme() ?? "light"];
  const verifyOtp = useAuthStore((s) => s.verifyOtp);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // If we land here without a phone (e.g. dev-mode route restore), bounce
  // back to the phone screen so the user can request a code first.
  if (!phone) {
    return <Redirect href="/(auth)/phone" />;
  }

  const canSubmit = code.length === 6 && !submitting;

  const onSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await verifyOtp(phone, code);
      // Decide initial screen based on whether the driver has a truck assigned.
      // No truck → drop straight into the manager chat. With truck → Trip chat.
      const user = useAuthStore.getState().user;
      const target = user?.currentTruck ? "/(driver)/trip" : "/(driver)/chat";
      router.replace(target);
    } catch (e) {
      setError(
        e instanceof Error && e.message === "DRIVER_ONLY"
          ? t("auth.errors.driverOnly")
          : apiErrorMessage(e, t("auth.errors.invalidCode"), t),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.wrap, { backgroundColor: c.background }]}>
      <View style={[styles.iconWrap, { backgroundColor: c.muted }]}>
        <Ionicons
          name="shield-checkmark-outline"
          size={28}
          color={c.mutedForeground}
        />
      </View>
      <Text style={[styles.title, { color: c.foreground }]}>
        {t("auth.otp.title")}
      </Text>
      <Text style={[styles.sub, { color: c.mutedForeground }]}>
        {t(smsSent ? "auth.otp.subtitle" : "auth.otp.subtitlePick", {
          phone: phone || t("auth.otp.subtitleFallback"),
        })}
      </Text>
      <TextInput
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
        placeholder="••••••"
        placeholderTextColor={c.mutedForeground}
        keyboardType="number-pad"
        editable={!submitting}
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
      {MOCK_AUTH && (
        <Text style={[styles.hint, { color: c.mutedForeground }]}>
          {t("auth.otp.mockHint")}
        </Text>
      )}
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
            {t("auth.otp.verify")}
          </Text>
        )}
      </Pressable>

      <Pressable
        onPress={() => router.replace("/(auth)/phone")}
        disabled={submitting}
        style={({ pressed }) => [
          styles.linkBtn,
          { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <Text style={[styles.linkText, { color: c.mutedForeground }]}>
          {t("auth.otp.changePhone")}
        </Text>
      </Pressable>

      <OtpFallback
        phone={phone}
        smsSent={smsSent}
        disabled={submitting}
        c={c}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: Spacing.xl,
    // Tighter than the phone screen: the "didn't get the code?" options
    // below must fit without scrolling.
    paddingTop: 56,
    gap: Spacing.sm,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.sm,
  },
  title: { fontSize: 26, fontWeight: "700" },
  sub: { fontSize: 14, marginBottom: Spacing.sm },
  input: {
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    fontSize: 22,
    letterSpacing: 8,
    textAlign: "center",
  },
  hint: { fontSize: 12, textAlign: "center", marginTop: -Spacing.xs },
  error: { fontSize: 13 },
  btn: {
    paddingVertical: Spacing.md,
    alignItems: "center",
    marginTop: Spacing.sm,
  },
  btnText: { fontSize: 16, fontWeight: "700" },
  linkBtn: { alignItems: "center", paddingVertical: Spacing.sm },
  linkText: { fontSize: 13, fontWeight: "500" },
});
