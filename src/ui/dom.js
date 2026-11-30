/**
 * Tiny DOM helpers shared by the views.
 *
 * @module ui/dom
 */

/**
 * Collects all elements with a `data-ref` attribute below `root`, keyed by
 * that attribute. Views use this instead of scattered `querySelector` calls,
 * which keeps the HTML/JS contract in one visible place per view.
 *
 * @template {string} K
 * @param {ParentNode} root
 * @param {readonly K[]} names Refs the view expects; a missing one fails fast.
 * @returns {Record<K, HTMLElement>}
 */
export function collectRefs(root, names) {
  /** @type {Record<string, HTMLElement>} */
  const refs = {};
  for (const name of names) {
    const element = root.querySelector(`[data-ref="${name}"]`);
    if (!element) throw new Error(`Missing element [data-ref="${name}"]`);
    refs[name] = /** @type {HTMLElement} */ (element);
  }
  return /** @type {Record<K, HTMLElement>} */ (refs);
}

/**
 * Shows or hides an element via the `hidden` attribute.
 *
 * @param {HTMLElement} element
 * @param {boolean} visible
 */
export function setVisible(element, visible) {
  element.hidden = !visible;
}
