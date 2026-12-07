import { StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { Tiktoken } from "tiktoken/lite/init";
import { expect, it } from "vitest";
import { displayFields } from "./fieldRanges";
import { tokenDecorations } from "./decorations";

it("installs token marks only on the document used to compute them", () => {
  const payload = { content: "longer text" };
  const next = JSON.stringify(payload);
  const tokenizer = {
    encode_ordinary: () => [42],
    decode_single_token_bytes: () => new TextEncoder().encode(payload.content),
  } as unknown as Tiktoken;
  const view = new EditorView({ doc: "{}" });
  const mark = () => view.contentDOM.querySelector("[data-token-id]");
  try {
    const { extension } = tokenDecorations(
      displayFields(payload, next, false),
      next,
      tokenizer,
    );
    view.dispatch({ effects: StateEffect.reconfigure.of(extension) });
    expect(mark()).toBeNull();
    view.dispatch({ changes: { from: 0, to: 2, insert: next } });
    expect(mark()?.textContent).toBe(payload.content);
    view.dispatch({ changes: { from: 0, to: 1, insert: "[" } });
    expect(mark()).toBeNull();
  } finally {
    view.destroy();
  }
});
