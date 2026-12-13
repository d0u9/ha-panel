import theme from "./tokens.css?inline";

export function mountTheme(shadow: ShadowRoot) {
  const document = shadow.ownerDocument;
  const Stylesheet = document.defaultView?.CSSStyleSheet ?? CSSStyleSheet;
  const stylesheet = new Stylesheet();
  stylesheet.replaceSync(theme);

  // Browsers register @property only at document scope. Keep selectors in the shadow root.
  const registrations = Array.from(stylesheet.cssRules, (rule) => rule.cssText)
    .filter((rule) => rule.startsWith("@property --tw-"))
    .join("\n");

  if (
    registrations &&
    !document.adoptedStyleSheets.some(
      (sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n") === registrations,
    )
  ) {
    const properties = new Stylesheet();
    properties.replaceSync(registrations);
    document.adoptedStyleSheets.push(properties);
  }

  shadow.adoptedStyleSheets = [stylesheet];
}
