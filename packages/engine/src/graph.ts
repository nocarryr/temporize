export function findStronglyConnectedComponents<Node>(
  nodes: Iterable<Node>,
  adjacent: (node: Node) => Iterable<Node>,
): Map<Node, number> {
  let nextIndex = 0;
  let nextComponent = 0;
  const indexByNode = new Map<Node, number>();
  const lowLinkByNode = new Map<Node, number>();
  const stack: Node[] = [];
  const onStack = new Set<Node>();
  const componentByNode = new Map<Node, number>();

  const visit = (node: Node): void => {
    const index = nextIndex++;
    indexByNode.set(node, index);
    lowLinkByNode.set(node, index);
    stack.push(node);
    onStack.add(node);

    for (const neighbor of adjacent(node)) {
      const neighborIndex = indexByNode.get(neighbor);
      if (neighborIndex === undefined) {
        visit(neighbor);
        const neighborLowLink = lowLinkByNode.get(neighbor);
        if (neighborLowLink === undefined) {
          throw new Error("A visited graph node must have a low-link value.");
        }
        lowLinkByNode.set(
          node,
          Math.min(lowLinkByNode.get(node)!, neighborLowLink),
        );
      } else if (onStack.has(neighbor)) {
        lowLinkByNode.set(
          node,
          Math.min(lowLinkByNode.get(node)!, neighborIndex),
        );
      }
    }

    if (lowLinkByNode.get(node) === index) {
      while (true) {
        const member = stack.pop();
        if (member === undefined) {
          throw new Error("A strongly connected component must not be empty.");
        }
        onStack.delete(member);
        componentByNode.set(member, nextComponent);
        if (member === node) {
          break;
        }
      }
      nextComponent += 1;
    }
  };

  for (const node of nodes) {
    if (!indexByNode.has(node)) {
      visit(node);
    }
  }

  return componentByNode;
}
