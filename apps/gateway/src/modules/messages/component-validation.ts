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
const MAX_CARD_BODY_LENGTH = 2000;
const MAX_CARD_FOOTER_ACTIONS = 5;
const MAX_LIST_ITEMS = 20;
const MAX_ALERT_TEXT_LENGTH = 2000;
const MAX_BADGES = 20;
const MAX_ACCORDION_SECTIONS = 10;
const MAX_ACCORDION_CONTENT_LENGTH = 4000;
const MAX_SVG_LENGTH = 50000;
const MAX_TRUST_CUE_LENGTH = 200;
const MAX_BUTTON_GROUP_OPTIONS = 10;
const ACTION_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
// eslint-disable-next-line security/detect-unsafe-regex
const CSS_DIMENSION_REGEX = /^\d+(\.\d+)?(%|px|em|rem|vw|vh)?$/;
// Validates "min-x min-y width height" format (e.g. "0 0 400 300")
function isValidViewBox(s: string): boolean {
  const parts = s.trim().split(/\s+/);
  if (parts.length !== 4) return false;
  return parts.every(
    (p) => p.length > 0 && !isNaN(Number(p)) && isFinite(Number(p)),
  );
}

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

    case "card":
      validateCardBlock(block as any, path, errors);
      break;

    case "list":
      validateListBlock(block as any, path, errors);
      break;

    case "progress":
      validateProgressBlock(block as any, path, errors);
      break;

    case "alert":
      validateAlertBlock(block as any, path, errors);
      break;

    case "badge-group":
      validateBadgeGroupBlock(block as any, path, errors);
      break;

    case "accordion":
      validateAccordionBlock(block as any, path, errors);
      break;

    case "svg":
      validateSvgBlock(block as any, path, errors);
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
    const btn = element as { trustCue?: unknown };
    if (btn.trustCue !== undefined) {
      if (typeof btn.trustCue !== "string") {
        errors.push({ path: `${path}.trustCue`, message: "Must be a string" });
      } else if (btn.trustCue.length > MAX_TRUST_CUE_LENGTH) {
        errors.push({
          path: `${path}.trustCue`,
          message: `Maximum ${MAX_TRUST_CUE_LENGTH} characters`,
        });
      }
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
  } else if (element.type === "text-input") {
    // text-input only needs action (validated above)
    const ti = element as { maxLength?: unknown };
    if (ti.maxLength !== undefined && typeof ti.maxLength !== "number") {
      errors.push({ path: `${path}.maxLength`, message: "Must be a number" });
    }
  } else if (element.type === "checkbox") {
    const cb = element as { label?: unknown };
    if (typeof cb.label !== "string" || cb.label.length === 0) {
      errors.push({
        path: `${path}.label`,
        message: "Checkbox label is required",
      });
    }
  } else if (element.type === "button-group") {
    const bg = element as { options?: unknown[] };
    if (!Array.isArray(bg.options)) {
      errors.push({ path: `${path}.options`, message: "Must be an array" });
    } else if (bg.options.length > MAX_BUTTON_GROUP_OPTIONS) {
      errors.push({
        path: `${path}.options`,
        message: `Maximum ${MAX_BUTTON_GROUP_OPTIONS} options`,
      });
    }
  } else {
    errors.push({
      path: `${path}.type`,
      message:
        "Must be 'button', 'select', 'text-input', 'checkbox', or 'button-group'",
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

// =============================================================================
// New Block Validators (F050)
// =============================================================================

function validateCardBlock(
  block: { title?: unknown; body?: unknown; footerActions?: unknown[] },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.title !== "string" || block.title.length === 0) {
    errors.push({ path: `${path}.title`, message: "Card title is required" });
  }
  if (block.body !== undefined) {
    if (typeof block.body !== "string") {
      errors.push({ path: `${path}.body`, message: "Must be a string" });
    } else if (block.body.length > MAX_CARD_BODY_LENGTH) {
      errors.push({
        path: `${path}.body`,
        message: `Maximum ${MAX_CARD_BODY_LENGTH} characters`,
      });
    }
  }
  if (block.footerActions !== undefined) {
    if (!Array.isArray(block.footerActions)) {
      errors.push({
        path: `${path}.footerActions`,
        message: "Must be an array",
      });
    } else if (block.footerActions.length > MAX_CARD_FOOTER_ACTIONS) {
      errors.push({
        path: `${path}.footerActions`,
        message: `Maximum ${MAX_CARD_FOOTER_ACTIONS} actions`,
      });
    } else {
      for (let i = 0; i < block.footerActions.length; i++) {
        validateActionElement(
          block.footerActions[i] as ActionElement,
          `${path}.footerActions[${i}]`,
          errors,
        );
      }
    }
  }
}

function validateListBlock(
  block: { items?: unknown[] },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.items)) {
    errors.push({ path: `${path}.items`, message: "Must be an array" });
  } else if (block.items.length > MAX_LIST_ITEMS) {
    errors.push({
      path: `${path}.items`,
      message: `Maximum ${MAX_LIST_ITEMS} items`,
    });
  } else {
    for (let i = 0; i < block.items.length; i++) {
      const item = block.items[i] as { text?: unknown };
      if (!item || typeof item !== "object") {
        errors.push({
          path: `${path}.items[${i}]`,
          message: "Invalid list item",
        });
        continue;
      }
      if (typeof item.text !== "string" || item.text.length === 0) {
        errors.push({
          path: `${path}.items[${i}].text`,
          message: "Item text is required",
        });
      }
    }
  }
}

function validateProgressBlock(
  block: { value?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.value !== "number") {
    errors.push({ path: `${path}.value`, message: "Must be a number" });
  } else if (block.value < 0 || block.value > 100) {
    errors.push({
      path: `${path}.value`,
      message: "Must be between 0 and 100",
    });
  }
}

function validateAlertBlock(
  block: { severity?: unknown; text?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (
    !block.severity ||
    !["info", "warning", "success", "error"].includes(block.severity as string)
  ) {
    errors.push({
      path: `${path}.severity`,
      message: "Must be info, warning, success, or error",
    });
  }
  if (typeof block.text !== "string") {
    errors.push({ path: `${path}.text`, message: "Must be a string" });
  } else if (block.text.length > MAX_ALERT_TEXT_LENGTH) {
    errors.push({
      path: `${path}.text`,
      message: `Maximum ${MAX_ALERT_TEXT_LENGTH} characters`,
    });
  }
}

function validateBadgeGroupBlock(
  block: { badges?: unknown[] },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.badges)) {
    errors.push({ path: `${path}.badges`, message: "Must be an array" });
  } else if (block.badges.length > MAX_BADGES) {
    errors.push({
      path: `${path}.badges`,
      message: `Maximum ${MAX_BADGES} badges`,
    });
  } else {
    for (let i = 0; i < block.badges.length; i++) {
      const badge = block.badges[i] as { label?: unknown; color?: unknown };
      if (!badge || typeof badge !== "object") {
        errors.push({ path: `${path}.badges[${i}]`, message: "Invalid badge" });
        continue;
      }
      if (typeof badge.label !== "string" || badge.label.length === 0) {
        errors.push({
          path: `${path}.badges[${i}].label`,
          message: "Badge label is required",
        });
      }
      if (badge.color && !HEX_COLOR_REGEX.test(badge.color as string)) {
        errors.push({
          path: `${path}.badges[${i}].color`,
          message: "Must be a valid hex color (#RRGGBB)",
        });
      }
    }
  }
}

function validateSvgBlock(
  block: {
    content?: unknown;
    viewBox?: unknown;
    width?: unknown;
    maxHeight?: unknown;
    alt?: unknown;
    animationBehavior?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.content !== "string" || block.content.length === 0) {
    errors.push({
      path: `${path}.content`,
      message: "SVG content is required",
    });
  } else if (block.content.length > MAX_SVG_LENGTH) {
    errors.push({
      path: `${path}.content`,
      message: `Maximum ${MAX_SVG_LENGTH} characters`,
    });
  }
  if (block.viewBox !== undefined) {
    if (typeof block.viewBox !== "string") {
      errors.push({ path: `${path}.viewBox`, message: "Must be a string" });
    } else if (!isValidViewBox(block.viewBox)) {
      errors.push({
        path: `${path}.viewBox`,
        message: "Must be a valid viewBox (e.g. '0 0 400 300')",
      });
    }
  }
  if (block.width !== undefined) {
    if (typeof block.width !== "string") {
      errors.push({ path: `${path}.width`, message: "Must be a string" });
    } else if (!CSS_DIMENSION_REGEX.test(block.width)) {
      errors.push({
        path: `${path}.width`,
        message: "Must be a CSS dimension (e.g. '100%', '400px')",
      });
    }
  }
  if (block.maxHeight !== undefined) {
    if (typeof block.maxHeight !== "string") {
      errors.push({ path: `${path}.maxHeight`, message: "Must be a string" });
    } else if (!CSS_DIMENSION_REGEX.test(block.maxHeight)) {
      errors.push({
        path: `${path}.maxHeight`,
        message: "Must be a CSS dimension (e.g. '500px', '100%')",
      });
    }
  }
  if (block.alt !== undefined) {
    if (typeof block.alt !== "string") {
      errors.push({ path: `${path}.alt`, message: "Must be a string" });
    } else if (block.alt.length > 500) {
      errors.push({
        path: `${path}.alt`,
        message: "Maximum 500 characters",
      });
    }
  }
  if (
    block.animationBehavior !== undefined &&
    !["autoplay", "reduced-motion", "paused"].includes(
      block.animationBehavior as string,
    )
  ) {
    errors.push({
      path: `${path}.animationBehavior`,
      message: "Must be autoplay, reduced-motion, or paused",
    });
  }
}

function validateAccordionBlock(
  block: { sections?: unknown[] },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.sections)) {
    errors.push({ path: `${path}.sections`, message: "Must be an array" });
  } else if (block.sections.length > MAX_ACCORDION_SECTIONS) {
    errors.push({
      path: `${path}.sections`,
      message: `Maximum ${MAX_ACCORDION_SECTIONS} sections`,
    });
  } else {
    for (let i = 0; i < block.sections.length; i++) {
      const section = block.sections[i] as {
        title?: unknown;
        content?: unknown;
      };
      if (!section || typeof section !== "object") {
        errors.push({
          path: `${path}.sections[${i}]`,
          message: "Invalid section",
        });
        continue;
      }
      if (typeof section.title !== "string" || section.title.length === 0) {
        errors.push({
          path: `${path}.sections[${i}].title`,
          message: "Section title is required",
        });
      }
      if (typeof section.content !== "string") {
        errors.push({
          path: `${path}.sections[${i}].content`,
          message: "Section content is required",
        });
      } else if (section.content.length > MAX_ACCORDION_CONTENT_LENGTH) {
        errors.push({
          path: `${path}.sections[${i}].content`,
          message: `Maximum ${MAX_ACCORDION_CONTENT_LENGTH} characters`,
        });
      }
    }
  }
}
