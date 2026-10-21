import { isApiError } from "@commerce/sdk";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductView } from "@/components/shop/product-view";
import { serverApi } from "@/lib/api/server";

const getProduct = cache(async (slug: string, productSlug: string) => {
  try {
    return await (await serverApi()).shop(slug).product(productSlug);
  } catch (error) {
    if (isApiError(error) && error.status === 404) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string; productSlug: string }> }) {
  const { slug, productSlug } = await params;
  const { product } = await getProduct(slug, productSlug);
  return {
    title: product.name,
    description: product.description.slice(0, 160),
    openGraph: { title: product.name, images: product.images.slice(0, 1).map((i) => i.url) },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string; productSlug: string }> }) {
  const { slug, productSlug } = await params;
  return <ProductView key={productSlug} initial={await getProduct(slug, productSlug)} />;
}
