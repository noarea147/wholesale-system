// Every language must have exactly the same message keys (and ICU placeholders) as English.
import { readFileSync } from "node:fs";

const load = (locale) => JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
const flatten = (object, prefix = "") =>
  Object.entries(object).flatMap(([key, value]) => (typeof value === "object" ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]));
const placeholders = (text) => [...text.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort().join(",");

const english = new Map(flatten(load("en")));
let problems = 0;
for (const locale of ["fr", "ar"]) {
  const other = new Map(flatten(load(locale)));
  for (const [key, text] of english) {
    if (!other.has(key)) (problems++, console.error(`${locale}: missing ${key}`));
    else if (placeholders(text) !== placeholders(other.get(key))) (problems++, console.error(`${locale}: placeholders differ in ${key}`));
  }
  for (const key of other.keys()) if (!english.has(key)) (problems++, console.error(`${locale}: extra ${key}`));
}
if (problems) process.exit(1);
console.log(`messages: ${english.size} keys, all languages complete`);
