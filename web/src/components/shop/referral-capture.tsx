"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useReferralCode } from "./shop-context";

/** `?ref=CODE` on any shop page: remember the partner's code for the checkout. */
export function ReferralCapture() {
  const ref = useSearchParams().get("ref");
  const [, setCode] = useReferralCode();
  useEffect(() => {
    if (ref && /^[A-Za-z0-9_-]{3,32}$/.test(ref)) setCode(ref.toUpperCase());
  }, [ref, setCode]);
  return null;
}
