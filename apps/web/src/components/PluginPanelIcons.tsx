// Shared icon utilities for plugin panels (F021f)
// Used by PluginSidebarPanel and PluginModalPanel

export function getIcon(iconName?: string): string {
  const icons: Record<string, string> = {
    "puzzle-piece": "🧩",
    "check-square": "☑️",
    list: "📋",
    settings: "⚙️",
    info: "ℹ️",
    chart: "📊",
    calendar: "📅",
    clock: "🕐",
    star: "⭐",
    heart: "❤️",
    bell: "🔔",
    search: "🔍",
    user: "👤",
    folder: "📁",
    file: "📄",
    message: "💬",
    link: "🔗",
    code: "💻",
  };
  return icons[iconName || "puzzle-piece"] || "🧩";
}

export function RefreshIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

interface LoadingSpinnerProps {
  size?: number;
  className?: string;
}

export function LoadingSpinner({ size = 20, className }: LoadingSpinnerProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={className}
    >
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  );
}
