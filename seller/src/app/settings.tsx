import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, Card, colors, Notice } from "@/components/ui";
import { useApi, useSession } from "@/lib/api";
import { t } from "@/lib/i18n";
import { disablePush, enablePush, type PushState } from "@/lib/push";

export default function Settings() {
  const api = useApi();
  const { user } = useSession();
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => {
    enablePush(api).then(setPush, () => setPush("off"));
  }, [api]);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ title: t("settings") }} />
      <Card>
        <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text }}>{user?.fullName}</Text>
        <Text style={{ color: colors.muted }}>{user?.email}</Text>
      </Card>
      <Card>
        <Text style={{ fontWeight: "600", color: colors.text }}>{t("notifications")}</Text>
        {push === "on" && <Text style={{ color: colors.success }}>{t("notificationsOn")}</Text>}
        {push === "off" && <Notice tone="warning" text={t("notificationsOff")} />}
        {push === "unavailable" && <Text style={{ color: colors.muted }}>{t("notificationsUnavailable")}</Text>}
      </Card>
      <Button title={t("switchBusiness")} variant="secondary" onPress={() => router.replace("/businesses")} />
      <Button
        title={t("signOut")}
        variant="danger"
        onPress={async () => {
          await disablePush(api);
          await api.auth.logout();
          router.replace("/login");
        }}
      />
    </ScrollView>
  );
}
