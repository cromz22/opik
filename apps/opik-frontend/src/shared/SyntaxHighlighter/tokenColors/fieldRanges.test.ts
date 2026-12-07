import { describe, expect, it } from "vitest";
import { generateSyntaxHighlighterCode } from "../utils";
import { MODE_TYPE } from "../constants";
import { displayFields } from "./fieldRanges";

describe.each([MODE_TYPE.yaml, MODE_TYPE.json])(
  "%s token source ranges",
  (mode) => {
    it.each([
      " one\n  two\n",
      "\n\n",
      " \n ",
      "a\r\nb",
      '"quotes" and \\n',
      "👩🏽‍🚀\te\u0301",
      " leading and trailing ",
      "yes",
      "a\u0085b",
    ])("aligns message text %j", (text) => {
      const input = {
        messages: [
          { content: text },
          {
            content: [
              { type: "text", text },
              { type: "toolCall", arguments: { text } },
            ],
          },
        ],
      };
      const { message } = generateSyntaxHighlighterCode(input, mode);
      const fields = displayFields(input, message, mode === MODE_TYPE.yaml);
      expect(fields).toHaveLength(2);
      for (const field of fields) {
        expect(field.offsets).toHaveLength(text.length);
        expect(field.offsets?.every(({ from, to }) => to > from)).toBe(true);
      }
      expect(fields[0].offsets?.[0].from).toBeLessThan(
        fields[1].offsets![0].from,
      );
    });
    it("maps each representation of the newline", () => {
      const output = { content: [{ type: "text", text: "a\nb" }] };
      const { message } = generateSyntaxHighlighterCode(output, mode);
      const [{ offsets }] = displayFields(
        output,
        message,
        mode === MODE_TYPE.yaml,
      );
      const { from, to } = offsets![1];
      expect(message.slice(from, to)).toBe(
        mode === MODE_TYPE.yaml ? "\n" : "\\n",
      );
    });
  },
);
