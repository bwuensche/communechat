# Admin App (apps/admin) {#admin}

Standalone React admin client for platform management. Deployed behind a VPN, separate from the main web app. Extracted from `apps/web` admin pages as part of F055.

## Overview

Dedicated admin interface with its own build, routing, and deployment. Communicates exclusively with the Admin Gateway (`apps/admin-gateway`).

## Routes

```
/                     → Dashboard (stats, health, activity)
/users                → User management (search, suspend, grant admin)
/servers              → Server management
/activity             → Activity logs and audit trail
/admins               → Admin user management
/reports              → Feedback reports (F031)
/settings             → Platform settings
```

## Key Components

| Component              | Purpose                           |
| ---------------------- | --------------------------------- |
| AdminLayout            | Sidebar navigation and page shell |
| PlatformSettingsPage   | Platform-wide configuration       |
| ReportDetailSlideOver  | Feedback report detail view       |
| ExportReportsModal     | Export reports to CSV/JSON        |
| ActivityTimeline       | Vertical event timeline           |
| KeyboardShortcutsModal | Admin keyboard shortcuts          |

## References

- [Admin Gateway Component](admin-gateway.md)
- [Web App Component](web.md) (public web client)
