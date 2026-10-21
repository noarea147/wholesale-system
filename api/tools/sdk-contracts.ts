import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * Turns the API contract (src/contracts.ts, types derived from services and schemas) into plain,
 * self-contained TypeScript for the SDK: every alias expanded to the JSON shape clients receive.
 * Clients then type-check without the API's source tree, Prisma or Express.
 *
 * Refuses types that are `any` or `never` (a broken derivation), functions, and recursion.
 */
export function generateSdkContracts(apiRoot: string): string {
  const contractsFile = join(apiRoot, "src/contracts.ts");
  const config = ts.getParsedCommandLineOfConfigFile(join(apiRoot, "tsconfig.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    },
  });
  if (!config) throw new Error("tsconfig.json not readable");
  const program = ts.createProgram([contractsFile], config.options);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(contractsFile);
  if (!source) throw new Error(`${contractsFile} not found`);

  const problems = ts.getPreEmitDiagnostics(program, source);
  if (problems.length > 0) throw new Error(ts.formatDiagnostics(problems, { ...ts.sys, getCanonicalFileName: (f) => f, getNewLine: () => "\n" }));

  const moduleSymbol = checker.getSymbolAtLocation(source)!;
  const exported = checker.getExportsOfModule(moduleSymbol).filter((symbol) => {
    const declaration = symbol.declarations?.[0];
    const isType = declaration && (ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration));
    return isType && !declaration.typeParameters?.length; // generic helpers (Wire) are not part of the wire format
  });
  // Where a named contract type is used inside another, print its name instead of its shape.
  const names = new Map<ts.Type, string>();
  for (const symbol of exported) {
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    if (type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Union | ts.TypeFlags.Intersection) && !names.has(type)) {
      names.set(type, symbol.getName());
    }
  }

  const blocks: string[] = [];
  for (const symbol of exported) {
    const name = symbol.getName();
    const printer = new TypePrinter(checker, name, names);
    const body = printer.print(checker.getDeclaredTypeOfSymbol(symbol), "", true);
    const doc = ts.displayPartsToString(symbol.getDocumentationComment(checker));
    blocks.push(`${doc ? `/** ${doc.replace(/\n/g, "\n * ")} */\n` : ""}export type ${name} = ${body};`);
  }

  return [
    "// GENERATED from platform/api/src/contracts.ts — do not edit.",
    "// Regenerate with `npm run contracts` in platform/api (the API test suite fails while this file is stale).",
    "",
    blocks.join("\n\n"),
    "",
  ].join("\n");
}

class TypePrinter {
  private readonly stack = new Set<ts.Type>();

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly root: string,
    private readonly names: Map<ts.Type, string>,
  ) {}

  print(type: ts.Type, indent: string, isRoot = false): string {
    const named = this.names.get(type);
    if (named && !isRoot) return named;
    const f = type.flags;
    if (f & ts.TypeFlags.Any) this.fail("is `any`");
    if (f & ts.TypeFlags.Never) this.fail("is `never`");
    if (f & ts.TypeFlags.Unknown) return "unknown";
    if (f & ts.TypeFlags.String) return "string";
    if (f & ts.TypeFlags.Number) return "number";
    if (f & ts.TypeFlags.Boolean) return "boolean";
    if (f & ts.TypeFlags.Null) return "null";
    if (f & ts.TypeFlags.Undefined) return "undefined";
    if (f & ts.TypeFlags.StringLiteral) return JSON.stringify((type as ts.StringLiteralType).value);
    if (f & ts.TypeFlags.NumberLiteral) return String((type as ts.NumberLiteralType).value);
    if (f & ts.TypeFlags.BooleanLiteral) return this.checker.typeToString(type);
    if (type.isUnion()) return this.union(type.types, indent);

    if (this.stack.has(type)) this.fail("is recursive");
    this.stack.add(type);
    try {
      if (this.checker.isArrayType(type)) {
        const [element] = this.checker.getTypeArguments(type as ts.TypeReference);
        const printed = this.print(element!, indent);
        return /[|&]/.test(printed) && !printed.startsWith("{") ? `(${printed})[]` : `${printed}[]`;
      }
      if (this.checker.isTupleType(type)) {
        return `[${this.checker.getTypeArguments(type as ts.TypeReference).map((t) => this.print(t, indent)).join(", ")}]`;
      }
      if (f & ts.TypeFlags.Object || type.isIntersection()) return this.object(type, indent);
    } finally {
      this.stack.delete(type);
    }
    return this.fail(`has an unsupported type: ${this.checker.typeToString(type)}`);
  }

  private union(members: ts.Type[], indent: string): string {
    const printed = members.map((member) => this.print(member, indent));
    // `true | false` comes back as two literals.
    if (printed.includes("true") && printed.includes("false")) {
      printed.splice(printed.indexOf("true"), 1, "boolean");
      printed.splice(printed.indexOf("false"), 1);
    }
    return [...new Set(printed)].join(" | ");
  }

  private object(type: ts.Type, indent: string): string {
    if (type.getCallSignatures().length > 0) this.fail("contains a function");
    if (type.getSymbol()?.getName() === "Date") this.fail("contains a Date (send ISO strings)");

    const inner = `${indent}  `;
    const lines: string[] = [];
    for (const index of this.checker.getIndexInfosOfType(type)) {
      lines.push(`${inner}[key: ${this.checker.typeToString(index.keyType)}]: ${this.print(index.type, inner)};`);
    }
    for (const property of this.checker.getPropertiesOfType(type)) {
      const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
      const propertyType = this.checker.getTypeOfSymbol(property);
      // `x?: T` is stored as `T | undefined`: print it as `x?: T`.
      const printed =
        optional && propertyType.isUnion()
          ? this.union(propertyType.types.filter((t) => !(t.flags & ts.TypeFlags.Undefined)), inner)
          : this.print(propertyType, inner);
      const key = /^[A-Za-z_$][\w$]*$/.test(property.getName()) ? property.getName() : JSON.stringify(property.getName());
      lines.push(`${inner}${key}${optional ? "?" : ""}: ${printed};`);
    }
    return lines.length === 0 ? "Record<string, never>" : `{\n${lines.join("\n")}\n${indent}}`;
  }

  private fail(reason: string): never {
    throw new Error(`Contract type ${this.root} ${reason}`);
  }
}

const API_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The SDK's copy of the contract. */
export const SDK_CONTRACTS = join(API_ROOT, "../sdk/src/contracts.ts");


// CLI: `npm run contracts`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(SDK_CONTRACTS, generateSdkContracts(API_ROOT));
  console.log(`Wrote ${SDK_CONTRACTS}`);
}
