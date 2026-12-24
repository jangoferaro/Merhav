/**
 * Browser translation (Google Translate in Chrome, Safari's translate) wraps text in <font> tags behind
 * React's back. React then removes or inserts next to a node that is no longer where it left it,
 * the browser throws NotFoundError, and the whole page goes blank. An owner who reads the app in
 * another language must not lose it: those two calls skip the moved node instead of throwing.
 */
export function guardAgainstPageTranslation() {
  if (typeof Node !== "function" || !Node.prototype) return;
  const removeChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child;
    return removeChild.call(this, child) as T;
  };
  const insertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (ref && ref.parentNode !== this) return insertBefore.call(this, node, null) as T;
    return insertBefore.call(this, node, ref) as T;
  };
}
