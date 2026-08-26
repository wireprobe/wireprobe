/**
 * Bounded, defensive element descriptor — `div#cargo.panel`.
 *
 * Shared by the Alpine scope labels (M4) and the Components detail header's
 * element descriptor (M5 §2): both want the same "which element is this"
 * summary, and neither may throw on a hostile element wrapper.
 */

const LABEL_MAX_CHARS = 160;
const OVERVIEW_CLASS_LIMIT = 3;
/**
 * An Alpine scope's selector is the answer to "which element is this", and on
 * a utility-CSS page the first three classes are `flex items-center gap-2` —
 * the three that identify nothing. A scope therefore keeps the whole class
 * list (still inside `LABEL_MAX_CHARS`) so the distinguishing class is in it
 * and the copy affordance yields something a developer can paste into a
 * selector. The three-class overview stays for the places that only need a
 * glance: the overlay's on-page label and the component detail header.
 */
const SCOPE_CLASS_LIMIT = 12;

const safeAttribute = (element: Element, name: string): string => {
  try {
    return element.getAttribute(name) ?? '';
  } catch {
    return '';
  }
};

function descriptor(element: Element, classLimit: number): string {
  let tag = 'element';
  let id = '';
  let classes = '';
  try {
    tag = element.tagName.toLowerCase() || tag;
    const rawId = safeAttribute(element, 'id').trim();
    if (rawId) id = `#${rawId.replace(/\s+/g, '-')}`;
    const rawClasses = safeAttribute(element, 'class').trim();
    if (rawClasses) {
      classes = `.${rawClasses.split(/\s+/).filter(Boolean).slice(0, classLimit).join('.')}`;
    }
  } catch {
    // The bounded fallback label is enough for a hostile element wrapper.
  }
  return `${tag}${id}${classes}`.slice(0, LABEL_MAX_CHARS);
}

export function elementLabel(element: Element): string {
  return descriptor(element, OVERVIEW_CLASS_LIMIT);
}

/** The same descriptor, keeping enough of the class list to identify the
 * element rather than only to hint at it (M5.2 §3). */
export function scopeSelector(element: Element): string {
  return descriptor(element, SCOPE_CLASS_LIMIT);
}
