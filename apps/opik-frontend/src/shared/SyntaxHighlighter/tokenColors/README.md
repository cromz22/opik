# Token colors for Inkling 2 Mini

The structured span viewer tokenizes saved model-call fields on demand in the browser.

- `tokenizer.ts` loads the WebAssembly runtime and the model vocabulary from the frontend image.
- `inkling.json` contains data derived from the Apache-2.0 checkpoint `thinkingmachines/Inkling-2-Mini` at revision `c9d028302cd0f035fdf8e7e91f089a4ce94d2195`.
  - The ordinary ranks are the first 199,998 entries of `tiktoken/tokenizer.model`, stored in rank order in tiktoken’s compact format.
  - The split pattern and 60 special tokens come from `tokenizer.json`.
- `fieldRanges.ts` maps field values and structured argument keys onto their serialized positions in YAML and JSON.
- `decorations.ts` applies the 19-color cycle, newline markers, and hover targets in CodeMirror.
- `palette.css` sets the token text color for each theme.
- `tokenTooltip.ts` displays the token ID under the pointer.
- `decorations.test.ts` checks token mark synchronization when the displayed model call changes.
- `fieldRanges.test.ts` checks these positions against the viewer’s serializers.
- `tokenTooltip.test.ts` checks label updates and dismissal.
