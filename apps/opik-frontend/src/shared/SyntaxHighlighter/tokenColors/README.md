# Token colors for Inkling 2 Mini

Plain text decodes the prompt and completion IDs recorded by vLLM.
YAML and JSON tokenize saved message fields on demand in the browser.

- `tokenizer.ts` loads the WebAssembly runtime and the model vocabulary from the frontend image.
- `inkling.json` contains data derived from the Apache-2.0 checkpoint `thinkingmachines/Inkling-2-Mini` at revision `c9d028302cd0f035fdf8e7e91f089a4ce94d2195`.
  - The ordinary ranks are the first 199,998 entries of `tiktoken/tokenizer.model`, stored in rank order in tiktoken’s compact format.
  - The split pattern and 60 special tokens come from `tokenizer.json`.
- `modelContent.ts` selects model fields and formats saved content when IDs are unavailable.
- `fieldRanges.ts` maps those fields onto editor positions in YAML and JSON.
- `tokenSequence.ts` decodes captured sequences, escapes incomplete UTF-8 bytes, and reconstructs known message blocks for older inputs.
- `decorations.ts` applies the 19-color cycle, newline markers, and hover targets in CodeMirror.
- `palette.css` sets the token text color for each theme.
- `tokenTooltip.ts` highlights the hovered token occurrence and displays its ID.
- `decorations.test.ts` checks token mark synchronization when the displayed model call changes.
- `fieldRanges.test.ts` checks these positions against the viewer’s serializers.
- `plainText.test.ts` checks literal saved content and the order of messages and tool arguments.
- `tokenSequence.test.ts` checks recorded IDs, literal marker text, Unicode boundaries, and older spans.
- `tokenTooltip.test.ts` checks label updates and dismissal.
