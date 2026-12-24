import { ts } from "ts-morph";

/**
 * Visits a node and everything under it, in source order. A loop rather than
 * a function calling itself: a string joined from thousands of pieces nests as
 * deep as it is long, and would run out of stack.
 */
export function walkTree(root: ts.Node, visit: (node: ts.Node) => void): void {
  const waiting = [root];
  for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
    visit(node);
    // Last first, so the first is the next one visited.
    for (const child of childrenOf(node).reverse()) waiting.push(child);
  }
}

export function childrenOf(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  // A block: forEachChild stops at the first child whose callback returns anything.
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}
