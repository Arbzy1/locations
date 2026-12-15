/** Text a crafted import file, label or photo could try to smuggle into HTML. */
export const HOSTILE_STRINGS = [
  `<img src=x onerror=alert(1)>`,
  `<script>alert(1)</script>`,
  `"><svg onload=alert(1)>`,
  `' onmouseover='alert(1)`,
  `" onfocus="alert(1)" autofocus="`,
  "`onclick=alert(1)`",
  `<a href="javascript:alert(1)">x</a>`,
  `</div></button><iframe src=//example.com>`,
  `<!--<img src="--><img src=x onerror=alert(1)//">`,
  `&lt;img src=x onerror=alert(1)&gt;`,
  `\u202E<b>\u0000\uFEFF`,
  `<${"a".repeat(5000)}`,
  "$& $1 $` $'",
];

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*\/?>/g;
const ATTR = /([a-zA-Z-]+)(?:="([^"]*)")?/g;
const SAFE_TAGS = new Set(["a", "br", "button", "div", "img", "li", "p", "span", "strong", "ul"]);
const SAFE_ATTRS = new Set(["alt", "aria-label", "class", "data-angle", "data-color", "href", "rel", "src", "style", "target", "title", "type"]);

/**
 * What is wrong with a piece of HTML, or []. Only plain tags with double-quoted, known
 * attributes are accepted; any other "<" counts as a tag that got through.
 */
export function htmlProblems(html: string): string[] {
  const problems: string[] = [];
  const rest = html.replace(TAG, (_tag, _close, name: string, attrs: string) => {
    if (!SAFE_TAGS.has(name.toLowerCase())) problems.push(`tag <${name}>`);
    for (const [, attr, value = ""] of attrs.matchAll(ATTR)) {
      if (!SAFE_ATTRS.has(attr.toLowerCase())) problems.push(`attribute ${attr}`);
      if (attr === "href" && !/^(https:\/\/|\/(?!\/))/.test(value)) problems.push(`href ${value.slice(0, 40)}`);
      if (attr === "src" && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value)) problems.push(`src ${value.slice(0, 40)}`);
    }
    return "";
  });
  if (rest.includes("<")) problems.push(`stray < in ${rest.slice(rest.indexOf("<"), rest.indexOf("<") + 40)}`);
  return problems;
}
