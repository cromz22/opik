import type { Tiktoken } from "tiktoken/lite/init";

export type TokenSequence = {
  message: string;
  ids: Uint32Array;
  escapedBytes: number[];
};

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// This pinned checkpoint has 199,998 ordinary IDs followed by 60 special IDs.
// tiktoken's WASM decoder can panic on an unknown ID.
function unpack(encoded: string) {
  const raw = atob(encoded);
  if (raw.length % 4) throw new Error("Incomplete token ID");
  const ids = new Uint32Array(raw.length / 4);
  for (let i = 0; i < raw.length; i += 4) {
    const id =
      raw.charCodeAt(i) +
      raw.charCodeAt(i + 1) * 256 +
      raw.charCodeAt(i + 2) * 65536 +
      raw.charCodeAt(i + 3) * 16777216;
    if (id >= 200058) throw new Error("Unknown token ID");
    ids[i / 4] = id;
  }
  return ids;
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function decodeSequence(
  ids: Uint32Array,
  tokenizer: Tiktoken,
): TokenSequence {
  const bytes = tokenizer.decode(ids);
  try {
    return { ids, message: utf8.decode(bytes), escapedBytes: [] };
  } catch {
    // A generation limit can cut a character in the middle of its UTF-8 bytes.
    // Escape each undecodable byte and retain its position for token coloring.
    const escapedBytes: number[] = [];
    const pieces: string[] = [];
    let start = 0;
    for (let i = 0; i < bytes.length;) {
      const b = bytes[i];
      if (b < 128) {
        i++;
        continue;
      }
      const width = b < 224 ? 2 : b < 240 ? 3 : 4;
      try {
        utf8.decode(bytes.subarray(i, i + width));
        i += width;
      } catch {
        pieces.push(
          utf8.decode(bytes.subarray(start, i)),
          "\\x" + b.toString(16).padStart(2, "0"),
        );
        escapedBytes.push(i++);
        start = i;
      }
    }
    pieces.push(utf8.decode(bytes.subarray(start)));
    return { ids, message: pieces.join(""), escapedBytes };
  }
}

// Older Pi spans contain message history but omit top-level tools and rendering
// settings. Reconstruct only recognized blocks; no guessed system instructions.
function historyTokens(payload: unknown, tokenizer: Tiktoken) {
  if (!record(payload) || !Array.isArray(payload.messages)) return undefined;
  const ids: number[] = [];
  const names = new Map<string, string>();
  const special = (tag: string) => {
    const spelling = "<|" + tag + "|>";
    const tokens = tokenizer.encode(spelling, "all");
    if (tokens.length !== 1) throw new Error("Missing framing token");
    ids.push(tokens[0]);
  };
  const ordinary = (text: string) => {
    for (const id of tokenizer.encode_ordinary(text)) ids.push(id);
  };
  for (const message of payload.messages) {
    if (!record(message)) continue;
    const role = message.role;
    if (
      role !== "system" &&
      role !== "developer" &&
      role !== "user" &&
      role !== "tool" &&
      role !== "assistant"
    )
      continue;
    const marker =
      role === "assistant" ? "model" : role === "developer" ? "system" : role;
    const toolName =
      role === "tool"
        ? message.name || names.get(String(message.tool_call_id))
        : undefined;
    const before = ids.length;
    const block = (kind: string, text: unknown, author = toolName) => {
      if (typeof text !== "string" || text === "[data URI omitted]") return;
      special("message_" + marker);
      if (typeof author === "string") ordinary(author);
      special("content_" + kind);
      ordinary(text);
      special("end_message");
    };
    const reasoning = message.reasoning ?? message.reasoning_content;
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (role === "assistant" && reasoning) block("thinking", reasoning);
    const content = message.content;
    if (typeof content === "string") {
      if (content || role !== "assistant" || (!reasoning && !calls.length))
        block("text", content);
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (typeof part === "string") block("text", part);
        else if (record(part) && !part.omitted) {
          if (part.type === "thinking") block("thinking", part.thinking);
          else if (part.type === "tool_error")
            block("tool_error", part.text ?? "");
          else if (
            part.type == null ||
            part.type === "text" ||
            part.type === "input_text"
          )
            block("text", part.text ?? "");
        }
      }
    }
    if (role !== "assistant") continue;
    for (const call of calls) {
      if (
        !record(call) ||
        !record(call.function) ||
        typeof call.function.name !== "string"
      )
        continue;
      const name = call.function.name;
      if (typeof call.id === "string") names.set(call.id, name);
      try {
        const source = call.function.arguments ?? {};
        const args = typeof source === "string" ? JSON.parse(source) : source;
        if (!record(args)) continue;
        const pairs = Object.keys(args)
          .sort()
          .map((key) => JSON.stringify(key) + ":" + JSON.stringify(args[key]));
        block(
          "invoke_tool_json",
          '{"name":' +
            JSON.stringify(name) +
            ',"args":{' +
            pairs.join(",") +
            "}}",
          name,
        );
      } catch {
        /* An incomplete argument string has no reliable framing. */
      }
    }
    if (ids.length > before) special("content_model_end_sampling");
  }
  return ids.length ? Uint32Array.from(ids) : undefined;
}

export function modelSequence(
  metadata: unknown,
  payload: unknown,
  side: "input" | "output",
  tokenizer: Tiktoken,
): { sequence?: TokenSequence; note?: string } {
  const saved = record(metadata) ? metadata.vllm_token_ids : undefined;
  const key = side === "input" ? "prompt" : "completion";
  if (record(saved) && saved[key] != null) {
    try {
      if (
        saved.encoding !== "uint32le-base64" ||
        typeof saved[key] !== "string"
      )
        throw new Error("Unknown encoding");
      const sequence = decodeSequence(unpack(saved[key]), tokenizer);
      const notes = [];
      if (saved[key + "_partial"])
        notes.push("Only part of the token sequence was recorded.");
      if (sequence.escapedBytes.length)
        notes.push("Undecodable bytes are shown as hexadecimal escapes.");
      return { sequence, note: notes.join(" ") };
    } catch {
      return {
        note: "The recorded token sequence could not be decoded. Showing saved content.",
      };
    }
  }
  if (
    record(payload) &&
    payload.truncated === true &&
    typeof payload.preview === "string"
  )
    return {
      note: "Showing the truncated saved preview. Original token IDs were not recorded.",
    };
  if (side === "input") {
    const ids = historyTokens(payload, tokenizer);
    if (ids)
      return {
        sequence: decodeSequence(ids, tokenizer),
        note: "Reconstructed from saved messages. Tool declarations, generation settings, and omitted content may be missing.",
      };
  }
  return {
    note: "Showing saved content. Original token IDs were not recorded.",
  };
}
