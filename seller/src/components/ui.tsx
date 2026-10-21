import type { Money } from "@commerce/sdk";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { formattingLocale } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";

export const colors = {
  brand: "#1f57c7",
  brandSoft: "#eef6ff",
  text: "#0f172a",
  muted: "#64748b",
  border: "#e2e8f0",
  bg: "#f8fafc",
  danger: "#dc2626",
  dangerSoft: "#fef2f2",
  success: "#047857",
  successSoft: "#ecfdf5",
  warning: "#b45309",
  warningSoft: "#fffbeb",
};

export function Button({
  title,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const palette = {
    primary: { bg: colors.brand, fg: "#fff", border: colors.brand },
    secondary: { bg: "#fff", fg: colors.text, border: colors.border },
    danger: { bg: colors.danger, fg: "#fff", border: colors.danger },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: palette.bg, borderColor: palette.border, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={palette.fg} /> : <Text style={[styles.buttonText, { color: palette.fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Badge({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "brand" | "success" | "warning" | "danger" }) {
  const palette = {
    neutral: ["#f1f5f9", "#334155"],
    brand: [colors.brandSoft, colors.brand],
    success: [colors.successSoft, colors.success],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
  }[tone];
  return (
    <View style={{ backgroundColor: palette[0], borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" }}>
      <Text style={{ color: palette[1], fontSize: 12, fontWeight: "600" }}>{text}</Text>
    </View>
  );
}

export function Notice({ text, tone = "danger" }: { text: string; tone?: "danger" | "warning" | "brand" }) {
  const bg = tone === "danger" ? colors.dangerSoft : tone === "warning" ? colors.warningSoft : colors.brandSoft;
  const fg = tone === "danger" ? colors.danger : tone === "warning" ? colors.warning : colors.brand;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: bg, borderRadius: 10, padding: 12 }}>
      <Text style={{ color: fg }}>{text}</Text>
    </View>
  );
}

export function Price({ money, style }: { money: Money; style?: object }) {
  return <Text style={[{ fontVariant: ["tabular-nums"], color: colors.text }, style]}>{formatMoney(money, formattingLocale())}</Text>;
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
      <ActivityIndicator color={colors.brand} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "600" },
  label: { fontSize: 14, fontWeight: "500", color: "#334155" },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, backgroundColor: "#fff", color: colors.text },
  card: { backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 8 },
});
