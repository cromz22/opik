import { describe, expect, it } from "vitest";
import { generateSyntaxHighlighterCode } from "../utils";
import { MODE_TYPE } from "../constants";
import { displayFields, hasModelFields } from "./fieldRanges";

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
      const fields = displayFields(
        input,
        message,
        mode === MODE_TYPE.yaml,
      ).filter((field) => field.text === text);
      expect(fields).toHaveLength(2);
      for (const field of fields) {
        expect(field.offsets).toHaveLength(text.length);
        expect(field.offsets?.every(({ from, to }) => to > from)).toBe(true);
      }
      expect(fields[0].offsets?.[0].from).toBeLessThan(
        fields[1].offsets![0].from,
      );
    });
    it("maps parsed argument keys and literals separately and encoded arguments as one string", () => {
      const args = { command: 'echo "hello"', flags: [true, null, 42] };
      const encoded = JSON.stringify(args);
      const payload = {
        content: [{ type: "toolCall", name: "bash", arguments: args }],
        messages: [
          {
            role: "assistant",
            tool_calls: [{ function: { name: "bash", arguments: encoded } }],
          },
          { role: "tool", content: "hello" },
        ],
      };
      const { message } = generateSyntaxHighlighterCode(payload, mode);
      const fields = displayFields(payload, message, mode === MODE_TYPE.yaml);
      expect(fields.map((f) => f.text)).toEqual([
        "bash",
        "command",
        args.command,
        "flags",
        "true",
        "null",
        "42",
        "bash",
        encoded,
        "hello",
      ]);
      for (const field of fields)
        expect(field.offsets).toHaveLength(field.text.length);
      const key = fields.find((f) => f.text === "command")!.offsets!;
      expect(message.slice(key[0].from, key[key.length - 1].to)).toBe(
        "command",
      );
    });
    it("selects content by path when user data and protocol metadata have identical spellings", () => {
      const payload = {
        content: [
          {
            type: "toolCall",
            id: "chatcmpl-tool-123",
            name: "bash",
            arguments: { id: "chatcmpl-tool-123", type: "toolCall" },
          },
          { type: "text", text: "toolCall" },
        ],
        messages: [
          {
            role: "assistant",
            reasoning: "used reasoning",
            reasoning_content: "ignored fallback",
            tool_calls: [
              {
                type: "function",
                id: "chatcmpl-tool-123",
                function: { name: "bash", arguments: '{"id":"toolCall"}' },
              },
            ],
          },
          {
            role: "tool",
            tool_call_id: "chatcmpl-tool-123",
            content: "result",
          },
          {
            role: "user",
            name: "ignored name",
            reasoning: "ignored reasoning",
            content: [{ type: "image_url", image_url: { url: "ignored url" } }],
          },
        ],
      };
      const { message } = generateSyntaxHighlighterCode(payload, mode);
      const fields = displayFields(payload, message, mode === MODE_TYPE.yaml);
      expect(fields.map((f) => f.text)).toEqual([
        "bash",
        "id",
        "chatcmpl-tool-123",
        "type",
        "toolCall",
        "toolCall",
        "used reasoning",
        "bash",
        '{"id":"toolCall"}',
        "result",
      ]);
      const start = fields.find((f) => f.text === "chatcmpl-tool-123")!
        .offsets![0].from;
      expect(start).toBeGreaterThan(message.indexOf("arguments"));
      expect(
        hasModelFields({
          content: [{ type: "toolCall", id: "chatcmpl-tool-123" }],
        }),
      ).toBe(false);
    });
    it("maps each representation of the newline", () => {
      const output = { content: [{ type: "text", text: "a\nb" }] };
      const { message } = generateSyntaxHighlighterCode(output, mode);
      const field = displayFields(output, message, mode === MODE_TYPE.yaml);
      const { from, to } = field.find((f) => f.text === "a\nb")!.offsets![1];
      expect(message.slice(from, to)).toBe(
        mode === MODE_TYPE.yaml ? "\n" : "\\n",
      );
    });
  },
);

it("suppresses controls on empty or omitted data", () => {
  for (const payload of [
    {},
    { content: [] },
    { content: [{ type: "image", omitted: true }] },
    { truncated: true, preview: "..." },
    { content: "[data URI omitted]" },
  ])
    expect(hasModelFields(payload)).toBe(false);
});
