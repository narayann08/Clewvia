import { ts } from "ts-morph";
import { childrenOf } from "./tree";

/**
 * Whether a file declares or assigns its own `require`. If it does, a call to
 * it isn't provably Node's module loader, so none of its require() calls are
 * followed.
 *
 * It's a fact about the whole file. Scope isn't tracked: one declaration
 * anywhere, even inside a function, makes every require() in the file
 * unprovable. Absent beats approximate.
 */
export function declaresOwnRequire(file: ts.SourceFile): boolean {
  // `ambient` is whether an enclosing `declare` makes everything below it a
  // description of something that exists elsewhere, not a declaration here.
  const waiting: { node: ts.Node; ambient: boolean }[] = [{ node: file, ambient: false }];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const { node } = next;
    const ambient = next.ambient || isDeclare(node) || isTypeOnly(node);
    if (!ambient && bindsRequire(node)) return true;
    // require = loadPlugin: the name is no longer Node's loader either.
    if (writesRequire(node)) return true;
    for (const child of childrenOf(node)) waiting.push({ node: child, ambient });
  }
  return false;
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
