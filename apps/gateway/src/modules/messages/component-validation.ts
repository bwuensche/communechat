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
const MAX_STAT_DELTA_ITEMS = 12;
const MAX_COMPARISON_ATTRIBUTES = 10;
const MAX_TIMELINE_EVENTS = 20;
const MAX_STEPPER_STEPS = 8;
const MAX_DIFF_LINES = 100;
const MAX_SPARKLINE_METRICS = 6;
const MAX_SPARKLINE_DATA_POINTS = 100;
const MAX_POLL_OPTIONS = 10;
const MAX_CHECKLIST_ITEMS = 20;
const MAX_HEATMAP_DATA_POINTS = 366;
const MAX_APPROVAL_CODE_LENGTH = 8000;
const MAX_APPROVAL_REQUIRED = 50;
const MAX_VERDICT_LENGTH = 500;
const MAX_POLL_QUESTION_LENGTH = 500;
const MAX_MEDIA_GALLERY_ITEMS = 20;
const MAX_BLOCK_UPDATES = 20;
const MAX_URL_LENGTH = 2048;
const MAX_MAP_MARKERS = 50;
const MAX_MAP_ROUTES = 10;
const MAX_MAP_ROUTE_POINTS = 500;
const MAX_MAP_MARKER_LABEL_LENGTH = 200;
const MAX_MAP_MARKER_DESCRIPTION_LENGTH = 500;
const MAX_MAP_ROUTE_LABEL_LENGTH = 200;
const MAX_MAP_ID_LENGTH = 100;
const MAX_MAP_MARKER_ICON_LENGTH = 50;
const ACTION_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const SAFE_URL_REGEX = /^https?:\/\//i;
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

function validateUrl(
  url: unknown,
  path: string,
  errors: ValidationError[],
): void {
  if (typeof url !== "string" || url.length === 0) {
    errors.push({ path, message: "URL is required" });
    return;
  }
  if (!SAFE_URL_REGEX.test(url)) {
    errors.push({ path, message: "URL must use https or http scheme" });
  }
  if (url.length > MAX_URL_LENGTH) {
    errors.push({ path, message: "URL exceeds maximum length" });
  }
}

export { MAX_BLOCK_UPDATES };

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
    // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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

export function validateBlock(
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
            // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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
      } else if (block.items.length > MAX_MEDIA_GALLERY_ITEMS) {
        errors.push({
          path: `${path}.items`,
          message: `Maximum ${MAX_MEDIA_GALLERY_ITEMS} items`,
        });
      } else {
        for (let i = 0; i < block.items.length; i++) {
          // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
          const item = block.items[i] as { url?: unknown };
          validateUrl(item?.url, `${path}.items[${i}].url`, errors);
        }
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

    case "stat-delta":
      validateStatDeltaBlock(block as any, path, errors);
      break;

    case "comparison":
      validateComparisonBlock(block as any, path, errors);
      break;

    case "timeline":
      validateTimelineBlock(block as any, path, errors);
      break;

    case "stepper":
      validateStepperBlock(block as any, path, errors);
      break;

    case "approval":
      validateApprovalBlock(block as any, path, errors);
      break;

    case "diff-viewer":
      validateDiffViewerBlock(block as any, path, errors);
      break;

    case "sparkline-row":
      validateSparklineRowBlock(block as any, path, errors);
      break;

    case "poll":
      validatePollBlock(block as any, path, errors);
      break;

    case "checklist":
      validateChecklistBlock(block as any, path, errors);
      break;

    case "heatmap-calendar":
      validateHeatmapCalendarBlock(block as any, path, errors);
      break;

    case "map":
      validateMapBlock(block as any, path, errors);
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
    const btn = element as { trustCue?: unknown; url?: unknown };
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
    if (btn.url !== undefined) {
      validateUrl(btn.url, `${path}.url`, errors);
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
    if (ti.maxLength !== undefined) {
      if (typeof ti.maxLength !== "number" || ti.maxLength < 1) {
        errors.push({
          path: `${path}.maxLength`,
          message: "Must be a positive number",
        });
      }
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
  const acc = accessory as { type: string; url?: unknown };
  if (acc.type === "thumbnail") {
    validateUrl(acc.url, `${path}.url`, errors);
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
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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
  block: {
    title?: unknown;
    body?: unknown;
    thumbnail?: unknown;
    footerActions?: unknown[];
  },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.title !== "string" || block.title.length === 0) {
    errors.push({ path: `${path}.title`, message: "Card title is required" });
  }
  if (block.thumbnail !== undefined) {
    const thumb = block.thumbnail as { url?: unknown };
    if (thumb && typeof thumb === "object") {
      validateUrl(thumb.url, `${path}.thumbnail.url`, errors);
    }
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
          // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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

function validateStatDeltaBlock(
  block: { stats?: unknown[]; columns?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.stats)) {
    errors.push({ path: `${path}.stats`, message: "Must be an array" });
  } else if (block.stats.length > MAX_STAT_DELTA_ITEMS) {
    errors.push({
      path: `${path}.stats`,
      message: `Maximum ${MAX_STAT_DELTA_ITEMS} items`,
    });
  } else {
    for (let i = 0; i < block.stats.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const stat = block.stats[i] as {
        label?: unknown;
        delta?: unknown;
        value?: unknown;
      };
      if (!stat || typeof stat !== "object") {
        errors.push({
          path: `${path}.stats[${i}]`,
          message: "Invalid stat",
        });
        continue;
      }
      if (typeof stat.label !== "string" || stat.label.length === 0) {
        errors.push({
          path: `${path}.stats[${i}].label`,
          message: "Stat label is required",
        });
      }
      if (typeof stat.delta !== "number") {
        errors.push({
          path: `${path}.stats[${i}].delta`,
          message: "Must be a number",
        });
      }
      if (
        stat.value !== undefined &&
        typeof stat.value !== "string" &&
        typeof stat.value !== "number"
      ) {
        errors.push({
          path: `${path}.stats[${i}].value`,
          message: "Must be a string or number",
        });
      }
    }
  }
  if (
    block.columns !== undefined &&
    ![2, 3, 4].includes(block.columns as number)
  ) {
    errors.push({
      path: `${path}.columns`,
      message: "Must be 2, 3, or 4",
    });
  }
}

function validateComparisonBlock(
  block: {
    subjectA?: unknown;
    subjectB?: unknown;
    attributes?: unknown[];
    verdict?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  const subA = block.subjectA as { label?: unknown } | undefined;
  if (!subA || typeof subA !== "object") {
    errors.push({ path: `${path}.subjectA`, message: "Subject A is required" });
  } else if (typeof subA.label !== "string" || subA.label.length === 0) {
    errors.push({
      path: `${path}.subjectA.label`,
      message: "Subject A label is required",
    });
  }

  const subB = block.subjectB as { label?: unknown } | undefined;
  if (!subB || typeof subB !== "object") {
    errors.push({ path: `${path}.subjectB`, message: "Subject B is required" });
  } else if (typeof subB.label !== "string" || subB.label.length === 0) {
    errors.push({
      path: `${path}.subjectB.label`,
      message: "Subject B label is required",
    });
  }

  if (!Array.isArray(block.attributes)) {
    errors.push({ path: `${path}.attributes`, message: "Must be an array" });
  } else if (block.attributes.length > MAX_COMPARISON_ATTRIBUTES) {
    errors.push({
      path: `${path}.attributes`,
      message: `Maximum ${MAX_COMPARISON_ATTRIBUTES} attributes`,
    });
  } else {
    for (let i = 0; i < block.attributes.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const attr = block.attributes[i] as {
        label?: unknown;
        valueA?: unknown;
        valueB?: unknown;
        winner?: unknown;
        type?: unknown;
      };
      if (!attr || typeof attr !== "object") {
        errors.push({
          path: `${path}.attributes[${i}]`,
          message: "Invalid attribute",
        });
        continue;
      }
      if (typeof attr.label !== "string" || attr.label.length === 0) {
        errors.push({
          path: `${path}.attributes[${i}].label`,
          message: "Attribute label is required",
        });
      }
      if (attr.valueA === undefined) {
        errors.push({
          path: `${path}.attributes[${i}].valueA`,
          message: "valueA is required",
        });
      }
      if (attr.valueB === undefined) {
        errors.push({
          path: `${path}.attributes[${i}].valueB`,
          message: "valueB is required",
        });
      }
      if (
        attr.winner !== undefined &&
        !["a", "b", "tie"].includes(attr.winner as string)
      ) {
        errors.push({
          path: `${path}.attributes[${i}].winner`,
          message: "Must be 'a', 'b', or 'tie'",
        });
      }
      if (
        attr.type !== undefined &&
        !["text", "score", "bar"].includes(attr.type as string)
      ) {
        errors.push({
          path: `${path}.attributes[${i}].type`,
          message: "Must be 'text', 'score', or 'bar'",
        });
      }
    }
  }
  if (block.verdict !== undefined) {
    if (typeof block.verdict !== "string") {
      errors.push({ path: `${path}.verdict`, message: "Must be a string" });
    } else if (block.verdict.length > MAX_VERDICT_LENGTH) {
      errors.push({
        path: `${path}.verdict`,
        message: `Maximum ${MAX_VERDICT_LENGTH} characters`,
      });
    }
  }
}

function validateTimelineBlock(
  block: { events?: unknown[]; direction?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.events)) {
    errors.push({ path: `${path}.events`, message: "Must be an array" });
  } else if (block.events.length > MAX_TIMELINE_EVENTS) {
    errors.push({
      path: `${path}.events`,
      message: `Maximum ${MAX_TIMELINE_EVENTS} events`,
    });
  } else {
    for (let i = 0; i < block.events.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const event = block.events[i] as { label?: unknown; status?: unknown };
      if (!event || typeof event !== "object") {
        errors.push({
          path: `${path}.events[${i}]`,
          message: "Invalid event",
        });
        continue;
      }
      if (typeof event.label !== "string" || event.label.length === 0) {
        errors.push({
          path: `${path}.events[${i}].label`,
          message: "Event label is required",
        });
      }
      if (
        event.status !== undefined &&
        !["success", "warning", "error", "info", "pending", "active"].includes(
          event.status as string,
        )
      ) {
        errors.push({
          path: `${path}.events[${i}].status`,
          message:
            "Must be 'success', 'warning', 'error', 'info', 'pending', or 'active'",
        });
      }
    }
  }
  if (
    block.direction !== undefined &&
    !["asc", "desc"].includes(block.direction as string)
  ) {
    errors.push({
      path: `${path}.direction`,
      message: "Must be 'asc' or 'desc'",
    });
  }
}

function validateStepperBlock(
  block: { steps?: unknown[]; currentStep?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.steps)) {
    errors.push({ path: `${path}.steps`, message: "Must be an array" });
  } else if (block.steps.length > MAX_STEPPER_STEPS) {
    errors.push({
      path: `${path}.steps`,
      message: `Maximum ${MAX_STEPPER_STEPS} steps`,
    });
  } else {
    for (let i = 0; i < block.steps.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const step = block.steps[i] as { label?: unknown; status?: unknown };
      if (!step || typeof step !== "object") {
        errors.push({
          path: `${path}.steps[${i}]`,
          message: "Invalid step",
        });
        continue;
      }
      if (typeof step.label !== "string" || step.label.length === 0) {
        errors.push({
          path: `${path}.steps[${i}].label`,
          message: "Step label is required",
        });
      }
      if (
        !step.status ||
        !["pending", "active", "completed", "error"].includes(
          step.status as string,
        )
      ) {
        errors.push({
          path: `${path}.steps[${i}].status`,
          message: "Must be 'pending', 'active', 'completed', or 'error'",
        });
      }
    }
  }
  if (
    block.currentStep !== undefined &&
    typeof block.currentStep !== "number"
  ) {
    errors.push({
      path: `${path}.currentStep`,
      message: "Must be a number",
    });
  }
}

function validateApprovalBlock(
  block: {
    title?: unknown;
    status?: unknown;
    approveAction?: unknown;
    rejectAction?: unknown;
    codePreview?: unknown;
    requiredApprovals?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.title !== "string" || block.title.length === 0) {
    errors.push({
      path: `${path}.title`,
      message: "Approval title is required",
    });
  }
  if (
    !block.status ||
    !["pending", "approved", "rejected", "expired"].includes(
      block.status as string,
    )
  ) {
    errors.push({
      path: `${path}.status`,
      message: "Must be 'pending', 'approved', 'rejected', or 'expired'",
    });
  }
  validateActionId(block.approveAction, `${path}.approveAction`, errors);
  validateActionId(block.rejectAction, `${path}.rejectAction`, errors);
  if (block.codePreview !== undefined) {
    if (typeof block.codePreview !== "string") {
      errors.push({
        path: `${path}.codePreview`,
        message: "Must be a string",
      });
    } else if (block.codePreview.length > MAX_APPROVAL_CODE_LENGTH) {
      errors.push({
        path: `${path}.codePreview`,
        message: `Maximum ${MAX_APPROVAL_CODE_LENGTH} characters`,
      });
    }
  }
  if (block.requiredApprovals !== undefined) {
    if (
      typeof block.requiredApprovals !== "number" ||
      block.requiredApprovals < 1 ||
      block.requiredApprovals > MAX_APPROVAL_REQUIRED
    ) {
      errors.push({
        path: `${path}.requiredApprovals`,
        message: `Must be a number between 1 and ${MAX_APPROVAL_REQUIRED}`,
      });
    }
  }
}

function validateDiffViewerBlock(
  block: { lines?: unknown[]; additions?: unknown; deletions?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.lines)) {
    errors.push({ path: `${path}.lines`, message: "Must be an array" });
  } else if (block.lines.length > MAX_DIFF_LINES) {
    errors.push({
      path: `${path}.lines`,
      message: `Maximum ${MAX_DIFF_LINES} lines`,
    });
  } else {
    for (let i = 0; i < block.lines.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const line = block.lines[i] as { type?: unknown; content?: unknown };
      if (!line || typeof line !== "object") {
        errors.push({
          path: `${path}.lines[${i}]`,
          message: "Invalid line",
        });
        continue;
      }
      if (
        !line.type ||
        !["context", "added", "removed", "hunk"].includes(line.type as string)
      ) {
        errors.push({
          path: `${path}.lines[${i}].type`,
          message: "Must be 'context', 'added', 'removed', or 'hunk'",
        });
      }
      if (typeof line.content !== "string") {
        errors.push({
          path: `${path}.lines[${i}].content`,
          message: "Must be a string",
        });
      }
    }
  }
  if (block.additions !== undefined && typeof block.additions !== "number") {
    errors.push({
      path: `${path}.additions`,
      message: "Must be a number",
    });
  }
  if (block.deletions !== undefined && typeof block.deletions !== "number") {
    errors.push({
      path: `${path}.deletions`,
      message: "Must be a number",
    });
  }
}

function validateSparklineRowBlock(
  block: { metrics?: unknown[] },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.metrics)) {
    errors.push({ path: `${path}.metrics`, message: "Must be an array" });
  } else if (block.metrics.length > MAX_SPARKLINE_METRICS) {
    errors.push({
      path: `${path}.metrics`,
      message: `Maximum ${MAX_SPARKLINE_METRICS} metrics`,
    });
  } else {
    for (let i = 0; i < block.metrics.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const metric = block.metrics[i] as {
        label?: unknown;
        value?: unknown;
        values?: unknown;
        trend?: unknown;
        color?: unknown;
      };
      if (!metric || typeof metric !== "object") {
        errors.push({
          path: `${path}.metrics[${i}]`,
          message: "Invalid metric",
        });
        continue;
      }
      if (typeof metric.label !== "string" || metric.label.length === 0) {
        errors.push({
          path: `${path}.metrics[${i}].label`,
          message: "Metric label is required",
        });
      }
      if (
        metric.value === undefined ||
        (typeof metric.value !== "string" && typeof metric.value !== "number")
      ) {
        errors.push({
          path: `${path}.metrics[${i}].value`,
          message: "Must be a string or number",
        });
      }
      if (metric.values !== undefined) {
        if (!Array.isArray(metric.values)) {
          errors.push({
            path: `${path}.metrics[${i}].values`,
            message: "Must be an array",
          });
        } else if (metric.values.length > MAX_SPARKLINE_DATA_POINTS) {
          errors.push({
            path: `${path}.metrics[${i}].values`,
            message: `Maximum ${MAX_SPARKLINE_DATA_POINTS} data points`,
          });
        } else if (
          !metric.values.every((v: unknown) => typeof v === "number")
        ) {
          errors.push({
            path: `${path}.metrics[${i}].values`,
            message: "All values must be numbers",
          });
        }
      }
      if (
        metric.trend !== undefined &&
        !["up", "down", "flat"].includes(metric.trend as string)
      ) {
        errors.push({
          path: `${path}.metrics[${i}].trend`,
          message: "Must be 'up', 'down', or 'flat'",
        });
      }
      if (
        metric.color !== undefined &&
        !["primary", "success", "warning", "error"].includes(
          metric.color as string,
        )
      ) {
        errors.push({
          path: `${path}.metrics[${i}].color`,
          message: "Must be 'primary', 'success', 'warning', or 'error'",
        });
      }
    }
  }
}

function validatePollBlock(
  block: {
    question?: unknown;
    options?: unknown[];
    status?: unknown;
    voteAction?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  if (typeof block.question !== "string" || block.question.length === 0) {
    errors.push({
      path: `${path}.question`,
      message: "Poll question is required",
    });
  } else if (block.question.length > MAX_POLL_QUESTION_LENGTH) {
    errors.push({
      path: `${path}.question`,
      message: `Maximum ${MAX_POLL_QUESTION_LENGTH} characters`,
    });
  }
  if (!Array.isArray(block.options)) {
    errors.push({ path: `${path}.options`, message: "Must be an array" });
  } else if (block.options.length > MAX_POLL_OPTIONS) {
    errors.push({
      path: `${path}.options`,
      message: `Maximum ${MAX_POLL_OPTIONS} options`,
    });
  } else {
    for (let i = 0; i < block.options.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const option = block.options[i] as { id?: unknown; label?: unknown };
      if (!option || typeof option !== "object") {
        errors.push({
          path: `${path}.options[${i}]`,
          message: "Invalid option",
        });
        continue;
      }
      if (typeof option.id !== "string" || option.id.length === 0) {
        errors.push({
          path: `${path}.options[${i}].id`,
          message: "Option id is required",
        });
      }
      if (typeof option.label !== "string" || option.label.length === 0) {
        errors.push({
          path: `${path}.options[${i}].label`,
          message: "Option label is required",
        });
      }
    }
  }
  if (
    block.status !== undefined &&
    !["open", "closed"].includes(block.status as string)
  ) {
    errors.push({
      path: `${path}.status`,
      message: "Must be 'open' or 'closed'",
    });
  }
  validateActionId(block.voteAction, `${path}.voteAction`, errors);
}

function validateChecklistBlock(
  block: { items?: unknown[]; checkAction?: unknown; submitAction?: unknown },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.items)) {
    errors.push({ path: `${path}.items`, message: "Must be an array" });
  } else if (block.items.length > MAX_CHECKLIST_ITEMS) {
    errors.push({
      path: `${path}.items`,
      message: `Maximum ${MAX_CHECKLIST_ITEMS} items`,
    });
  } else {
    for (let i = 0; i < block.items.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const item = block.items[i] as {
        id?: unknown;
        label?: unknown;
        checked?: unknown;
      };
      if (!item || typeof item !== "object") {
        errors.push({
          path: `${path}.items[${i}]`,
          message: "Invalid item",
        });
        continue;
      }
      if (typeof item.id !== "string" || item.id.length === 0) {
        errors.push({
          path: `${path}.items[${i}].id`,
          message: "Item id is required",
        });
      }
      if (typeof item.label !== "string" || item.label.length === 0) {
        errors.push({
          path: `${path}.items[${i}].label`,
          message: "Item label is required",
        });
      }
      if (typeof item.checked !== "boolean") {
        errors.push({
          path: `${path}.items[${i}].checked`,
          message: "Must be a boolean",
        });
      }
    }
  }
  validateActionId(block.checkAction, `${path}.checkAction`, errors);
  if (block.submitAction !== undefined) {
    validateActionId(block.submitAction, `${path}.submitAction`, errors);
  }
}

function validateHeatmapCalendarBlock(
  block: {
    data?: unknown[];
    colorScheme?: unknown;
    summary?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  if (!Array.isArray(block.data)) {
    errors.push({ path: `${path}.data`, message: "Must be an array" });
  } else if (block.data.length > MAX_HEATMAP_DATA_POINTS) {
    errors.push({
      path: `${path}.data`,
      message: `Maximum ${MAX_HEATMAP_DATA_POINTS} data points`,
    });
  } else {
    for (let i = 0; i < block.data.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
      const point = block.data[i] as { date?: unknown; value?: unknown };
      if (!point || typeof point !== "object") {
        errors.push({
          path: `${path}.data[${i}]`,
          message: "Invalid data point",
        });
        continue;
      }
      if (typeof point.date !== "string" || point.date.length === 0) {
        errors.push({
          path: `${path}.data[${i}].date`,
          message: "Date is required",
        });
      }
      if (typeof point.value !== "number") {
        errors.push({
          path: `${path}.data[${i}].value`,
          message: "Must be a number",
        });
      }
    }
  }
  if (
    block.colorScheme !== undefined &&
    !["primary", "success", "warning", "error"].includes(
      block.colorScheme as string,
    )
  ) {
    errors.push({
      path: `${path}.colorScheme`,
      message: "Must be 'primary', 'success', 'warning', or 'error'",
    });
  }
  if (block.summary !== undefined) {
    if (typeof block.summary !== "string") {
      errors.push({ path: `${path}.summary`, message: "Must be a string" });
    } else if (block.summary.length > MAX_VERDICT_LENGTH) {
      errors.push({
        path: `${path}.summary`,
        message: `Maximum ${MAX_VERDICT_LENGTH} characters`,
      });
    }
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
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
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

// =============================================================================
// Map Block Validator (F053)
// =============================================================================

function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    isFinite(lat) &&
    isFinite(lng)
  );
}

function validateMapBlock(
  block: {
    center?: unknown;
    zoom?: unknown;
    markers?: unknown[];
    routes?: unknown[];
    maxHeight?: unknown;
    tileLayer?: unknown;
    interactive?: unknown;
    fitBounds?: unknown;
  },
  path: string,
  errors: ValidationError[],
): void {
  // center is required: [lat, lng]
  if (!Array.isArray(block.center) || block.center.length !== 2) {
    errors.push({
      path: `${path}.center`,
      message: "Must be an array of [lat, lng]",
    });
  } else if (!isValidLatLng(block.center[0], block.center[1])) {
    errors.push({
      path: `${path}.center`,
      message: "Must be valid coordinates (lat: -90..90, lng: -180..180)",
    });
  }

  // zoom
  if (block.zoom !== undefined) {
    if (
      typeof block.zoom !== "number" ||
      !Number.isInteger(block.zoom) ||
      block.zoom < 1 ||
      block.zoom > 20
    ) {
      errors.push({
        path: `${path}.zoom`,
        message: "Must be an integer between 1 and 20",
      });
    }
  }

  // markers
  if (block.markers !== undefined) {
    if (!Array.isArray(block.markers)) {
      errors.push({ path: `${path}.markers`, message: "Must be an array" });
    } else if (block.markers.length > MAX_MAP_MARKERS) {
      errors.push({
        path: `${path}.markers`,
        message: `Maximum ${MAX_MAP_MARKERS} markers`,
      });
    } else {
      for (let i = 0; i < block.markers.length; i++) {
        // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
        const marker = block.markers[i] as {
          id?: unknown;
          lat?: unknown;
          lng?: unknown;
          label?: unknown;
          description?: unknown;
          color?: unknown;
          icon?: unknown;
          clickAction?: unknown;
        };
        if (!marker || typeof marker !== "object") {
          errors.push({
            path: `${path}.markers[${i}]`,
            message: "Invalid marker",
          });
          continue;
        }
        if (
          typeof marker.id !== "string" ||
          marker.id.length === 0 ||
          marker.id.length > MAX_MAP_ID_LENGTH
        ) {
          errors.push({
            path: `${path}.markers[${i}].id`,
            message: `Marker id must be 1-${MAX_MAP_ID_LENGTH} characters`,
          });
        }
        if (!isValidLatLng(marker.lat, marker.lng)) {
          errors.push({
            path: `${path}.markers[${i}]`,
            message: "Must have valid lat/lng coordinates",
          });
        }
        if (marker.label !== undefined) {
          if (typeof marker.label !== "string") {
            errors.push({
              path: `${path}.markers[${i}].label`,
              message: "Must be a string",
            });
          } else if (marker.label.length > MAX_MAP_MARKER_LABEL_LENGTH) {
            errors.push({
              path: `${path}.markers[${i}].label`,
              message: `Maximum ${MAX_MAP_MARKER_LABEL_LENGTH} characters`,
            });
          }
        }
        if (marker.description !== undefined) {
          if (typeof marker.description !== "string") {
            errors.push({
              path: `${path}.markers[${i}].description`,
              message: "Must be a string",
            });
          } else if (
            marker.description.length > MAX_MAP_MARKER_DESCRIPTION_LENGTH
          ) {
            errors.push({
              path: `${path}.markers[${i}].description`,
              message: `Maximum ${MAX_MAP_MARKER_DESCRIPTION_LENGTH} characters`,
            });
          }
        }
        if (
          marker.color !== undefined &&
          !HEX_COLOR_REGEX.test(marker.color as string)
        ) {
          errors.push({
            path: `${path}.markers[${i}].color`,
            message: "Must be a valid hex color (#RRGGBB)",
          });
        }
        if (marker.icon !== undefined) {
          if (typeof marker.icon !== "string") {
            errors.push({
              path: `${path}.markers[${i}].icon`,
              message: "Must be a string",
            });
          } else if (marker.icon.length > MAX_MAP_MARKER_ICON_LENGTH) {
            errors.push({
              path: `${path}.markers[${i}].icon`,
              message: `Maximum ${MAX_MAP_MARKER_ICON_LENGTH} characters`,
            });
          }
        }
        if (marker.clickAction !== undefined) {
          validateActionId(
            marker.clickAction,
            `${path}.markers[${i}].clickAction`,
            errors,
          );
        }
      }
    }
  }

  // routes
  if (block.routes !== undefined) {
    if (!Array.isArray(block.routes)) {
      errors.push({ path: `${path}.routes`, message: "Must be an array" });
    } else if (block.routes.length > MAX_MAP_ROUTES) {
      errors.push({
        path: `${path}.routes`,
        message: `Maximum ${MAX_MAP_ROUTES} routes`,
      });
    } else {
      for (let i = 0; i < block.routes.length; i++) {
        // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
        const route = block.routes[i] as {
          id?: unknown;
          points?: unknown;
          color?: unknown;
          weight?: unknown;
          label?: unknown;
        };
        if (!route || typeof route !== "object") {
          errors.push({
            path: `${path}.routes[${i}]`,
            message: "Invalid route",
          });
          continue;
        }
        if (
          typeof route.id !== "string" ||
          route.id.length === 0 ||
          route.id.length > MAX_MAP_ID_LENGTH
        ) {
          errors.push({
            path: `${path}.routes[${i}].id`,
            message: `Route id must be 1-${MAX_MAP_ID_LENGTH} characters`,
          });
        }
        if (!Array.isArray(route.points)) {
          errors.push({
            path: `${path}.routes[${i}].points`,
            message: "Must be an array of [lat, lng] pairs",
          });
        } else if (route.points.length > MAX_MAP_ROUTE_POINTS) {
          errors.push({
            path: `${path}.routes[${i}].points`,
            message: `Maximum ${MAX_MAP_ROUTE_POINTS} points per route`,
          });
        } else {
          for (let j = 0; j < route.points.length; j++) {
            // eslint-disable-next-line security/detect-object-injection -- numeric loop index into typed array
            const pt = route.points[j] as unknown;
            if (
              !Array.isArray(pt) ||
              pt.length !== 2 ||
              !isValidLatLng(pt[0], pt[1])
            ) {
              errors.push({
                path: `${path}.routes[${i}].points[${j}]`,
                message: "Must be a valid [lat, lng] pair",
              });
              break; // don't spam errors for every point
            }
          }
        }
        if (
          route.color !== undefined &&
          !HEX_COLOR_REGEX.test(route.color as string)
        ) {
          errors.push({
            path: `${path}.routes[${i}].color`,
            message: "Must be a valid hex color (#RRGGBB)",
          });
        }
        if (route.weight !== undefined) {
          if (
            typeof route.weight !== "number" ||
            route.weight < 1 ||
            route.weight > 10
          ) {
            errors.push({
              path: `${path}.routes[${i}].weight`,
              message: "Must be a number between 1 and 10",
            });
          }
        }
        if (route.label !== undefined) {
          if (typeof route.label !== "string") {
            errors.push({
              path: `${path}.routes[${i}].label`,
              message: "Must be a string",
            });
          } else if (route.label.length > MAX_MAP_ROUTE_LABEL_LENGTH) {
            errors.push({
              path: `${path}.routes[${i}].label`,
              message: `Maximum ${MAX_MAP_ROUTE_LABEL_LENGTH} characters`,
            });
          }
        }
      }
    }
  }

  // maxHeight
  if (block.maxHeight !== undefined) {
    if (typeof block.maxHeight !== "string") {
      errors.push({ path: `${path}.maxHeight`, message: "Must be a string" });
    } else if (!CSS_DIMENSION_REGEX.test(block.maxHeight)) {
      errors.push({
        path: `${path}.maxHeight`,
        message: "Must be a CSS dimension (e.g. '400px', '50vh')",
      });
    }
  }

  // tileLayer
  if (
    block.tileLayer !== undefined &&
    !["osm", "satellite"].includes(block.tileLayer as string)
  ) {
    errors.push({
      path: `${path}.tileLayer`,
      message: "Must be 'osm' or 'satellite'",
    });
  }

  // interactive
  if (
    block.interactive !== undefined &&
    typeof block.interactive !== "boolean"
  ) {
    errors.push({
      path: `${path}.interactive`,
      message: "Must be a boolean",
    });
  }

  // fitBounds
  if (block.fitBounds !== undefined && typeof block.fitBounds !== "boolean") {
    errors.push({
      path: `${path}.fitBounds`,
      message: "Must be a boolean",
    });
  }
}
