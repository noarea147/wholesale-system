import { Redirect } from "expo-router";
import { Loading } from "@/components/ui";
import { useSession } from "@/lib/api";

export default function Start() {
  const { status } = useSession();
  if (status === "loading") return <Loading />;
  return <Redirect href={status === "signedIn" ? "/businesses" : "/login"} />;
}
