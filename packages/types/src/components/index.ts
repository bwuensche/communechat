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

// =============================================================================
// New Block Types (F052 — GenUI v3)
// =============================================================================

export interface StatDeltaBlock {
  type: "stat-delta";
  id?: string;
  title?: string;
  period?: string; // e.g. "vs. last week"
  columns?: 2 | 3 | 4;
  stats: StatDeltaItem[]; // max 12
}

export interface StatDeltaItem {
  label: string;
  value: string | number;
  unit?: string;
  delta: number; // signed: +14.2, -3.4
  deltaUnit?: string; // defaults to "%"
  deltaIsGood?: boolean; // false inverts color semantics
  subtext?: string;
  icon?: string;
}

export interface ComparisonBlock {
  type: "comparison";
  id?: string;
  subjectA: { label: string; avatar?: string };
  subjectB: { label: string; avatar?: string };
  attributes: ComparisonAttribute[]; // max 10
  verdict?: string;
}

export interface ComparisonAttribute {
  label: string;
  valueA: string | number;
  valueB: string | number;
  winner?: "a" | "b" | "tie";
  type?: "text" | "score" | "bar";
}

export interface TimelineBlock {
  type: "timeline";
  id?: string;
  title?: string;
  events: TimelineEvent[]; // max 20
  direction?: "asc" | "desc";
  compact?: boolean;
  showLiveCursor?: boolean;
  liveCursorLabel?: string;
}

export interface TimelineEvent {
  timestamp?: string;
  label: string;
  description?: string;
  status?: "success" | "warning" | "error" | "info" | "pending" | "active";
  actor?: string;
  tags?: string[];
}

export interface StepperBlock {
  type: "stepper";
  id?: string;
  steps: StepperStep[]; // max 8
  currentStep?: number; // 0-based index
}

export interface StepperStep {
  label: string;
  description?: string;
  status: "pending" | "active" | "completed" | "error";
}

export interface ApprovalBlock {
  type: "approval";
  id?: string;
  title: string;
  summary?: string;
  codePreview?: string; // optional diff/code snippet
  codeLanguage?: string;
  requiredApprovals?: number; // default 1
  approvedBy?: string[];
  rejectedBy?: string[];
  status: "pending" | "approved" | "rejected" | "expired";
  approveAction: string; // action ID for approve button
  rejectAction: string; // action ID for reject button
}

export interface DiffViewerBlock {
  type: "diff-viewer";
  id?: string;
  filename?: string;
  language?: string;
  lines: DiffLine[]; // max 100
  additions?: number;
  deletions?: number;
}

export interface DiffLine {
  type: "context" | "added" | "removed" | "hunk";
  content: string;
  oldLineNo?: number;
  newLineNo?: number;
}

export interface SparklineRowBlock {
  type: "sparkline-row";
  id?: string;
  title?: string;
  timeLabel?: string;
  metrics: SparklineMetric[]; // max 6
}

export interface SparklineMetric {
  label: string;
  value: string | number;
  unit?: string;
  values?: number[]; // data points for sparkline
  trend?: "up" | "down" | "flat";
  trendValue?: string; // e.g. "+12%"
  trendIsGood?: boolean;
  color?: "primary" | "success" | "warning" | "error";
}

export interface PollBlock {
  type: "poll";
  id?: string;
  question: string;
  options: PollOption[]; // max 10
  multiSelect?: boolean;
  totalVotes?: number;
  status?: "open" | "closed";
  expiresLabel?: string;
  voteAction: string; // action ID for voting
}

export interface PollOption {
  id: string;
  label: string;
  emoji?: string;
  votes?: number;
  percentage?: number;
  selected?: boolean; // whether current user voted for this
}

export interface ChecklistBlock {
  type: "checklist";
  id?: string;
  title?: string;
  items: ChecklistItem[]; // max 20
  progress?: { completed: number; total: number };
  submitLabel?: string;
  submitAction?: string; // action ID for submit button
  checkAction: string; // action ID for toggle
}

export interface ChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  required?: boolean;
  assignee?: string;
}

export interface HeatmapCalendarBlock {
  type: "heatmap-calendar";
  id?: string;
  title?: string;
  unit?: string; // "messages", "commits"
  data: HeatmapDataPoint[]; // max 366
  colorScheme?: "primary" | "success" | "warning" | "error";
  summary?: string;
}

export interface HeatmapDataPoint {
  date: string; // ISO date YYYY-MM-DD
  value: number;
  label?: string; // tooltip text
}

// =============================================================================
// Map Block (F053 — Interactive Maps)
// =============================================================================

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label?: string; // popup title, max 200 chars
  description?: string; // popup body, max 500 chars
  color?: string; // hex color for marker
  icon?: string; // emoji or icon name
  clickAction?: string; // action ID for component:interaction
}

export interface MapRoute {
  id: string;
  points: [number, number][]; // [lat, lng] pairs, max 500
  color?: string; // hex, default primary
  weight?: number; // line width 1-10, default 3
  dashed?: boolean;
  label?: string; // route name shown in legend
}

export interface MapBlock {
  type: "map";
  id?: string;
  center: [number, number]; // [lat, lng]
  zoom?: number; // 1-20, default 13
  markers?: MapMarker[]; // max 50
  routes?: MapRoute[]; // max 10
  maxHeight?: string; // CSS max-height, default "400px"
  interactive?: boolean; // pan/zoom enabled, default true
  tileLayer?: "osm" | "satellite"; // default "osm"
  fitBounds?: boolean; // auto-fit to show all markers/routes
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
  | SvgBlock
  | StatDeltaBlock
  | ComparisonBlock
  | TimelineBlock
  | StepperBlock
  | ApprovalBlock
  | DiffViewerBlock
  | SparklineRowBlock
  | PollBlock
  | ChecklistBlock
  | HeatmapCalendarBlock
  | MapBlock;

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
  url?: string; // opens URL in new tab instead of sending WS interaction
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
  | "button-group"
  | "map-click";

export interface ComponentInteraction {
  type: "component:interaction";
  messageId: string;
  channelId: string;
  action: string;
  kind: ComponentInteractionKind;
  values?: string[]; // for select
  fields?: Record<string, string>; // for modal-submit
}
