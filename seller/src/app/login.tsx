import { router, Stack } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { Button, colors, Field, Notice } from "@/components/ui";
import { useApi } from "@/lib/api";
import { errorText, t } from "@/lib/i18n";

export default function Login() {
  const api = useApi();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await api.auth.login({ email: email.trim(), password });
      router.replace("/businesses");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: t("signIn") }} />
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: "center" }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 4, marginBottom: 8 }}>
          <Text style={{ fontSize: 28, fontWeight: "700", color: colors.text }}>{t("appTitle")}</Text>
          <Text style={{ color: colors.muted }}>{t("signInHint")}</Text>
        </View>
        {error && <Notice text={error} />}
        <Field label={t("email")} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="username" />
        <Field label={t("password")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" onSubmitEditing={submit} />
        <Button title={t("signIn")} onPress={submit} loading={pending} disabled={!email || !password} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
