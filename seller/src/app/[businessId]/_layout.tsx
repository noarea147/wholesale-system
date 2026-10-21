import { Stack, useLocalSearchParams } from "expo-router";
import { useLiveOrders } from "@/lib/live";

export default function BusinessLayout() {
  const { businessId } = useLocalSearchParams<{ businessId: string }>();
  useLiveOrders(businessId);
  return <Stack screenOptions={{ headerShown: false }} />;
}
