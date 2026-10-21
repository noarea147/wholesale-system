import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * DejaVu Sans, embedded in every document. pdfkit's built-in fonts only cover Latin-1 and silently
 * drop anything else (— ’ € ŷ, Arabic or Cyrillic names), which a legal document must not do.
 * Read once; pdfkit embeds only the glyphs used.
 */
const require = createRequire(import.meta.url);
let fonts: { regular: Buffer; bold: Buffer } | undefined;

export function documentFonts() {
  fonts ??= {
    regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
    bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
  };
  return fonts;
}
