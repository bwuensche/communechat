// GenUI Component Message Types
// Structured interactive UI blocks for bot/agent messages

// =============================================================================
// Block Types (B3)
// =============================================================================

export interface TextBlock {
  type: "text";
  text: string; // max 4000 chars, supports markdown
}

export interface SectionBlock {
  type: "section";
  text?: string;
  fields?: string[]; // max 10
  accessory?: SectionAccessory;
}

export interface ActionsBlock {
  type: "actions";
  elements: ActionElement[]; // max 10
}

export interface MediaGalleryBlock {
  type: "media-gallery";
  items: MediaItem[];
}

export interface SeparatorBlock {
  type: "separator";
  spacing?: "small" | "large";
  divider?: boolean;
}

export interface CodeComponentBlock {
  type: "code";
  language?: string;
  code: string; // max 8000 chars
}

export interface TableBlock {
  type: "table";
  headers: string[];
  rows: string[][];
  striped?: boolean;
}

export type ComponentBlock =
  | TextBlock
  | SectionBlock
  | ActionsBlock
  | MediaGalleryBlock
  | SeparatorBlock
  | CodeComponentBlock
  | TableBlock;

// =============================================================================
// Elements
// =============================================================================

export interface ButtonElement {
  type: "button";
  label: string;
  action: string; // alphanumeric + hyphens, max 100 chars
  style?: ButtonStyle;
  disabled?: boolean;
}

export interface SelectElement {
  type: "select";
  action: string; // alphanumeric + hyphens, max 100 chars
  placeholder?: string;
  options: SelectOption[];
  disabled?: boolean;
}

export interface SelectOption {
  label: string;
  value: string;
  description?: string;
}

export type ActionElement = ButtonElement | SelectElement;

export type ButtonStyle = "primary" | "secondary" | "success" | "danger";

// =============================================================================
// Section Accessories
// =============================================================================

export interface ThumbnailAccessory {
  type: "thumbnail";
  url: string;
  alt?: string;
}

export type SectionAccessory = ThumbnailAccessory | ButtonElement;

// =============================================================================
// Media Items
// =============================================================================

export interface MediaItem {
  url: string;
  alt?: string;
  title?: string;
}

// =============================================================================
// Container (B2)
// =============================================================================

export type ContainerVariant =
  | "default"
  | "info"
  | "warning"
  | "success"
  | "error";

export interface ContainerStyle {
  accentColor?: string; // hex color
  variant?: ContainerVariant;
}

// =============================================================================
// Top-level Component Message (B2)
// =============================================================================

export interface ComponentMessage {
  text?: string; // fallback text for notifications/search
  container?: ContainerStyle;
  blocks: ComponentBlock[]; // max 20
  modal?: ModalSpec; // optional modal definition
}

// =============================================================================
// Modal (B4)
// =============================================================================

export interface ModalSpec {
  title: string;
  triggerAction: string; // which button action opens this modal
  submitLabel?: string;
  cancelLabel?: string;
  fields: ModalField[]; // max 10
}

export type ModalFieldType = "text" | "textarea" | "select" | "toggle";

export interface ModalField {
  name: string; // key in submitted data
  label: string;
  type: ModalFieldType;
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  options?: SelectOption[]; // for type: "select"
  minLength?: number;
  maxLength?: number;
}

// =============================================================================
// Interaction (B6)
// =============================================================================

export type ComponentInteractionKind = "button" | "select" | "modal-submit";

export interface ComponentInteraction {
  type: "component:interaction";
  messageId: string;
  channelId: string;
  action: string;
  kind: ComponentInteractionKind;
  values?: string[]; // for select
  fields?: Record<string, string>; // for modal-submit
}
