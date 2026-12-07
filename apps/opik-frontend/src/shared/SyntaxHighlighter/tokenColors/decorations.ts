import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { type Range, type Text, StateField } from "@codemirror/state";
import type { Tiktoken } from "tiktoken/lite/init";
import { tokenTooltip } from "./tokenTooltip";
import type { TokenSequence } from "./tokenSequence";
import type { displayFields } from "./fieldRanges";

import "./palette.css";

// Tiktokenizer segment order, applied per token so split graphemes keep their bands.
const palette = [
  "bg-sky-200 dark:bg-sky-800",
  "bg-amber-200 dark:bg-amber-800",
  "bg-blue-200 dark:bg-blue-800",
  "bg-green-200 dark:bg-green-800",
  "bg-orange-200 dark:bg-orange-800",
  "bg-cyan-200 dark:bg-cyan-800",
  "bg-gray-200 dark:bg-gray-800",
  "bg-purple-200 dark:bg-purple-800",
  "bg-indigo-200 dark:bg-indigo-800",
  "bg-lime-200 dark:bg-lime-800",
  "bg-rose-200 dark:bg-rose-800",
  "bg-violet-200 dark:bg-violet-800",
  "bg-yellow-200 dark:bg-yellow-800",
  "bg-emerald-200 dark:bg-emerald-800",
  "bg-zinc-200 dark:bg-zinc-800",
  "bg-red-200 dark:bg-red-800",
  "bg-fuchsia-200 dark:bg-fuchsia-800",
  "bg-pink-200 dark:bg-pink-800",
  "bg-teal-200 dark:bg-teal-800",
];
type Band = { id: number; position: number; colorClass: string };

const tokenCursor = EditorView.baseTheme({
  "[data-token-id]": { cursor: "default" },
});

class TokenWidget extends WidgetType {
  constructor(
    private text: string,
    private bands: Band[],
  ) {
    super();
  }
  toDOM() {
    const box = document.createElement("span");
    box.style.cssText =
      "display:inline-block;position:relative;vertical-align:baseline";
    if (!this.text) {
      box.style.width = "0.55em";
      box.style.height = "0.7em";
      box.setAttribute("aria-label", "Newline");
    }
    const layer = box.appendChild(document.createElement("span"));
    layer.style.cssText = "position:absolute;inset:0;display:flex";
    for (const band of this.bands) {
      const part = layer.appendChild(document.createElement("span"));
      part.style.flex = "1";
      part.className = band.colorClass;
      part.dataset.tokenId = String(band.id);
      part.dataset.tokenPosition = String(band.position);
    }
    if (this.text) {
      const glyph = box.appendChild(document.createElement("span"));
      glyph.className = "token-glyph";
      glyph.style.cssText = "position:relative;pointer-events:none";
      glyph.textContent = this.text;
    }
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

const encoder = new TextEncoder();
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function tokenEnds(text: string, tokenizer: Tiktoken, start: number) {
  const bytes = encoder.encode(text);
  let offset = 0;
  const tokens = Array.from(tokenizer.encode_ordinary(text), (id, index) => {
    const piece = tokenizer.decode_single_token_bytes(id);
    for (const byte of piece)
      if (bytes[offset++] !== byte) throw new Error("Token bytes differ");
    return {
      id,
      position: start + index,
      colorClass: palette[index % palette.length],
      end: offset,
    };
  });
  if (
    offset !== bytes.length ||
    new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) !== text
  )
    throw new Error("Incomplete token alignment");
  return tokens;
}

function recordedTokenEnds(sequence: TokenSequence, tokenizer: Tiktoken) {
  let bytes = 0;
  let escaped = 0;
  const sizes = new Map<number, number>();
  return Array.from(sequence.ids, (id, index) => {
    let size = sizes.get(id);
    if (size === undefined) {
      size = tokenizer.decode_single_token_bytes(id).length;
      sizes.set(id, size);
    }
    bytes += size;
    while (
      escaped < sequence.escapedBytes.length &&
      sequence.escapedBytes[escaped] < bytes
    )
      escaped++;
    return {
      id,
      position: index,
      colorClass: palette[index % palette.length],
      end: bytes + 3 * escaped,
    };
  });
}

export function tokenDecorations(
  source: ReturnType<typeof displayFields> | TokenSequence,
  document: string,
  tokenizer: Tiktoken,
) {
  const marks: Range<Decoration>[] = [];
  let incomplete = false;
  let nextPosition = 0;
  const sequence = Array.isArray(source) ? undefined : source;
  const fields = Array.isArray(source)
    ? source
    : [{ text: source.message, offsets: undefined }];
  for (const { text, offsets } of fields) {
    if (offsets === null) {
      incomplete = true;
      continue;
    }
    try {
      const tokens = sequence
        ? recordedTokenEnds(sequence, tokenizer)
        : tokenEnds(text, tokenizer, nextPosition);
      nextPosition += tokens.length;
      let editorPos = 0;
      let byte = 0;
      let token = 0;
      let run: { from: number; to: number; band: Band } | undefined;
      const flush = () => {
        if (!run) return;
        marks.push(
          Decoration.mark({
            attributes: {
              class: run.band.colorClass,
              "data-token-id": String(run.band.id),
              "data-token-position": String(run.band.position),
            },
          }).range(run.from, run.to),
        );
        run = undefined;
      };
      for (const { segment, index } of segmenter.segment(text)) {
        const from = offsets ? offsets[index].from : editorPos;
        const to = offsets
          ? offsets[index + segment.length - 1].to
          : from + (segment === "\r\n" ? 1 : segment.length);
        editorPos = to;
        const first = token;
        byte +=
          segment.length === 1 && segment.charCodeAt(0) < 128
            ? 1
            : encoder.encode(segment).length;
        while (tokens[token].end < byte) token++;
        const bands = tokens.slice(first, token + 1);
        if (tokens[token].end === byte) token++;
        const visible = document.slice(from, to);
        if (visible === "\n" || bands.length > 1) {
          flush();
          const newline = visible === "\n";
          const widget = new TokenWidget(newline ? "" : visible, bands);
          marks.push(
            newline
              ? Decoration.widget({ widget, side: -1 }).range(from)
              : Decoration.replace({ widget }).range(from, to),
          );
        } else if (run && run.to === from && run.band === bands[0]) {
          run.to = to;
        } else {
          flush();
          run = { from, to, band: bands[0] };
        }
      }
      flush();
    } catch {
      incomplete = true;
    }
  }
  const highlights = Decoration.set(marks, true);
  // React CodeMirror updates its extensions and its text in separate transactions.
  const forDocument = (doc: Text) =>
    doc.length === document.length && doc.toString() === document
      ? highlights
      : Decoration.none;
  const tokenField = StateField.define({
    create: (state) => forDocument(state.doc),
    update: (current, transaction) =>
      transaction.docChanged ? forDocument(transaction.newDoc) : current,
    provide: (field) => EditorView.decorations.from(field),
  });
  return {
    extension: [tokenField, tokenCursor, tokenTooltip],
    incomplete,
  };
}
