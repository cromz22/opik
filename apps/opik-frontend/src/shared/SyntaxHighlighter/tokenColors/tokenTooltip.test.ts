import { Decoration, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { tokenTooltip } from "./tokenTooltip";

describe("token hover", () => {
  it("displays the ID under the pointer and removes the label on exit or teardown", () => {
    const view = new EditorView({
      parent: document.body,
      doc: "aaba",
      extensions: [
        tokenTooltip,
        EditorView.decorations.of(
          Decoration.set(
            ["10", "10", "11", "10"].map((id, index) =>
              Decoration.mark({
                attributes: {
                  "data-token-id": id,
                  "data-token-position": String([0, 0, 1, 2][index]),
                  class: index === 1 ? "continuation" : "start",
                },
              }).range(index, index + 1),
            ),
          ),
        ),
      ],
    });
    const [first, fragment, second, repeated] =
      view.contentDOM.querySelectorAll("[data-token-id]");
    const highlighted = () => [
      ...view.contentDOM.querySelectorAll(".token-hovered"),
    ];
    const label = () => document.querySelector('[role="tooltip"]');
    const point = (target: Element, event: string) =>
      target.dispatchEvent(new MouseEvent(event, { bubbles: true }));
    try {
      point(first, "pointermove");
      expect(label()).toHaveTextContent("Token 10");
      expect(highlighted()).toEqual([first, fragment]);
      expect(view.contentDOM).toHaveClass("token-hover-active");
      point(second, "pointermove");
      expect(label()).toHaveTextContent("Token 11");
      expect(highlighted()).toEqual([second]);
      point(repeated, "pointermove");
      expect(highlighted()).toEqual([repeated]);
      point(second, "pointerout");
      expect(label()).toBeNull();
      expect(highlighted()).toEqual([]);
      expect(view.contentDOM).not.toHaveClass("token-hover-active");
      point(first, "pointermove");
    } finally {
      view.destroy();
    }
    expect(label()).toBeNull();
  });
});
