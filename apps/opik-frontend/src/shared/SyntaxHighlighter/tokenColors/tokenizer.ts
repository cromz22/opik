import { init, Tiktoken } from "tiktoken/lite/init";
import wasmUrl from "tiktoken/lite/tiktoken_bg.wasm?url";
import vocabularyUrl from "./inkling.json?url";

export const supportsInkling = (model?: string) =>
  model === "thinkingmachines/Inkling-2-Mini" || model === "inkling";

let pending: Promise<Tiktoken> | undefined;

export function loadTokenizer() {
  pending ??= Promise.all([
    init(async (imports) => {
      const response = await fetch(wasmUrl);
      if (!response.ok) throw new Error("Tokenizer runtime unavailable");
      return WebAssembly.instantiate(await response.arrayBuffer(), imports);
    }),
    fetch(vocabularyUrl).then(async (response) => {
      if (!response.ok) throw new Error("Tokenizer vocabulary unavailable");
      return response.json();
    }),
  ])
    .then(
      ([, vocab]) => new Tiktoken(vocab.ranks, vocab.special, vocab.pattern),
    )
    .catch((error) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
