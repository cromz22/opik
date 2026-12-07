import { createRequire } from "node:module";
import { EditorView } from "@codemirror/view";
import { afterAll, expect, it } from "vitest";
import type { Tiktoken } from "tiktoken/lite/init";
import { tokenDecorations } from "./decorations";
import { decodeSequence, modelSequence } from "./tokenSequence";

const require = createRequire(import.meta.url);
const vocab = require("./inkling.json");
const tokenizer: Tiktoken = new (require("tiktoken/lite").Tiktoken)(
  vocab.ranks,
  vocab.special,
  vocab.pattern,
);
afterAll(() => tokenizer.free());

function packed(ids: number[]) {
  const bytes = Buffer.alloc(ids.length * 4);
  ids.forEach((id, i) => bytes.writeUInt32LE(id, i * 4));
  return bytes.toString("base64");
}

it("colors each recorded ID in order, including a literal spelling of the system marker", () => {
  const tag = "<|message_system|>";
  const ordinary = Array.from(tokenizer.encode_ordinary(tag));
  const ids = [200002, 200004, ...ordinary, 200010];
  const metadata = {
    vllm_token_ids: { encoding: "uint32le-base64", prompt: packed(ids) },
  };
  const sequence = modelSequence(metadata, {}, "input", tokenizer).sequence!;
  expect(sequence.message).toBe(
    tag + "<|content_text|>" + tag + "<|end_message|>",
  );
  const { extension, incomplete } = tokenDecorations(
    sequence,
    sequence.message,
    tokenizer,
  );
  const view = new EditorView({ doc: sequence.message, extensions: extension });
  try {
    expect(incomplete).toBe(false);
    const marks = Array.from(
      view.contentDOM.querySelectorAll<HTMLElement>("[data-token-id]"),
    );
    expect(marks.map((m) => Number(m.dataset.tokenId))).toEqual(ids);
    expect(marks[0].textContent).toBe(tag);
  } finally {
    view.destroy();
  }
});

it("retains individual IDs for Unicode bands, CRLF and an incomplete UTF-8 byte", () => {
  const text = "👩🏽‍🚀\r\n";
  const ids = [
    ...tokenizer.encode_ordinary(text),
    tokenizer.encode_single_token(Uint8Array.of(0xf0)),
  ];
  const sequence = decodeSequence(Uint32Array.from(ids), tokenizer);
  const doc = text.replace("\r\n", "\n") + "\\xf0";
  expect(sequence.message).toBe(text + "\\xf0");
  const tokenView = tokenDecorations(sequence, doc, tokenizer);
  const view = new EditorView({ doc, extensions: tokenView.extension });
  try {
    expect(tokenView.incomplete).toBe(false);
    const marks = Array.from(
      view.contentDOM.querySelectorAll<HTMLElement>("[data-token-id]"),
    );
    expect(marks.map((m) => Number(m.dataset.tokenId))).toEqual(ids);
    expect(marks.at(-1)?.textContent).toBe("\\xf0");
  } finally {
    view.destroy();
  }
});

it("reconstructs known history and labels missing information", () => {
  const payload = {
    messages: [
      { role: "user", content: "<|message_user|>" },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "x",
            function: { name: "bash", arguments: '{ "command": "ls" }' },
          },
        ],
      },
      { role: "tool", tool_call_id: "x", content: "ok" },
    ],
  };
  const { sequence, note } = modelSequence({}, payload, "input", tokenizer);
  expect(note).toContain("Reconstructed");
  expect(sequence?.message).toBe(
    '<|message_user|><|content_text|><|message_user|><|end_message|><|message_model|>bash<|content_invoke_tool_json|>{"name":"bash","args":{"command":"ls"}}<|end_message|><|content_model_end_sampling|><|message_tool|>bash<|content_text|>ok<|end_message|>',
  );
  expect(sequence!.ids.filter((id) => id === 200000)).toHaveLength(1);
  expect(
    modelSequence({}, { content: "reply" }, "output", tokenizer).sequence,
  ).toBeUndefined();
});

it("handles partial streams, empty captures and invalid saved IDs", () => {
  const read = (completion: string) =>
    modelSequence(
      {
        vllm_token_ids: {
          encoding: "uint32le-base64",
          completion,
          completion_partial: true,
        },
      },
      {},
      "output",
      tokenizer,
    );
  expect(read(packed([200001])).note).toContain("part");
  expect(read("").sequence?.ids).toHaveLength(0);
  for (const bad of ["?", btoa("a"), packed([300000])])
    expect(read(bad).sequence).toBeUndefined();
});
