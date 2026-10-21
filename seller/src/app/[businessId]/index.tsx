import type { StaffOrder } from "@commerce/sdk";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { Badge, Card, colors, Loading, Notice, Price } from "@/components/ui";
import { useApi } from "@/lib/api";
import { minutesLeft, TAB_STATUSES, type Tab } from "@/lib/desk";
import { errorText, t } from "@/lib/i18n";
import { enablePush, type PushState } from "@/lib/push";

function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function OrderRow({ order, businessId, now }: { order: StaffOrder; businessId: string; now: number }) {
  const left = order.status === "PENDING" ? minutesLeft(order.dispatch.confirmBy, now) : null;
  const items = order.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/${businessId}/orders/${order.id}`)}>
      <Card style={order.dispatch.escalated ? { borderColor: colors.danger } : undefined}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>#{order.number}</Text>
          <Price money={order.total} style={{ fontSize: 17, fontWeight: "700" }} />
        </View>
        <Text style={{ color: colors.text }}>{order.contact.name}</Text>
        <Text style={{ color: colors.muted }}>
          {order.fulfilment.location.name} · {t("items", { count: items })}
          {order.fulfilment.deliveryAddress?.city ? ` → ${order.fulfilment.deliveryAddress.city}` : ""}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Badge text={order.fulfilment.type === "DELIVERY" ? t("delivery") : t("pickup")} tone="brand" />
          {order.status !== "PENDING" && <Badge text={t(`status_${order.status}`)} />}
          {order.pricing === "WHOLESALE" && <Badge text={t("trade")} />}
          {order.dispatch.escalated && <Badge text={t("escalated")} tone="danger" />}
          {left !== null && <Badge text={left > 0 ? t("confirmWithin", { minutes: left }) : t("overdue")} tone={left <= 3 ? "danger" : "warning"} />}
        </View>
      </Card>
    </Pressable>
  );
}

export default function Desk() {
  const api = useApi();
  const { businessId } = useLocalSearchParams<{ businessId: string }>();
  const [tab, setTab] = useState<Tab>("new");
  const now = useNow(15_000);
  const [push, setPush] = useState<PushState | null>(null);
  const business = useQuery({ queryKey: ["business", businessId], queryFn: () => api.business(businessId).get() });

  useEffect(() => {
    enablePush(api).then(setPush, () => setPush("off"));
  }, [api]);

  // One request per status of the tab, merged newest first.
  const orders = useQuery({
    queryKey: ["orders", businessId, tab],
    queryFn: async () => {
      const pages = await Promise.all(TAB_STATUSES[tab].map((status) => api.business(businessId).orders.list({ status, limit: 50 })));
      return pages.flatMap((p) => p.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    refetchInterval: 60_000,
  });
  const list = orders.data ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: true, title: business.data?.name ?? t("appTitle"), headerRight: () => (
        <Pressable accessibilityRole="button" onPress={() => router.push("/settings")}><Text style={{ color: colors.brand, fontSize: 16 }}>{t("settings")}</Text></Pressable>
      ) }} />
      <View style={{ flexDirection: "row", padding: 12, gap: 8 }} accessibilityRole="tablist">
        {(["new", "active", "done"] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
            onPress={() => setTab(key)}
            style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: tab === key ? colors.text : "#fff", borderWidth: 1, borderColor: colors.border }}
          >
            <Text style={{ color: tab === key ? "#fff" : colors.text, fontWeight: "600" }}>{t(`tabs_${key}`)}</Text>
          </Pressable>
        ))}
      </View>
      {push === "off" && <View style={{ paddingHorizontal: 12 }}><Notice tone="warning" text={t("notificationsOff")} /></View>}
      {orders.isLoading ? (
        <Loading />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={orders.isRefetching} onRefresh={() => void orders.refetch()} />}
          ListHeaderComponent={orders.error ? <Notice text={errorText(orders.error)} /> : undefined}
          ListEmptyComponent={<Text style={{ color: colors.muted, textAlign: "center", marginTop: 40 }}>{t("noOrders")}</Text>}
          renderItem={({ item }) => <OrderRow order={item} businessId={businessId} now={now} />}
        />
      )}
    </View>
  );
}
