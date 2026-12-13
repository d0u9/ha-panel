// Defines a custom element unless the tag already exists, so a module that
// runs twice (Vite hot reload) does not throw "already been used".
export function defineElement(tag: string, element: CustomElementConstructor) {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
