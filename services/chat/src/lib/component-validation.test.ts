// Unit tests for GenUI component validation (F044)

import { describe, it, expect } from "vitest";
import { validateComponents } from "./component-validation";

describe("validateComponents", () => {
  // ========== Valid Messages ==========

  describe("valid messages", () => {
    it("should accept a minimal valid message", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "Hello" }],
      });
      expect(result.ok).toBe(true);
    });

    it("should accept message with container styling", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "Alert!" }],
        container: { variant: "warning", accentColor: "#ff6600" },
      });
      expect(result.ok).toBe(true);
    });

    it("should accept all block types", () => {
      const result = validateComponents({
        blocks: [
          { type: "text", text: "heading" },
          {
            type: "section",
            text: "info",
            fields: [{ label: "key", value: "val" }],
          },
          {
            type: "actions",
            elements: [{ type: "button", action: "click-me", label: "Click" }],
          },
          {
            type: "media-gallery",
            items: [{ url: "https://example.com/img.png", alt: "img" }],
          },
          { type: "separator" },
          { type: "code", code: "const x = 1;", language: "typescript" },
          {
            type: "table",
            headers: ["Name", "Value"],
            rows: [["a", "1"]],
          },
        ],
      });
      expect(result.ok).toBe(true);
    });

    it("should accept message with modal", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              { type: "button", action: "open-form", label: "Open Form" },
            ],
          },
        ],
        modal: {
          title: "Settings",
          triggerAction: "open-form",
          fields: [
            { name: "username", label: "Username", type: "text" },
            { name: "bio", label: "Bio", type: "textarea" },
          ],
        },
      });
      expect(result.ok).toBe(true);
    });

    it("should accept select elements with options", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "select",
                action: "pick-color",
                options: [
                  { label: "Red", value: "red" },
                  { label: "Blue", value: "blue" },
                ],
              },
            ],
          },
        ],
      });
      expect(result.ok).toBe(true);
    });

    it("should accept section with accessory button", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "section",
            text: "Item info",
            accessory: {
              type: "button",
              action: "view-details",
              label: "View",
            },
          },
        ],
      });
      expect(result.ok).toBe(true);
    });

    it("should accept section with thumbnail accessory", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "section",
            text: "Item info",
            accessory: {
              type: "thumbnail",
              url: "https://example.com/thumb.png",
            },
          },
        ],
      });
      expect(result.ok).toBe(true);
    });
  });

  // ========== Invalid: Top-Level ==========

  describe("top-level validation", () => {
    it("should reject null", () => {
      const result = validateComponents(null);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("components");
      }
    });

    it("should reject undefined", () => {
      const result = validateComponents(undefined);
      expect(result.ok).toBe(false);
    });

    it("should reject a string", () => {
      const result = validateComponents("hello");
      expect(result.ok).toBe(false);
    });

    it("should reject missing blocks array", () => {
      const result = validateComponents({ container: {} });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks");
        expect(result.errors[0]!.message).toBe("Must be an array");
      }
    });

    it("should reject blocks as non-array", () => {
      const result = validateComponents({ blocks: "not-array" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks");
      }
    });
  });

  // ========== Invalid: Limits ==========

  describe("limits", () => {
    it("should reject more than 20 blocks", () => {
      const blocks = Array.from({ length: 21 }, (_, i) => ({
        type: "text" as const,
        text: `Block ${i}`,
      }));
      const result = validateComponents({ blocks });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("20"))).toBe(true);
      }
    });

    it("should reject text exceeding 4000 characters", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "x".repeat(4001) }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks[0].text");
        expect(result.errors[0]!.message).toContain("4000");
      }
    });

    it("should accept text at exactly 4000 characters", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "x".repeat(4000) }],
      });
      expect(result.ok).toBe(true);
    });

    it("should reject code exceeding 8000 characters", () => {
      const result = validateComponents({
        blocks: [{ type: "code", code: "x".repeat(8001) }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks[0].code");
        expect(result.errors[0]!.message).toContain("8000");
      }
    });

    it("should reject more than 10 action elements", () => {
      const elements = Array.from({ length: 11 }, (_, i) => ({
        type: "button" as const,
        action: `btn-${i}`,
        label: `Btn ${i}`,
      }));
      const result = validateComponents({
        blocks: [{ type: "actions", elements }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("10"))).toBe(true);
      }
    });

    it("should reject select with more than 25 options", () => {
      const options = Array.from({ length: 26 }, (_, i) => ({
        label: `Option ${i}`,
        value: `opt-${i}`,
      }));
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "select", action: "sel", options }],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("25"))).toBe(true);
      }
    });

    it("should reject more than 10 section fields", () => {
      const fields = Array.from({ length: 11 }, (_, i) => ({
        label: `Field ${i}`,
        value: `val ${i}`,
      }));
      const result = validateComponents({
        blocks: [{ type: "section", fields }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("10"))).toBe(true);
      }
    });

    it("should reject more than 10 modal fields", () => {
      const fields = Array.from({ length: 11 }, (_, i) => ({
        name: `field-${i}`,
        label: `Field ${i}`,
        type: "text",
      }));
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: { title: "Test", triggerAction: "open", fields },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("10"))).toBe(true);
      }
    });
  });

  // ========== Invalid: Action IDs ==========

  describe("action ID validation", () => {
    it("should reject action ID with special characters", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "button", action: "click me!", label: "Bad" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) => e.message.includes("alphanumeric")),
        ).toBe(true);
      }
    });

    it("should reject action ID exceeding 100 characters", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                action: "a".repeat(101),
                label: "Long",
              },
            ],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("100"))).toBe(true);
      }
    });

    it("should reject empty action ID", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "button", action: "", label: "Empty" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
    });

    it("should accept valid action ID with hyphens and underscores", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                action: "my-action_123",
                label: "OK",
              },
            ],
          },
        ],
      });
      expect(result.ok).toBe(true);
    });
  });

  // ========== Invalid: Colors ==========

  describe("hex color validation", () => {
    it("should reject invalid hex color (short form)", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        container: { accentColor: "#abc" },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("container.accentColor");
      }
    });

    it("should reject invalid hex color (no hash)", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        container: { accentColor: "ff6600" },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject invalid hex color (non-hex chars)", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        container: { accentColor: "#gghhii" },
      });
      expect(result.ok).toBe(false);
    });

    it("should accept valid 6-digit hex color", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        container: { accentColor: "#1a2B3c" },
      });
      expect(result.ok).toBe(true);
    });
  });

  // ========== Invalid: Container Variants ==========

  describe("container variant validation", () => {
    it("should reject invalid container variant", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        container: { variant: "critical" },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("container.variant");
      }
    });

    it("should accept all valid variants", () => {
      for (const variant of [
        "default",
        "info",
        "warning",
        "success",
        "error",
      ]) {
        const result = validateComponents({
          blocks: [{ type: "text", text: "hi" }],
          container: { variant },
        });
        expect(result.ok).toBe(true);
      }
    });
  });

  // ========== Invalid: Block Types ==========

  describe("block type validation", () => {
    it("should reject unknown block type", () => {
      const result = validateComponents({
        blocks: [{ type: "carousel", items: [] }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.message).toContain("Unknown block type");
        expect(result.errors[0]!.message).toContain("carousel");
      }
    });

    it("should reject block without type", () => {
      const result = validateComponents({
        blocks: [{ text: "no type" }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.message).toBe("Invalid block");
      }
    });

    it("should reject text block with non-string text", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: 42 }],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks[0].text");
      }
    });

    it("should reject code block with non-string code", () => {
      const result = validateComponents({
        blocks: [{ type: "code", code: 123 }],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject actions block with non-array elements", () => {
      const result = validateComponents({
        blocks: [{ type: "actions", elements: "not-array" }],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject table block without headers", () => {
      const result = validateComponents({
        blocks: [{ type: "table", rows: [] }],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject table block without rows", () => {
      const result = validateComponents({
        blocks: [{ type: "table", headers: ["A"] }],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject media-gallery without items array", () => {
      const result = validateComponents({
        blocks: [{ type: "media-gallery", items: "not-array" }],
      });
      expect(result.ok).toBe(false);
    });
  });

  // ========== Invalid: Action Elements ==========

  describe("action element validation", () => {
    it("should reject button without label", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "button", action: "click" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("label"))).toBe(
          true,
        );
      }
    });

    it("should reject button with empty label", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "button", action: "click", label: "" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject invalid button style", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              { type: "button", action: "click", label: "Go", style: "fancy" },
            ],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) => e.message.includes("button style")),
        ).toBe(true);
      }
    });

    it("should reject select without options array", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "select", action: "pick" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
    });

    it("should reject unknown element type", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "slider", action: "slide" }],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) => e.message.includes("'button' or 'select'")),
        ).toBe(true);
      }
    });

    it("should reject null element", () => {
      const result = validateComponents({
        blocks: [{ type: "actions", elements: [null] }],
      });
      expect(result.ok).toBe(false);
    });
  });

  // ========== Invalid: Accessory ==========

  describe("accessory validation", () => {
    it("should reject invalid accessory type", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "section",
            text: "test",
            accessory: { type: "image" },
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) =>
            e.message.includes("'thumbnail' or 'button'"),
          ),
        ).toBe(true);
      }
    });

    it("should ignore null accessory (treated as absent)", () => {
      const result = validateComponents({
        blocks: [{ type: "section", text: "test", accessory: null }],
      });
      // null is falsy, so accessory validation is skipped
      expect(result.ok).toBe(true);
    });
  });

  // ========== Invalid: Modal ==========

  describe("modal validation", () => {
    it("should reject modal without title", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          triggerAction: "open",
          fields: [{ name: "x", label: "X", type: "text" }],
        },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.message.includes("title"))).toBe(
          true,
        );
      }
    });

    it("should reject modal with empty title", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "",
          triggerAction: "open",
          fields: [{ name: "x", label: "X", type: "text" }],
        },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject modal without triggerAction", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "Form",
          fields: [{ name: "x", label: "X", type: "text" }],
        },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject modal with invalid field type", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "Form",
          triggerAction: "open",
          fields: [{ name: "x", label: "X", type: "date" }],
        },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject modal field without name", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "Form",
          triggerAction: "open",
          fields: [{ label: "X", type: "text" }],
        },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject modal field without label", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "Form",
          triggerAction: "open",
          fields: [{ name: "x", type: "text" }],
        },
      });
      expect(result.ok).toBe(false);
    });

    it("should reject null modal", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: null,
      });
      // null modal is just ignored (it's optional), no error
      expect(result.ok).toBe(true);
    });

    it("should accept all valid field types", () => {
      const fields = ["text", "textarea", "select", "toggle"].map(
        (type, i) => ({
          name: `f${i}`,
          label: `Field ${i}`,
          type,
        }),
      );
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: { title: "Form", triggerAction: "open", fields },
      });
      expect(result.ok).toBe(true);
    });
  });

  // ========== Error Paths ==========

  describe("error path accuracy", () => {
    it("should include correct path for nested block errors", () => {
      const result = validateComponents({
        blocks: [
          { type: "text", text: "ok" },
          { type: "text", text: 42 },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]!.path).toBe("blocks[1].text");
      }
    });

    it("should include correct path for nested action element errors", () => {
      const result = validateComponents({
        blocks: [
          {
            type: "actions",
            elements: [
              { type: "button", action: "ok", label: "OK" },
              { type: "button", action: "bad!", label: "Bad" },
            ],
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) => e.path.includes("blocks[0].elements[1]")),
        ).toBe(true);
      }
    });

    it("should include correct path for modal field errors", () => {
      const result = validateComponents({
        blocks: [{ type: "text", text: "hi" }],
        modal: {
          title: "Form",
          triggerAction: "open",
          fields: [
            { name: "ok", label: "OK", type: "text" },
            { name: "", label: "Bad", type: "text" },
          ],
        },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.errors.some((e) => e.path === "modal.fields[1].name"),
        ).toBe(true);
      }
    });
  });
});
