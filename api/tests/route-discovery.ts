import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Lists the API's routes by reading the source: the mounts in app.ts (`mount(app, prefix, fn(...))`)
 * and the `router.<method>("path"` calls inside each routes function. No list to keep in sync.
 * Paths are written like the metrics labels: "/businesses/:businessId/products/:productId".
 */

const SRC = join(import.meta.dirname, "../src");

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

export function discoverRoutes(): Route[] {
  const bodies = new Map<string, string>();
  for (const file of filesUnder(join(SRC, "modules")).filter((f) => f.endsWith(".routes.ts"))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/export function (\w+)\([^]*?\n}\n/g)) bodies.set(match[1]!, match[0]);
  }

  const app = readFileSync(join(SRC, "app.ts"), "utf8");
  const routes: Route[] = [];
  for (const [, prefix, fn] of app.matchAll(/mount\(\s*app,\s*"([^"]*)",\s*(\w+)\(/g)) {
    const body = bodies.get(fn!);
    if (!body) throw new Error(`Routes function ${fn} not found`);
    for (const [, method, path] of body.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]*)"/g)) {
      const base = prefix === "/" ? "" : prefix!;
      routes.push({ method: method!.toUpperCase() as Route["method"], path: path === "/" ? base || "/" : `${base}${path}` });
    }
  }
  return routes;
}
