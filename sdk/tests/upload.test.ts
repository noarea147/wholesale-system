import { describe, expect, it } from "vitest";
import type { Http } from "../src/http";
import { BusinessApi } from "../src/resources/business";

/** The direct-to-provider upload, with the API and the provider both faked. */
function setup(instructions: object, providerStatus = 200) {
  const apiCalls: { route: string; args: unknown }[] = [];
  const http = {
    data: async (route: string, args: unknown) => {
      apiCalls.push({ route, args });
      return route.endsWith("/uploads")
        ? { upload: { id: "up-1" }, instructions }
        : { id: "up-1", url: "https://cdn.example.com/up-1.webp", width: 800, height: 600 };
    },
  } as unknown as Http;
  const providerCalls: { url: string; init: RequestInit }[] = [];
  const provider: typeof fetch = async (url, init) => {
    providerCalls.push({ url: String(url), init: init ?? {} });
    return new Response(null, { status: providerStatus });
  };
  return { api: new BusinessApi(http, "biz-1"), apiCalls, providerCalls, provider };
}

describe("uploadImage", () => {
  it("posts a signed form (Cloudinary) with the file last, then has the API verify it", async () => {
    const { api, apiCalls, providerCalls, provider } = setup({
      method: "POST",
      url: "https://api.cloudinary.com/v1_1/demo/image/upload",
      fields: { signature: "sig", timestamp: "1", public_id: "biz-1/products/up-1" },
      fileField: "file",
    });
    const image = await api.uploadImage(new Blob(["fake"], { type: "image/webp" }), "image/webp", provider);

    expect(apiCalls.map((c) => c.route)).toEqual(["POST /businesses/:businessId/uploads", "POST /businesses/:businessId/uploads/:uploadId/complete"]);
    expect(apiCalls[0]!.args).toMatchObject({ body: { purpose: "PRODUCT_IMAGE", contentType: "image/webp" } });
    const form = providerCalls[0]!.init.body as FormData;
    expect([...form.keys()]).toEqual(["signature", "timestamp", "public_id", "file"]);
    expect(image.id).toBe("up-1");
  });

  it("puts the bytes to a presigned URL (S3) with the signed headers", async () => {
    const { api, providerCalls, provider } = setup({ method: "PUT", url: "https://bucket.s3/key?X-Amz-Signature=x", headers: { "Content-Type": "image/png" } });
    await api.uploadImage(new Blob(["png"], { type: "image/png" }), "image/png", provider);
    expect(providerCalls[0]!.init).toMatchObject({ method: "PUT", headers: { "Content-Type": "image/png" } });
  });

  it("stops (and never completes) when the provider refuses the file", async () => {
    const { api, apiCalls, provider } = setup({ method: "PUT", url: "https://bucket.s3/key", headers: {} }, 403);
    await expect(api.uploadImage(new Blob(["x"]), "image/png", provider)).rejects.toThrow(/refused the upload \(HTTP 403\)/);
    expect(apiCalls).toHaveLength(1);
  });
});
