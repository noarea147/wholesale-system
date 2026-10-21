import { useQuery } from "@tanstack/react-query";
import { Redirect, router, Stack } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { Badge, Button, Card, colors, Loading, Notice } from "@/components/ui";
import { useApi, useSession } from "@/lib/api";
import { errorText, t } from "@/lib/i18n";
import { disablePush } from "@/lib/push";

export default function Businesses() {
  const api = useApi();
  const { status } = useSession();
  const list = useQuery({ queryKey: ["my-businesses"], queryFn: () => api.businesses.list(), enabled: status === "signedIn" });

  if (status === "signedOut") return <Redirect href="/login" />;
  if (list.isLoading || status === "loading") return <Loading />;
  // One business (the usual case for staff): go straight to its desk.
  if (list.data?.length === 1) return <Redirect href={`/${list.data[0]!.id}`} />;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t("businesses") }} />
      <FlatList
        data={list.data ?? []}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
        ListHeaderComponent={list.error ? <Notice text={errorText(list.error)} /> : undefined}
        ListEmptyComponent={<Text style={{ color: colors.muted, textAlign: "center", marginTop: 32 }}>{t("noBusiness")}</Text>}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/${item.id}`)}>
            <Card>
              <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text }}>{item.name}</Text>
              {item.myRole && <Badge text={item.myRole} />}
            </Card>
          </Pressable>
        )}
        ListFooterComponent={
          <Button
            title={t("signOut")}
            variant="secondary"
            style={{ marginTop: 24 }}
            onPress={async () => {
              await disablePush(api);
              await api.auth.logout();
              router.replace("/login");
            }}
          />
        }
      />
    </View>
  );
}
