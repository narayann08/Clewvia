import { ts } from "ts-morph";
import type { EdgeKind } from "./contract";

export interface FoundImport {
  kind: EdgeKind;
  /** The literal specifier, or null when it isn't a literal string. */
  specifier: string | null;
  /** Source text of the specifier expression, for reporting a non-literal one. */
  text: string;
  line: number;
  /**
   * A require() in a file that declares its own `require`. The name no longer
   * provably means Node's module loader, so the call isn't followed. Always
   * false for any other kind.
   */
  shadowed: boolean;
}

// Four things become edges: a plain import, a re-export, a dynamic import and
// a require() call. Type-only imports count: the file really does depend on
// the other one. Every node is visited, not just top-level statements, so
// imports inside `declare module` and a require() inside a function both count.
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
  let declaresRequire = false;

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
      shadowed: false,
    });
  };

  // forEachChild visits in source order, so the list comes out in file order.
  // `ambient` is whether an enclosing `declare` makes everything below it a
  // description of something that exists elsewhere, not a declaration here.
  const visit = (node: ts.Node, ambient: boolean): void => {
    if (ts.isImportDeclaration(node)) {
      add("import", node.moduleSpecifier);
    } else if (ts.isExportDeclaration(node)) {
      // `export { a }` with no `from` re-exports nothing from another file.
      if (node.moduleSpecifier) add("re_export", node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        add("dynamic_import", node.arguments[0] ?? node);
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require" && node.arguments.length > 0) {
        // Only a direct call to a bare `require`. require.resolve(), module.require()
        // and TypeScript's `import x = require()` are other things, left alone.
        add("require", node.arguments[0]);
      }
    } else if (!ambient && !isDeclare(node) && !isTypeOnly(node) && bindsRequire(node)) {
      declaresRequire = true;
    } else if (writesRequire(node)) {
      // require = loadPlugin: the name is no longer Node's loader either.
      declaresRequire = true;
    }
    const inside = ambient || isDeclare(node) || isTypeOnly(node);
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(file, false);

  // Whether `require` is Node's is a fact about the whole file, so it's known
  // only after the walk. Scope isn't tracked: one declaration anywhere in the
  // file, even in a function, makes every require() in it unprovable. Absent
  // beats approximate.
  if (declaresRequire) {
    for (const entry of found) if (entry.kind === "require") entry.shadowed = true;
  }
  return found;
}

/**
 * A `declare const require` in a file says what the global is. It doesn't
 * make a new one. Parents aren't set on this tree, so the modifier is read
 * from the node itself, which for `declare const` is the statement above the
 * declaration.
 */
function isDeclare(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword) ?? false);
}

/**
 * Whether the node only describes a shape, so nothing named in it exists when
 * the code runs: `type F = (require: unknown) => void`, an interface's method,
 * or an overload signature with no body. Checked by kind rather than with
 * ts.isTypeNode, which reads parent pointers this tree doesn't have.
 */
function isTypeOnly(node: ts.Node): boolean {
  return (
    ts.isFunctionTypeNode(node) ||
    ts.isConstructorTypeNode(node) ||
    ts.isMethodSignature(node) ||
    ts.isCallSignatureDeclaration(node) ||
    ts.isConstructSignatureDeclaration(node) ||
    ts.isIndexSignatureDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    // `import type { X as require }`, or `import { type X as require }`: a
    // type, nothing at runtime. A type-only clause covers what's inside it.
    ((ts.isImportClause(node) || ts.isImportSpecifier(node) || ts.isImportEqualsDeclaration(node)) && node.isTypeOnly) ||
    ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)) &&
      node.body === undefined)
  );
}

/** Whether the node assigns to `require`: `require = f`, `[require] = list`, `require++`, `for (require of list)`. */
function writesRequire(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment && targetsRequire(node.left);
  }
  // for (require of plugins): each turn assigns to it.
  if ((ts.isForOfStatement(node) || ts.isForInStatement(node)) && !ts.isVariableDeclarationList(node.initializer)) {
    return targetsRequire(node.initializer);
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    const op = node.operator;
    return (op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken) && targetsRequire(node.operand);
  }
  return false;
}

/** Whether an assignment target is, or destructures into, `require`. */
function targetsRequire(target: ts.Node): boolean {
  // (require as Loader) = f writes the same binding: assertions are erased.
  if (
    ts.isParenthesizedExpression(target) ||
    ts.isAsExpression(target) ||
    ts.isSatisfiesExpression(target) ||
    ts.isNonNullExpression(target) ||
    ts.isTypeAssertionExpression(target)
  ) {
    return targetsRequire(target.expression);
  }
  if (ts.isIdentifier(target)) return target.text === "require";
  if (ts.isArrayLiteralExpression(target)) return target.elements.some(targetsRequire);
  if (ts.isSpreadElement(target) || ts.isSpreadAssignment(target)) return targetsRequire(target.expression);
  if (ts.isObjectLiteralExpression(target)) return target.properties.some(targetsRequire);
  if (ts.isShorthandPropertyAssignment(target)) return target.name.text === "require";
  if (ts.isPropertyAssignment(target)) return targetsRequire(target.initializer);
  if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) return targetsRequire(target.left);
  return false;
}

/** Whether the node declares a value called `require`. */
function bindsRequire(node: ts.Node): boolean {
  if (
    !(
      ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isClassDeclaration(node) ||
      ts.isClassExpression(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isModuleDeclaration(node) ||
      ts.isImportClause(node) ||
      ts.isImportSpecifier(node) ||
      ts.isNamespaceImport(node) ||
      ts.isImportEqualsDeclaration(node)
    )
  ) {
    return false;
  }
  return node.name !== undefined && ts.isIdentifier(node.name) && node.name.text === "require";
}

