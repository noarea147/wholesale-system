const FORMULA_START = /^[=+\-@\t\r]/;

/** Spreadsheets execute cells starting with = + - @; prefix them so an export can never run code. */
export function safeCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Reverse of safeCell, so an export → edit → import round-trip keeps the text identical. */
export function unsafeCell(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value.slice(1)) ? value.slice(1) : value;
}
