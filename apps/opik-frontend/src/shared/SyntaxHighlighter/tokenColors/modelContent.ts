type Path = (string | number)[];
type TextField = { path: Path; text: string; argumentKey?: boolean };

// Strings supply viewer punctuation and labels. Only fields have model token IDs.
type Part = string | TextField;
type Section = Iterable<Part>;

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

// Empty sections add no separator to the transcript.
function* join(
  sections: Iterable<Section>,
  separator: string,
): Generator<Part> {
  let hasContent = false;
  for (const section of sections) {
    let start = true;
    for (const part of section) {
      if (start && hasContent) yield separator;
      start = false;
      hasContent = true;
      yield part;
    }
  }
}

function* labeled(label: string, content: Section): Generator<Part> {
  let first = true;
  for (const part of content) {
    if (first) yield label;
    first = false;
    yield part;
  }
}

function* argumentsText(
  value: unknown,
  path: Path,
  indent = "",
): Generator<Part> {
  if (Array.isArray(value) || isRecord(value)) {
    const array = Array.isArray(value);
    const entries = Object.entries(value);
    if (!entries.length) yield array ? "[]" : "{}";
    for (const [index, [key, child]] of entries.entries()) {
      if (index) yield "\n";
      yield indent;
      const at = [...path, array ? Number(key) : key];
      const nested =
        child !== null &&
        typeof child === "object" &&
        Object.keys(child).length > 0;
      if (array) yield nested ? "-" : "- ";
      else {
        if (key.length) yield { path: at, text: key, argumentKey: true };
        yield nested ? ":" : ": ";
      }
      if (nested) {
        yield "\n";
        yield* argumentsText(child, at, indent + "  ");
      } else {
        yield* argumentsText(child, at);
      }
    }
  } else if (value !== undefined) {
    yield* textField(String(value), path);
  }
}

function* callFields(call: unknown, path: Path): Generator<Part> {
  if (!isRecord(call)) return;
  yield* join(
    [
      labeled("Tool call: ", textField(call.name, [...path, "name"])),
      labeled(
        "Arguments\n",
        argumentsText(call.arguments, [...path, "arguments"]),
      ),
    ],
    "\n",
  );
}

function* contentFields(
  content: unknown,
  path: Path,
  output: boolean,
): Generator<Part> {
  if (!Array.isArray(content)) {
    yield* textField(content, path);
    return;
  }
  yield* join(
    content.map((part, i): Section => {
      const at = [...path, i];
      if (typeof part === "string") return textField(part, at);
      if (!isRecord(part) || part.omitted === true) return [];
      if (output && part.type === "toolCall") return callFields(part, at);
      if (
        part.type === "text" ||
        (!output &&
          (part.type == null ||
            part.type === "input_text" ||
            part.type === "tool_error"))
      )
        return textField(part.text, [...at, "text"]);
      if (!output && part.type === "thinking")
        return labeled(
          "Reasoning\n",
          textField(part.thinking, [...at, "thinking"]),
        );
      return [];
    }),
    "\n\n",
  );
}

function* messageSections(
  message: Record<string, unknown>,
  at: Path,
): Generator<Section> {
  if (message.role === "tool")
    yield labeled("Tool name: ", textField(message.name, [...at, "name"]));
  if (message.role === "assistant") {
    const reasoning =
      message.reasoning == null ? "reasoning_content" : "reasoning";
    yield labeled(
      "Reasoning\n",
      textField(message[reasoning], [...at, reasoning]),
    );
  }
  yield contentFields(message.content, [...at, "content"], false);
  if (message.role === "developer" && Array.isArray(message.tools)) {
    for (const [j, tool] of message.tools.entries()) {
      if (!isRecord(tool) || !isRecord(tool.function)) continue;
      const spec = [...at, "tools", j];
      yield labeled("Tool type: ", textField(tool.type, [...spec, "type"]));
      for (const key of ["name", "description"])
        yield labeled(
          key === "name" ? "Tool name: " : "Description: ",
          textField(tool.function[key], [...spec, "function", key]),
        );
      if (isRecord(tool.function.parameters))
        yield labeled(
          "Parameters\n",
          argumentsText(tool.function.parameters, [
            ...spec,
            "function",
            "parameters",
          ]),
        );
    }
  }
  if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
    for (const [j, call] of message.tool_calls.entries())
      if (isRecord(call))
        yield callFields(call.function, [...at, "tool_calls", j, "function"]);
  }
}

function* modelParts(payload: unknown): Generator<Part> {
  if (!isRecord(payload) || payload.truncated === true) return;
  yield* contentFields(payload.content, ["content"], true);
  if (!Array.isArray(payload.messages)) return;
  yield* join(
    payload.messages.map((message, i): Section => {
      if (!isRecord(message)) return [];
      const role = typeof message.role === "string" ? message.role : "Message";
      return labeled(
        role + "\n",
        join(messageSections(message, ["messages", i]), "\n\n"),
      );
    }),
    "\n\n",
  );
}

export function* modelFields(payload: unknown): Generator<TextField> {
  for (const part of modelParts(payload))
    if (typeof part !== "string") yield part;
}

export function plainModelContent(payload: unknown) {
  if (
    isRecord(payload) &&
    payload.truncated === true &&
    typeof payload.preview === "string"
  )
    return payload.preview;
  let message = "";
  for (const part of modelParts(payload))
    message += typeof part === "string" ? part : part.text;
  return message;
}
