import { parse, type DefaultTreeAdapterMap } from 'parse5';
export type Node = DefaultTreeAdapterMap['node'];
export type Element = DefaultTreeAdapterMap['element'];
export const document = (html: string) => parse(html);
export const attr = (node: Element | undefined, name: string) =>
  node?.attrs.find((a) => a.name === name)?.value;
export const has = (node: Element, name: string) => attr(node, name) !== undefined;
export function elements(root: Node, predicate: (e: Element) => boolean): Element[] {
  const result: Element[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if ('tagName' in node && predicate(node)) result.push(node);
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
  return result;
}
export function text(root: Node | undefined): string {
  if (!root) return '';
  const parts: string[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.nodeName === '#text' && 'value' in node) parts.push(node.value);
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
  return parts.join('');
}
export const named = (root: Node, name: string) =>
  elements(root, (e) => attr(e, 'name') === name)[0];
export const byId = (root: Node, id: string) => elements(root, (e) => attr(e, 'id') === id)[0];
export const loginForm = (root: Node) => Boolean(named(root, 'password'));
export const twoFactor = (root: Node) =>
  elements(
    root,
    (e) =>
      ['twofa_code', 'otp'].includes(attr(e, 'name') ?? '') ||
      attr(e, 'autocomplete') === 'one-time-code',
  ).length > 0;
export function ancestors(node: Node): Element[] {
  const result: Element[] = [];
  let parent = 'parentNode' in node ? node.parentNode : null;
  while (parent) {
    if ('tagName' in parent) result.push(parent);
    parent = 'parentNode' in parent ? parent.parentNode : null;
  }
  return result;
}
