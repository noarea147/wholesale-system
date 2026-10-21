import { redirect } from "next/navigation";

export default async function BusinessHome({ params }: { params: Promise<{ businessId: string }> }) {
  redirect(`/dashboard/${(await params).businessId}/orders`);
}
