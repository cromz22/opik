import { isScalar, parseDocument } from "yaml";

type Path = (string | number)[];
export type Interval = { from: number; to: number };
type TextField = { path: Path; text: string };

function messageFields(payload: object): TextField[] {
  const fields: TextField[] = [];
  function content(value: unknown, path: Path) {
    if (typeof value === "string") fields.push({ path, text: value });
    if (Array.isArray(value))
      value.forEach((part, i) => {
        if (
          ["text", "input_text", "output_text"].includes(part?.type) &&
          typeof part.text === "string"
        )
          fields.push({ path: [...path, i, "text"], text: part.text });
      });
  }
  if ("messages" in payload && Array.isArray(payload.messages))
    payload.messages.forEach((message, i) =>
      content(message?.content, ["messages", i, "content"]),
    );
  if ("content" in payload) content(payload.content, ["content"]);
  return fields;
}

const escapes: Record<string, string> = {
  "0": "\0",
  a: "\x07",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
  e: "\x1b",
  " ": " ",
  '"': '"',
  "/": "/",
  "\\": "\\",
  N: "\x85",
  _: "\xa0",
  L: "\u2028",
  P: "\u2029",
};

// One source interval per UTF-16 code unit. Serializer indentation and scalar
// delimiters have no corresponding code unit in the original message.
function scalarRanges(
  source: string,
  start: number,
  text: string,
  type?: string,
): Interval[] {
  const ranges: Interval[] = [];
  let cursor = 0;
  const record = (value: string, width: number) => {
    if (!text.startsWith(value, ranges.length))
      throw new Error("Scalar mismatch");
    for (let i = 0; i < value.length; i++)
      ranges.push({ from: start + cursor, to: start + cursor + width });
    cursor += width;
  };
  if (type === "BLOCK_LITERAL") {
    cursor = source.indexOf("\n") + 1;
    for (const match of text.matchAll(/([^\r\n]*)(\r\n|\n|$)/g)) {
      const [, line, ending] = match;
      if (!match[0]) break;
      const end = source.indexOf("\n", cursor);
      const displayed = source.slice(cursor, end < 0 ? source.length : end);
      const indent = displayed.length - line.length;
      if (
        indent < 0 ||
        !displayed.endsWith(line) ||
        !/^ *$/.test(displayed.slice(0, indent))
      )
        throw new Error("Block indentation mismatch");
      cursor += indent;
      for (const ch of line) record(ch, ch.length);
      if (ending) {
        if (end < 0) throw new Error("Missing line break");
        record(ending, 1);
      }
    }
  } else {
    const double = type === "QUOTE_DOUBLE";
    const single = type === "QUOTE_SINGLE";
    cursor = double || single ? 1 : 0;
    const end = source.length - cursor;
    while (cursor < end) {
      const ch = source[cursor];
      if (double && ch === "\\") {
        const escape = source[cursor + 1];
        if (escape in escapes) record(escapes[escape], 2);
        else {
          const size = { x: 2, u: 4, U: 8 }[escape];
          if (!size) throw new Error("Unknown escape");
          const digits = source.slice(cursor + 2, cursor + 2 + size);
          record(String.fromCodePoint(parseInt(digits, 16)), size + 2);
        }
      } else if (single && source.startsWith("''", cursor)) record("'", 2);
      else record(ch, 1);
    }
  }
  if (ranges.length !== text.length) throw new Error("Incomplete scalar");
  return ranges;
}

export function displayFields(
  payload: object,
  document: string,
  yaml: boolean,
) {
  if (!payload || typeof payload !== "object") return [];
  const doc = parseDocument(document, {
    schema: "failsafe",
    uniqueKeys: false,
  });
  return messageFields(payload).map(({ path, text }) => {
    const node = doc.getIn(path, true);
    try {
      if (!isScalar(node) || !node.range) throw new Error("Missing scalar");
      const [from, to] = node.range;
      const source = document.slice(from, to);
      const normalized = yaml ? text.replace(/\r\n/g, "\n") : text;
      const offsets = scalarRanges(source, from, normalized, node.type);
      if (normalized === text) return { text, offsets };
      const expanded: Interval[] = [];
      let i = 0;
      for (const match of text.matchAll(/\r\n|[\s\S]/g)) {
        if (match[0] === "\r\n") expanded.push(offsets[i]);
        expanded.push(offsets[i++]);
      }
      return { text, offsets: expanded };
    } catch {
      return { text, offsets: null };
    }
  });
}
