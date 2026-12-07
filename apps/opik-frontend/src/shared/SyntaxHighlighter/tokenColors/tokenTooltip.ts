import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

// Mount outside the editor so the scroll container cannot clip the label.
export const tokenTooltip = ViewPlugin.fromClass(
  class {
    readonly label: HTMLDivElement;
    activePosition?: string;
    fragments: HTMLElement[] = [];
    x = 0;
    y = 0;
    constructor(readonly view: EditorView) {
      this.label = view.dom.ownerDocument.createElement("div");
      this.label.setAttribute("role", "tooltip");
      this.label.className =
        "pointer-events-none fixed z-[9999] rounded-md border border-border bg-soft-background px-2 py-1 text-xs text-foreground shadow-md";
    }

    show(element: EventTarget | null, view: EditorView) {
      const target =
        element instanceof Element
          ? element.closest<HTMLElement>("[data-token-position]")
          : null;
      if (!target || !view.contentDOM.contains(target)) {
        this.hide();
        return;
      }
      const position = target.dataset.tokenPosition;
      if (
        position !== this.activePosition ||
        !this.fragments.includes(target)
      ) {
        this.clearHighlight();
        this.activePosition = position;
        this.fragments = Array.from(
          view.contentDOM.querySelectorAll<HTMLElement>(
            `[data-token-position="${position}"]`,
          ),
        );
        for (const fragment of this.fragments)
          fragment.classList.add("token-hovered");
        view.contentDOM.classList.add("token-hover-active");
      }
      this.label.textContent = "Token " + target.dataset.tokenId;
      const doc = view.dom.ownerDocument;
      if (!this.label.isConnected) doc.body.appendChild(this.label);
      const { width, height } = this.label.getBoundingClientRect();
      const gap = 8;
      const left = Math.min(
        this.x + gap,
        doc.documentElement.clientWidth - width - gap,
      );
      this.label.style.left = Math.max(gap, left) + "px";
      const top = this.y - height - gap;
      this.label.style.top = (top >= gap ? top : this.y + gap) + "px";
    }

    clearHighlight() {
      if (this.activePosition === undefined) return;
      for (const fragment of this.fragments)
        fragment.classList.remove("token-hovered");
      this.fragments = [];
      this.activePosition = undefined;
      this.view.contentDOM.classList.remove("token-hover-active");
    }
    hide() {
      this.clearHighlight();
      this.label.remove();
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.startState.facet(EditorView.decorations) !==
          update.state.facet(EditorView.decorations)
      )
        this.hide();
    }
    destroy() {
      this.hide();
    }
  },
  {
    eventObservers: {
      pointermove(event, view) {
        this.x = event.clientX;
        this.y = event.clientY;
        this.show(event.target, view);
      },
      pointerout() {
        this.hide();
      },
      scroll(_event, view) {
        if (this.label.isConnected)
          this.show(
            view.dom.ownerDocument.elementFromPoint(this.x, this.y),
            view,
          );
      },
    },
  },
);
