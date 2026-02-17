# Concept: Zustand Stores with Side Effects

## Overview

State management pattern using Zustand stores combined with async API calls, localStorage persistence, proactive token refresh via intervals, and multi-tab synchronization via storage events.

## When to Use

- Global state that needs to persist across page refreshes
- State that triggers side effects (API calls, timers, event listeners)
- State that needs to synchronize across browser tabs

## How It Works

### Store Structure

```typescript
// apps/web/src/stores/auth.ts
interface AuthState {
  // Data state
  user: User | null;
  isAuthenticated: boolean;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: number | null;

  // UI state
  loading: boolean;
  error: string | null;

  // Navigation state
  intendedRoute: string | null;

  // Actions
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: (retryCount?: number) => Promise<void>;
  init: () => Promise<void>;
}
```

### Proactive Token Refresh

Tokens are refreshed before expiry using `setInterval`:

```typescript
let refreshIntervalId: NodeJS.Timeout | null = null;

function startTokenRefresh(refresh: () => Promise<void>) {
  if (refreshIntervalId) {
    clearInterval(refreshIntervalId);
  }

  // Refresh every 12 minutes (before 15-minute access token expiry)
  refreshIntervalId = setInterval(
    () => {
      refresh().catch((err) => {
        console.error("Proactive token refresh failed:", err);
      });
    },
    12 * 60 * 1000, // 12 minutes
  );
}

function stopTokenRefresh() {
  if (refreshIntervalId) {
    clearInterval(refreshIntervalId);
    refreshIntervalId = null;
  }
}
```

**Key timing:**

- Access token expires: 15 minutes
- Refresh interval: 12 minutes (3-minute buffer)
- Refresh token expires: 7 days

### localStorage Persistence

Tokens are stored in localStorage for persistence across page refreshes:

```typescript
// Save tokens after login/register
localStorage.setItem("accessToken", accessToken);
localStorage.setItem("refreshToken", refreshToken);
localStorage.setItem("tokenExpiresAt", String(tokenExpiresAt));

// Restore on init
init: async () => {
  const accessToken = localStorage.getItem("accessToken");
  const refreshToken = localStorage.getItem("refreshToken");
  const tokenExpiresAtStr = localStorage.getItem("tokenExpiresAt");

  if (accessToken && refreshToken && tokenExpiresAtStr) {
    const tokenExpiresAt = parseInt(tokenExpiresAtStr, 10);

    // Check if token is still valid
    if (Date.now() < tokenExpiresAt) {
      set({ accessToken, refreshToken, tokenExpiresAt, isAuthenticated: true });
      startTokenRefresh(get().refresh);
    } else {
      // Token expired, try to refresh
      await get().refresh();
    }
  }
};
```

### Multi-Tab Synchronization

The auth store uses `BroadcastChannel` API for inter-tab communication, providing reliable logout synchronization:

```typescript
// apps/web/src/stores/auth.ts:70-71, 586-595

// Channel setup (outside store, at module level)
let logoutChannel: BroadcastChannel | null = null;

if (typeof window !== "undefined" && "BroadcastChannel" in window) {
  logoutChannel = new BroadcastChannel("auth_logout");
  logoutChannel.onmessage = (event) => {
    if (event.data?.type === "logout") {
      // Another tab logged out, reset our state
      useAuthStore.getState().reset();
    }
  };
}
```

**Broadcasting logout:**

```typescript
// apps/web/src/stores/auth.ts:228-230 (inside logout action)
logout: async () => {
  stopTokenRefresh();

  // Call backend logout (clears httpOnly cookies)
  await fetch(`${API_BASE}/auth/logout`, {
    method: "POST",
    credentials: "include",
  });

  // Broadcast to other tabs
  if (logoutChannel) {
    logoutChannel.postMessage({ type: "logout" });
  }

  // Reset state
  set({ user: null, isAuthenticated: false /* ... */ });
};
```

**Why BroadcastChannel over storage events?**

- More explicit API designed for cross-tab messaging
- Works even when localStorage isn't modified (httpOnly cookies)
- Can send structured data, not just string key changes
- Better browser support for modern apps

**Security benefit:** When one tab logs out, all tabs are immediately synchronized, preventing stale authenticated sessions from persisting

### Exponential Backoff for Refresh

Handle transient failures with retry logic:

```typescript
refresh: async (retryCount = 0) => {
  const MAX_RETRIES = 3;
  const refreshToken = get().refreshToken;

  if (!refreshToken) return;

  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });

    if (!response.ok) {
      throw new Error("Refresh failed");
    }

    const data = await response.json();
    // Update tokens...
  } catch (error) {
    if (retryCount < MAX_RETRIES) {
      // Exponential backoff: 1s, 2s, 4s
      const delay = Math.pow(2, retryCount) * 1000;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return get().refresh(retryCount + 1);
    }

    // Max retries exceeded, logout
    await get().logout();
  }
};
```

### Intended Route Pattern

Remember where user was trying to go before login redirect:

```typescript
// In ProtectedRoute component
if (!isAuthenticated) {
  saveIntendedRoute(location.pathname);
  return <Navigate to="/login" />;
}

// After successful login
if (intendedRoute) {
  const route = intendedRoute;
  clearIntendedRoute();
  navigate(route);
} else {
  navigate('/');
}
```

## Example Usage

See these files:

- `apps/web/src/stores/auth.ts` - Full auth store implementation
- `apps/web/src/stores/servers.ts` - Server state with optimistic updates
- `apps/web/src/hooks/useAuth.ts` - Selector hook wrapping store

## Related

- [Web App Components](../architecture/components/web.md) - Store interface contracts
- [Result Types](result-types.md) - Error handling in async actions
