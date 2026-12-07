import { expect, it } from "vitest";
import { MODE_TYPE } from "../constants";
import { generateSelectOptions, generateSyntaxHighlighterCode } from "../utils";
import { displayFields } from "./fieldRanges";
import { modelFields, plainModelContent } from "./modelContent";

it("offers Plain text only for model-call format selectors", () => {
  const options = (allowPlain: boolean) =>
    generateSelectOptions({ fieldType: "output" }, false, allowPlain).map(
      (o) => o.value,
    );
  expect(options(true)).toEqual([...options(false), MODE_TYPE.plain]);
});

it("copies the saved reply verbatim when no original IDs are available", () => {
  const text = '  **literal**\r\n\r\n  "quoted"\\n\t👩🏽‍🚀\rnext\n';
  const payload = { content: [{ type: "text", text }] };
  const code = generateSyntaxHighlighterCode(
    {},
    MODE_TYPE.plain,
    { fieldType: "output" },
    payload,
  );
  expect(code.message).toBe(text);
});

it("keeps history in order and serialized arguments in their saved spelling", () => {
  const encoded = '{ "command" : "echo \\"hi\\"" }';
  const payload = {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "first" },
          { type: "text", text: "second" },
        ],
      },
      {
        role: "assistant",
        reasoning: "thinking",
        tool_calls: [
          { id: "ignored", function: { name: "bash", arguments: encoded } },
        ],
      },
      { role: "tool", name: "bash", tool_call_id: "ignored", content: "hi\n" },
    ],
  };
  const plain = plainModelContent(payload);
  expect(plain).toBe(
    [
      "user\nfirst",
      "second",
      "assistant\nReasoning\nthinking",
      "Tool call: bash\nArguments\n" + encoded,
      "tool\nTool name: bash",
      "hi\n",
    ].join("\n\n"),
  );
  expect(Array.from(modelFields(payload), (f) => f.text)).toEqual([
    "first",
    "second",
    "thinking",
    "bash",
    encoded,
    "bash",
    "hi\n",
  ]);
});

it("renders structured arguments with literal values and maps only the shared model fields", () => {
  const command = 'echo "hi"\n  ls -la';
  const payload = {
    content: [
      {
        type: "toolCall",
        id: "ignored",
        name: "bash",
        arguments: { command, flags: [true, { id: "toolCall" }], empty: {} },
      },
      { type: "text", text: "done" },
    ],
  };
  const plain = plainModelContent(payload);
  expect(plain).toBe(
    "Tool call: bash\nArguments\ncommand: " +
      command +
      "\nflags:\n  - true\n  -\n    id: toolCall\nempty: {}\n\ndone",
  );
  for (const mode of [MODE_TYPE.yaml, MODE_TYPE.json]) {
    const { message } = generateSyntaxHighlighterCode(payload, mode);
    expect(
      displayFields(payload, message, mode === MODE_TYPE.yaml).map(
        (f) => f.text,
      ),
    ).toEqual(Array.from(modelFields(payload), (f) => f.text));
  }
});

it("omits trace metadata and unavailable content", () => {
  for (const data of [
    { truncated: true, content: "hidden" },
    { content: [{ type: "image", omitted: true }] },
    { messages: [{ role: "assistant", content: "", id: "ignored" }] },
  ])
    expect(plainModelContent(data)).toBe("");
});
