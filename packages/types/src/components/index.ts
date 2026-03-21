// GenUI Component Message Types
// Structured interactive UI blocks for agent messages

// =============================================================================
// Block Types (B3)
// =============================================================================

export interface TextBlock {
  type: "text";
  id?: string;
  text: string; // max 4000 chars, supports markdown
}

export interface SectionBlock {
  type: "section";
  id?: string;
  text?: string;
  fields?: string[]; // max 10
  accessory?: SectionAccessory;
}

export interface ActionsBlock {
  type: "actions";
  id?: string;
  elements: ActionElement[]; // max 10
}

export interface MediaGalleryBlock {
  type: "media-gallery";
  id?: string;
  items: MediaItem[];
}

export interface SeparatorBlock {
  type: "separator";
  id?: string;
  spacing?: "small" | "large";
  divider?: boolean;
}

export interface CodeComponentBlock {
  type: "code";
  id?: string;
  language?: string;
  code: string; // max 8000 chars
}

export interface TableBlock {
  type: "table";
  id?: string;
  headers: string[];
  rows: string[][];
  striped?: boolean;
}

// =============================================================================
// New Block Types (F050)
// =============================================================================

export interface CardBlock {
  type: "card";
  id?: string;
  title: string;
  subtitle?: string;
  thumbnail?: { url: string; alt?: string };
  body?: string; // markdown, max 2000 chars
  footerActions?: ActionElement[]; // max 5
}

export interface ListBlock {
  type: "list";
  id?: string;
  style?: "ordered" | "unordered";
  items: ListItem[]; // max 20
}

export interface ListItem {
  text: string;
  description?: string;
  icon?: string; // emoji or icon name
  accessory?: ButtonElement;
}

export interface ProgressBlock {
  type: "progress";
  id?: string;
  label?: string;
  value: number; // 0-100
  status?: string; // status text
  variant?: "default" | "success" | "warning" | "error";
}

export interface AlertBlock {
  type: "alert";
  id?: string;
  severity: "info" | "warning" | "success" | "error";
  title?: string;
  text: string; // max 2000 chars
}

export interface BadgeGroupBlock {
  type: "badge-group";
  id?: string;
  badges: Badge[]; // max 20
}

export interface Badge {
  label: string;
  color?: string; // hex color
}

export interface AccordionBlock {
  type: "accordion";
  id?: string;
  sections: AccordionSection[]; // max 10
}

export interface AccordionSection {
  title: string;
  content: string; // markdown, max 4000 chars
  defaultOpen?: boolean;
}

export interface SvgBlock {
  type: "svg";
  id?: string;
  content: string; // SVG markup, max 50000 chars
  viewBox?: string; // e.g. "0 0 400 300"
  width?: string; // CSS width, default "100%"
  maxHeight?: string; // CSS max-height, default "500px"
  animationBehavior?: "autoplay" | "reduced-motion" | "paused";
  alt?: string; // Accessibility description
}

export type ComponentBlock =
  | TextBlock
  | SectionBlock
  | ActionsBlock
  | MediaGalleryBlock
  | SeparatorBlock
  | CodeComponentBlock
  | TableBlock
  | CardBlock
  | ListBlock
  | ProgressBlock
  | AlertBlock
  | BadgeGroupBlock
  | AccordionBlock
  | SvgBlock;

// =============================================================================
// Elements
// =============================================================================

export interface ButtonElement {
  type: "button";
  label: string;
  action: string; // alphanumeric + hyphens, max 100 chars
  style?: ButtonStyle;
  disabled?: boolean;
  trustCue?: string; // max 200 chars, renders as hint text below button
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

// =============================================================================
// New Action Elements (F050)
// =============================================================================

export interface TextInputElement {
  type: "text-input";
  action: string;
  placeholder?: string;
  maxLength?: number;
}

export interface CheckboxElement {
  type: "checkbox";
  action: string;
  label: string;
  checked?: boolean;
}

export interface ButtonGroupElement {
  type: "button-group";
  action: string;
  options: Array<{ label: string; value: string }>;
  selected?: string;
}

export type ActionElement =
  | ButtonElement
  | SelectElement
  | TextInputElement
  | CheckboxElement
  | ButtonGroupElement;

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

export interface AgentIdentity {
  agentId: string;
  displayName: string;
  colorIndex?: number; // 0-7, maps to Safe 8 OKLCH palette
}

export interface ContainerStyle {
  accentColor?: string; // hex color
  variant?: ContainerVariant;
  agentIdentity?: AgentIdentity;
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

export type ComponentInteractionKind =
  | "button"
  | "select"
  | "modal-submit"
  | "text-input"
  | "checkbox"
  | "button-group";

export interface ComponentInteraction {
  type: "component:interaction";
  messageId: string;
  channelId: string;
  action: string;
  kind: ComponentInteractionKind;
  values?: string[]; // for select
  fields?: Record<string, string>; // for modal-submit
}
