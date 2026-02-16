// Component validation for GenUI messages
// Validates ComponentMessage structure at the route level before persisting

import type {
  ComponentMessage,
  ComponentBlock,
  ActionElement,
} from "@commune/types";

// Limits
const MAX_BLOCKS = 20;
const MAX_ACTION_ELEMENTS = 10;
const MAX_SELECT_OPTIONS = 25;
const MAX_TEXT_LENGTH = 4000;
const MAX_CODE_LENGTH = 8000;
const MAX_ACTION_ID_LENGTH = 100;
const MAX_MODAL_FIELDS = 10;
const MAX_SECTION_FIELDS = 10;
const ACTION_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export interface ValidationError {
  path: string;
  message: string;
}

export function validateComponents(
  components: unknown,
): { ok: true } | { ok: false; errors: ValidationError[] } {
  const errors: ValidationError[] = [];

  if (!components || typeof components !== "object") {
    return {
      ok: false,
      errors: [{ path: "components", message: "Must be an object" }],
    };
  }

  const msg = components as ComponentMessage;

  // Validate container
  if (msg.container) {
    if (
      msg.container.accentColor &&
      !HEX_COLOR_REGEX.test(msg.container.accentColor)
    ) {
      errors.push({
        path: "container.accentColor",
        message: "Must be a valid hex color (#RRGGBB)",
      });
    }
    if (
      msg.container.variant &&
      !["default", "info", "warning", "success", "error"].includes(
        msg.container.variant,
      )
    ) {
      errors.push({ path: "container.variant", message: "Invalid variant" });
    }
  }

  // Validate blocks
  if (!Array.isArray(msg.blocks)) {
    errors.push({ path: "blocks", message: "Must be an array" });
    return { ok: false, errors };
  }

  if (msg.blocks.length > MAX_BLOCKS) {
    errors.push({
      path: "blocks",
      message: `Maximum ${MAX_BLOCKS} blocks allowed`,
    });
  }

  for (let i = 0; i < msg.blocks.length; i++) {
    const block = msg.blocks[i]!;
    validateBlock(block, `blocks[${i}]`, errors);
  }

  // Validate modal
  if (msg.modal) {
    validateModal(msg.modal, "modal", errors);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true };
}

function validateBlock(
  block: ComponentBlock,
  path: string,
  errors: ValidationError[],
): void {
  if (!block || typeof block !== "object" || !block.type) {
    errors.push({ path, message: "Invalid block" });
    return;
  }

  switch (block.type) {
    case "text":
      if (typeof block.text !== "string") {
        errors.push({ path: `${path}.text`, message: "Must be a string" });
      } else if (block.text.length > MAX_TEXT_LENGTH) {
        errors.push({
          path: `${path}.text`,
          message: `Maximum ${MAX_TEXT_LENGTH} characters`,
        });
      }
      break;

    case "section":
      if (block.text && typeof block.text !== "string") {
        errors.push({ path: `${path}.text`, message: "Must be a string" });
      }
      if (block.fields) {
        if (!Array.isArray(block.fields)) {
          errors.push({ path: `${path}.fields`, message: "Must be an array" });
        } else if (block.fields.length > MAX_SECTION_FIELDS) {
          errors.push({
            path: `${path}.fields`,
            message: `Maximum ${MAX_SECTION_FIELDS} fields`,
          });
        }
      }
      if (block.accessory) {
        validateAccessory(block.accessory, `${path}.accessory`, errors);
      }
      break;

    case "actions":
      if (!Array.isArray(block.elements)) {
        errors.push({ path: `${path}.elements`, message: "Must be an array" });
      } else {
        if (block.elements.length > MAX_ACTION_ELEMENTS) {
          errors.push({
            path: `${path}.elements`,
            message: `Maximum ${MAX_ACTION_ELEMENTS} elements`,
          });
        }
        for (let j = 0; j < block.elements.length; j++) {
          validateActionElement(
            block.elements[j]!,
            `${path}.elements[${j}]`,
            errors,
          );
        }
      }
      break;

    case "media-gallery":
      if (!Array.isArray(block.items)) {
        errors.push({ path: `${path}.items`, message: "Must be an array" });
      }
      break;

    case "separator":
      // No required fields
      break;

    case "code":
      if (typeof block.code !== "string") {
        errors.push({ path: `${path}.code`, message: "Must be a string" });
      } else if (block.code.length > MAX_CODE_LENGTH) {
        errors.push({
          path: `${path}.code`,
          message: `Maximum ${MAX_CODE_LENGTH} characters`,
        });
      }
      break;

    case "table":
      if (!Array.isArray(block.headers)) {
        errors.push({ path: `${path}.headers`, message: "Must be an array" });
      }
      if (!Array.isArray(block.rows)) {
        errors.push({ path: `${path}.rows`, message: "Must be an array" });
      }
      break;

    default:
      errors.push({
        path: `${path}.type`,
        message: `Unknown block type: ${(block as { type: string }).type}`,
      });
  }
}

function validateActionElement(
  element: ActionElement,
  path: string,
  errors: ValidationError[],
): void {
  if (!element || typeof element !== "object") {
    errors.push({ path, message: "Invalid element" });
    return;
  }

  validateActionId(element.action, `${path}.action`, errors);

  if (element.type === "button") {
    if (typeof element.label !== "string" || element.label.length === 0) {
      errors.push({
        path: `${path}.label`,
        message: "Button label is required",
      });
    }
    if (
      element.style &&
      !["primary", "secondary", "success", "danger"].includes(element.style)
    ) {
      errors.push({ path: `${path}.style`, message: "Invalid button style" });
    }
  } else if (element.type === "select") {
    if (!Array.isArray(element.options)) {
      errors.push({ path: `${path}.options`, message: "Must be an array" });
    } else if (element.options.length > MAX_SELECT_OPTIONS) {
      errors.push({
        path: `${path}.options`,
        message: `Maximum ${MAX_SELECT_OPTIONS} options`,
      });
    }
  } else {
    errors.push({
      path: `${path}.type`,
      message: "Must be 'button' or 'select'",
    });
  }
}

function validateAccessory(
  accessory: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (!accessory || typeof accessory !== "object") {
    errors.push({ path, message: "Invalid accessory" });
    return;
  }
  const acc = accessory as { type: string };
  if (acc.type === "thumbnail") {
    // valid
  } else if (acc.type === "button") {
    validateActionElement(acc as ActionElement, path, errors);
  } else {
    errors.push({
      path: `${path}.type`,
      message: "Must be 'thumbnail' or 'button'",
    });
  }
}

function validateActionId(
  action: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (typeof action !== "string") {
    errors.push({ path, message: "Action ID is required" });
    return;
  }
  if (action.length === 0 || action.length > MAX_ACTION_ID_LENGTH) {
    errors.push({
      path,
      message: `Action ID must be 1-${MAX_ACTION_ID_LENGTH} characters`,
    });
  }
  if (!ACTION_ID_REGEX.test(action)) {
    errors.push({
      path,
      message: "Action ID must be alphanumeric, hyphens, or underscores",
    });
  }
}

function validateModal(
  modal: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (!modal || typeof modal !== "object") {
    errors.push({ path, message: "Invalid modal" });
    return;
  }

  const m = modal as {
    title?: string;
    triggerAction?: string;
    fields?: unknown[];
  };

  if (typeof m.title !== "string" || m.title.length === 0) {
    errors.push({ path: `${path}.title`, message: "Modal title is required" });
  }

  validateActionId(m.triggerAction, `${path}.triggerAction`, errors);

  if (!Array.isArray(m.fields)) {
    errors.push({ path: `${path}.fields`, message: "Must be an array" });
  } else if (m.fields.length > MAX_MODAL_FIELDS) {
    errors.push({
      path: `${path}.fields`,
      message: `Maximum ${MAX_MODAL_FIELDS} fields`,
    });
  } else {
    for (let i = 0; i < m.fields.length; i++) {
      const field = m.fields[i] as {
        name?: string;
        label?: string;
        type?: string;
      };
      if (!field || typeof field !== "object") {
        errors.push({ path: `${path}.fields[${i}]`, message: "Invalid field" });
        continue;
      }
      if (typeof field.name !== "string" || field.name.length === 0) {
        errors.push({
          path: `${path}.fields[${i}].name`,
          message: "Field name is required",
        });
      }
      if (typeof field.label !== "string" || field.label.length === 0) {
        errors.push({
          path: `${path}.fields[${i}].label`,
          message: "Field label is required",
        });
      }
      if (
        !field.type ||
        !["text", "textarea", "select", "toggle"].includes(field.type)
      ) {
        errors.push({
          path: `${path}.fields[${i}].type`,
          message: "Must be text, textarea, select, or toggle",
        });
      }
    }
  }
}
