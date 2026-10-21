import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateSdkContracts, SDK_CONTRACTS } from "../tools/sdk-contracts.js";
import { discoverRoutes } from "./route-discovery.js";

describe("SDK contract", () => {
  it("lists every route exactly once, and no route that does not exist", () => {
    const source = readFileSync(join(import.meta.dirname, "../src/contracts.ts"), "utf8");
    const table = source.slice(source.indexOf("export interface Endpoints {"));
    const declared = [...table.matchAll(/^ {2}"((?:GET|POST|PUT|PATCH|DELETE) [^"]+)":/gm)].map((m) => m[1]!);
    const actual = discoverRoutes().map((route) => `${route.method} ${route.path}`);

    expect(new Set(declared).size, "duplicate entries in Endpoints").toBe(declared.length);
    expect(declared.filter((key) => !actual.includes(key)), "in Endpoints but not a route").toEqual([]);
    expect(actual.filter((key) => !declared.includes(key)), "routes missing from Endpoints").toEqual([]);
  });

  it("matches the API (if this fails: run `npm run contracts` and review the diff)", () => {
    const generated = generateSdkContracts(join(import.meta.dirname, ".."));
    expect(readFileSync(SDK_CONTRACTS, "utf8")).toBe(generated);
  }, 60_000);
});
