import { isApiError } from "@commerce/sdk";
import { notFound } from "next/navigation";
import { cache } from "react";
import { serverApi } from "./server";

/** The shop, once per request (layout and page share it). Unknown or suspended shops → 404 page. */
export const getShop = cache(async (slug: string) => {
  try {
    return await (await serverApi()).shop(slug).info();
  } catch (error) {
    if (isApiError(error) && error.status === 404) notFound();
    throw error;
  }
});
