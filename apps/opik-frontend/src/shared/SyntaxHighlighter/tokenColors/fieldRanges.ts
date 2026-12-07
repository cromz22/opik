import { isMap, isScalar, parseDocument } from "yaml";

type Path = (string | number)[];
export type Interval = { from: number; to: number };
type TextField = { path: Path; text: string; argumentKey?: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function* textField(value: unknown, path: Path): Generator<TextField> {
  if (
    typeof value === "string" &&
    value.length &&
    value !== "[data URI omitted]"
  )
    yield { path, text: value };
}

// Inside argument data even keys such as "id" and "type" belong to the call.
function* argumentFields(value: unknown, path: Path): Generator<TextField> {
  if (Array.isArray(value)) {
    for (const [i, child] of value.entries())
      yield* argumentFields(child, [...path, i]);
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const childPath = [...path, key];
      if (key.length) yield { path: childPath, text: key, argumentKey: true };
      yield* argumentFields(child, childPath);
    }
  } else if (value !== undefined) {
    yield* textField(String(value), path);
  }
}

function* callFields(call: unknown, path: Path): Generator<TextField> {
  if (!isRecord(call)) return;
  yield* textField(call.name, [...path, "name"]);
  yield* argumentFields(call.arguments, [...path, "arguments"]);
}

function* contentFields(
  content: unknown,
  path: Path,
  output: boolean,
): Generator<TextField> {
  if (!Array.isArray(content)) {
    yield* textField(content, path);
    return;
  }
  for (const [i, part] of content.entries()) {
    const at = [...path, i];
    if (typeof part === "string") yield* textField(part, at);
    if (!isRecord(part) || part.omitted === true) continue;
    if (output && part.type === "toolCall") yield* callFields(part, at);
    else if (
      part.type === "text" ||
      (!output &&
        (part.type == null ||
          part.type === "input_text" ||
          part.type === "tool_error"))
    )
      yield* textField(part.text, [...at, "text"]);
    else if (!output && part.type === "thinking")
      yield* textField(part.thinking, [...at, "thinking"]);
  }
}

function* modelFields(payload: unknown): Generator<TextField> {
  if (!isRecord(payload) || payload.truncated === true) return;
  // Pi records assistant content blocks on output and provider messages on input.
  yield* contentFields(payload.content, ["content"], true);
  if (!Array.isArray(payload.messages)) return;
  for (const [i, message] of payload.messages.entries()) {
    if (!isRecord(message)) continue;
    const at = ["messages", i];
    yield* contentFields(message.content, [...at, "content"], false);
    if (message.role === "tool")
      yield* textField(message.name, [...at, "name"]);
    if (message.role === "developer" && Array.isArray(message.tools)) {
      for (const [j, tool] of message.tools.entries()) {
        if (!isRecord(tool) || !isRecord(tool.function)) continue;
        const spec = [...at, "tools", j];
        yield* textField(tool.type, [...spec, "type"]);
        for (const key of ["name", "description"])
          yield* textField(tool.function[key], [...spec, "function", key]);
        if (isRecord(tool.function.parameters))
          yield* argumentFields(tool.function.parameters, [
            ...spec,
            "function",
            "parameters",
          ]);
      }
    }
    if (message.role !== "assistant") continue;
    const reasoning =
      message.reasoning == null ? "reasoning_content" : "reasoning";
    yield* textField(message[reasoning], [...at, reasoning]);
    if (Array.isArray(message.tool_calls)) {
      for (const [j, call] of message.tool_calls.entries())
        if (isRecord(call))
          yield* callFields(call.function, [
            ...at,
            "tool_calls",
            j,
            "function",
          ]);
    }
  }
}

export const hasModelFields = (payload: unknown) =>
  !modelFields(payload).next().done;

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
  const doc = parseDocument(document, {
    schema: "failsafe",
    uniqueKeys: false,
  });
  return Array.from(modelFields(payload), ({ path, text, argumentKey }) => {
    let node = doc.getIn(path, true);
    if (argumentKey) {
      const parent = doc.getIn(path.slice(0, -1), true);
      node = isMap(parent)
        ? parent.items.find(({ key }) => isScalar(key) && key.value === text)
            ?.key
        : undefined;
    }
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
