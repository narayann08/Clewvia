import { ts } from "ts-morph";
import type { EdgeKind } from "./contract";

export interface FoundImport {
  kind: EdgeKind;
  /** The literal specifier, or null when it isn't a literal string. */
  specifier: string | null;
  /** Source text of the specifier expression, for reporting a non-literal one. */
  text: string;
  line: number;
}

// Three things become edges: a plain import, a re-export, and a dynamic
// import of a literal string. Type-only imports count: the file really does
// depend on the other one. require() is a later phase. Every node is visited,
// not just top-level statements, so imports inside `declare module` count.
//
// This walks the compiler's own syntax tree, from the TypeScript that ts-morph
// bundles, rather than ts-morph's wrapped nodes: wrapping every node made
// parsing several times slower and nothing here needs the wrappers.
export function importsIn(path: string, text: string): FoundImport[] {
  // The script kind (TS, TSX, JS, JSX) comes from the file name.
  const file = ts.createSourceFile(path, text, {
    languageVersion: ts.ScriptTarget.Latest,
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
  });
  const found: FoundImport[] = [];

  const add = (kind: EdgeKind, specifier: ts.Node) => {
    // A template literal with no substitutions is as literal as a quoted string.
    const literal =
      ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier)
        ? specifier.text
        : null;
    const start = specifier.getStart(file);
    found.push({
      kind,
      specifier: literal,
      text: specifier.getText(file),
      line: file.getLineAndCharacterOfPosition(start).line + 1,
    });
  };

  // forEachChild visits in source order, so the list comes out in file order.
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      add("import", node.moduleSpecifier);
    } else if (ts.isExportDeclaration(node)) {
      // `export { a }` with no `from` re-exports nothing from another file.
      if (node.moduleSpecifier) add("re_export", node.moduleSpecifier);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      add("dynamic_import", node.arguments[0] ?? node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
