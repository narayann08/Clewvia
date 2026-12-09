import { ts } from "ts-morph";
import { readRepositoryFile } from "../read";

// What adapters share for reading code and manifests. Syntax only, with no
// type checking: a fact an adapter takes from here is written in the file.

/**
 * The file's syntax tree. The script kind (TS, TSX, JS, JSX) comes from the
 * name. Parent pointers cost time and are only set when asked for.
 */
export function parseSyntax(path: string, text: string, { parents = false } = {}): ts.SourceFile {
  return ts.createSourceFile(
    path,
    text,
    { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone },
    parents,
  );
}

export function lineOf(file: ts.SourceFile, node: ts.Node): number {
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}

/** A string written out in full, or null for anything that's computed. */
export function literalString(node: ts.Node): string | null {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null;
}

/** Parentheses, `await`, `as`, `!` and `satisfies` around an expression, taken off. */
export function bare(node: ts.Expression): ts.Expression {
  let current = node;
  for (;;) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAwaitExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current)
    ) {
      current = current.expression;
    } else {
      return current;
    }
  }
}

/** The identifiers a declaration binds, through any destructuring: `export const { GET, POST } = handlers`. */
export function boundNames(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundNames(element.name) : []));
}

/** Every element a literal string, or null. */
export function literalStrings(node: ts.Node): string[] | null {
  if (!ts.isArrayLiteralExpression(node)) return null;
  const values: string[] = [];
  for (const element of node.elements) {
    const value = literalString(element);
    if (value === null) return null;
    values.push(value);
  }
  return values;
}

/** The directives at the top of a module, such as "use server", in order. */
export function moduleDirectives(file: ts.SourceFile): string[] {
  const found: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    found.push(statement.expression.text);
  }
  return found;
}

/** Whether the root package.json lists any of these among its dependencies or devDependencies. */
export function rootDependsOn(root: string, names: readonly string[]): boolean {
  const text = readRepositoryFile(root, `${root}/package.json`);
  if (text === undefined) return false;
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    // A manifest that doesn't parse says nothing about any framework.
    return false;
  }
  if (typeof manifest !== "object" || manifest === null) return false;
  return ["dependencies", "devDependencies"].some((field) => {
    const deps: unknown = Reflect.get(manifest, field);
    return typeof deps === "object" && deps !== null && names.some((name) => Object.hasOwn(deps, name));
  });
}
