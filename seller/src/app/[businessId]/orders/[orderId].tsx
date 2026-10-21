import type { StaffOrder } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Modal, ScrollView, Text, View } from "react-native";
import { Badge, Button, Card, colors, Field, Loading, Notice, Price } from "@/components/ui";
import { useApi } from "@/lib/api";
import { amendedLines, canGrow, nextStep, telLink, type Step } from "@/lib/desk";
import { errorText, t } from "@/lib/i18n";

export default function OrderScreen() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { businessId, orderId } = useLocalSearchParams<{ businessId: string; orderId: string }>();
  const desk = api.business(businessId).orders;
  const key = ["order", orderId];
  const order = useQuery({ queryKey: key, queryFn: () => desk.get(orderId) });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<null | "cancel" | "reject">(null);
  const [reason, setReason] = useState("");
  const [amending, setAmending] = useState(false);
  const [wanted, setWanted] = useState<Record<string, number>>({});

  const run = async (action: () => Promise<StaffOrder | void>, leave = false) => {
    setPending(true);
    setError(null);
    try {
      const updated = await action();
      if (updated) queryClient.setQueryData(key, updated);
      void queryClient.invalidateQueries({ queryKey: ["orders", businessId] });
      setAsking(null);
      setAmending(false);
      setReason("");
      if (leave) router.back();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPending(false);
    }
  };

  if (order.error) return <View style={{ padding: 16 }}><Notice text={errorText(order.error)} /></View>;
  if (!order.data) return <Loading />;
  const o = order.data;
  const step = nextStep(o);
  const open = o.status !== "COMPLETED" && o.status !== "CANCELLED";
  const coords = o.deliveryCoordinates;
  const changes = amendedLines(o.status, o.lines, wanted);
  const startAmending = () => {
    setWanted(Object.fromEntries(o.lines.map((line) => [line.variantId, line.quantity])));
    setReason("");
    setError(null);
    setAmending(true);
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: true, title: `#${o.number}` }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 140 }}>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <Badge text={t(`status_${o.status}`)} tone={o.status === "CANCELLED" ? "danger" : o.status === "COMPLETED" ? "success" : "warning"} />
          <Badge text={o.fulfilment.type === "DELIVERY" ? t("delivery") : t("pickup")} tone="brand" />
          {o.dispatch.escalated && <Badge text={t("escalated")} tone="danger" />}
        </View>
        {error && <Notice text={error} />}
        {o.status === "CANCELLED" && o.cancelReason && <Notice text={o.cancelReason} />}

        <Card>
          <Text style={{ color: colors.muted }}>{t("customer")}</Text>
          <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text }}>{o.contact.name}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={`${t("call")} ${o.contact.phone}`} variant="secondary" onPress={() => void Linking.openURL(telLink(o.contact.phone))} style={{ flex: 1 }} />
          </View>
          {o.fulfilment.deliveryAddress && (
            <>
              <Text style={{ color: colors.text }}>{o.fulfilment.deliveryAddress.address}, {o.fulfilment.deliveryAddress.city}</Text>
              {coords && (
                <Button
                  title={t("map")}
                  variant="secondary"
                  onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${coords.latitude},${coords.longitude}`)}
                />
              )}
            </>
          )}
          <Text style={{ color: colors.muted }}>{o.fulfilment.location.name}</Text>
        </Card>

        <Card>
          {o.lines.map((line) => (
            <View key={line.variantId} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={{ flex: 1, color: colors.text }}>
                <Text style={{ fontWeight: "700" }}>{line.quantity} × </Text>
                {line.productName} ({line.variantName})
              </Text>
              <Price money={line.lineTotal} />
            </View>
          ))}
          <View style={{ borderTopWidth: 1, borderColor: colors.border, marginTop: 6, paddingTop: 8, flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: colors.text }}>{t("toCollect")}</Text>
            <Price money={o.total} style={{ fontSize: 17, fontWeight: "700" }} />
          </View>
        </Card>
        {!!o.note && <Notice tone="brand" text={`${t("note")}: ${o.note}`} />}

        <Card>
          <Text style={{ color: colors.muted }}>{t("history")}</Text>
          {o.history.map((h, i) => (
            <Text key={i} style={{ color: colors.text }}>
              {new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {t(`status_${h.to}`)}
              {h.note ? ` — ${h.note}` : ""}
            </Text>
          ))}
        </Card>

        {open && (
          <View style={{ gap: 8 }}>
            {o.status === "PENDING" && o.fulfilment.type === "DELIVERY" && <Button title={t("passOn")} variant="secondary" onPress={() => setAsking("reject")} />}
            <Button title={t("amend")} variant="secondary" onPress={startAmending} />
            <Button title={t("cancelOrder")} variant="secondary" onPress={() => setAsking("cancel")} />
          </View>
        )}
      </ScrollView>

      {step && (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 32, backgroundColor: "#fff", borderTopWidth: 1, borderColor: colors.border }}>
          <Button title={t(`action_${step}`)} loading={pending} onPress={() => void run(() => desk[step as Step](orderId))} />
        </View>
      )}

      <Modal visible={amending} animationType="slide" transparent onRequestClose={() => setAmending(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.4)" }}>
          <ScrollView style={{ maxHeight: "90%", backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20 }} contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 12 }}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>{t("amend")}</Text>
            <Text style={{ color: colors.muted }}>{canGrow(o.status) ? t("amendHintOpen") : t("amendHintPrepared")}</Text>
            {error && <Notice text={error} />}
            {o.lines.map((line) => {
              const quantity = wanted[line.variantId] ?? line.quantity;
              return (
                <View key={line.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Text style={{ flex: 1, color: colors.text }}>{line.productName} ({line.variantName})</Text>
                  <Button title="−" variant="secondary" disabled={quantity === 0} onPress={() => setWanted({ ...wanted, [line.variantId]: quantity - 1 })} style={{ minWidth: 48 }} />
                  <Text accessibilityLabel={`${line.productName}: ${quantity}`} style={{ minWidth: 32, textAlign: "center", fontSize: 17, fontWeight: "700", color: colors.text }}>{quantity}</Text>
                  <Button
                    title="+"
                    variant="secondary"
                    disabled={!canGrow(o.status) && quantity >= line.quantity}
                    onPress={() => setWanted({ ...wanted, [line.variantId]: quantity + 1 })}
                    style={{ minWidth: 48 }}
                  />
                </View>
              );
            })}
            <Field label={t("reason")} value={reason} onChangeText={setReason} multiline />
            <Button
              title={t("amendSave")}
              disabled={!changes || changes.length === 0 || reason.trim().length < 3}
              loading={pending}
              onPress={() => void run(() => desk.amend(orderId, { lines: changes!, reason: reason.trim() }))}
            />
            <Button title={t("back")} variant="secondary" onPress={() => setAmending(false)} />
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={asking !== null} animationType="slide" transparent onRequestClose={() => setAsking(null)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.4)" }}>
          <View style={{ backgroundColor: "#fff", padding: 20, paddingBottom: 36, gap: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>{asking === "reject" ? t("passOn") : t("cancelOrder")}</Text>
            <Text style={{ color: colors.muted }}>{asking === "reject" ? t("passOnHint") : t("cancelHint")}</Text>
            {error && <Notice text={error} />}
            <Field label={t("reason")} value={reason} onChangeText={setReason} multiline />
            <Button
              title={asking === "reject" ? t("passOn") : t("cancelOrder")}
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={pending}
              onPress={() => void (asking === "reject" ? run(() => desk.reject(orderId, reason.trim()), true) : run(() => desk.cancel(orderId, reason.trim())))}
            />
            <Button title={t("back")} variant="secondary" onPress={() => setAsking(null)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}
