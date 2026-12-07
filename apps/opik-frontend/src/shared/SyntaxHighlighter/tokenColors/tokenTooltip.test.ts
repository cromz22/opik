import { Decoration, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { tokenTooltip } from "./tokenTooltip";

describe("token hover", () => {
  it("displays the ID under the pointer and removes the label on exit or teardown", () => {
    const view = new EditorView({
      parent: document.body,
      doc: "ab",
      extensions: [
        tokenTooltip,
        EditorView.decorations.of(
          Decoration.set(
            ["10", "11"].map((id, index) =>
              Decoration.mark({ attributes: { "data-token-id": id } }).range(
                index,
                index + 1,
              ),
            ),
          ),
        ),
      ],
    });
    const [first, second] = view.contentDOM.querySelectorAll("[data-token-id]");
    const label = () => document.querySelector('[role="tooltip"]');
    const point = (target: Element, event: string) =>
      target.dispatchEvent(new MouseEvent(event, { bubbles: true }));
    try {
      point(first, "pointermove");
      expect(label()).toHaveTextContent("Token 10");
      point(second, "pointermove");
      expect(label()).toHaveTextContent("Token 11");
      point(second, "pointerout");
      expect(label()).toBeNull();
      point(first, "pointermove");
    } finally {
      view.destroy();
    }
    expect(label()).toBeNull();
  });
});
