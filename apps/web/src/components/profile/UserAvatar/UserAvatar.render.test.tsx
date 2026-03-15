/**
 * UserAvatar Render Tests
 * Verifies ref forwarding and rendering after React 19 migration
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { UserAvatar, UserAvatarGroup } from "./UserAvatar";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("UserAvatar render", () => {
  it("renders with required props", () => {
    act(() => {
      root.render(<UserAvatar name="John Doe" userId="user-123" />);
    });
    const el = container.querySelector("[role='img']");
    expect(el).not.toBeNull();
    expect(el?.getAttribute("aria-label")).toBe("John Doe");
  });

  it("forwards ref to wrapper div", () => {
    const ref = createRef<HTMLDivElement>();
    act(() => {
      root.render(<UserAvatar ref={ref} name="Jane" userId="user-456" />);
    });
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });

  it("renders initials when no src provided", () => {
    act(() => {
      root.render(<UserAvatar name="John Doe" userId="user-123" />);
    });
    expect(container.textContent).toContain("JD");
  });

  it("renders presence indicator when status is set", () => {
    act(() => {
      root.render(
        <UserAvatar name="John" userId="user-1" status="online" showPresence />,
      );
    });
    const presence = container.querySelector("[role='status']");
    expect(presence).not.toBeNull();
    expect(presence?.getAttribute("aria-label")).toBe("Status: online");
  });
});

describe("UserAvatarGroup", () => {
  it("renders multiple avatars", () => {
    const users = [
      { id: "u1", name: "Alice" },
      { id: "u2", name: "Bob" },
      { id: "u3", name: "Charlie" },
    ];
    act(() => {
      root.render(<UserAvatarGroup users={users} />);
    });
    const group = container.querySelector("[role='group']");
    expect(group).not.toBeNull();
    expect(group?.getAttribute("aria-label")).toBe("3 users");
  });

  it("shows overflow count when exceeding max", () => {
    const users = Array.from({ length: 6 }, (_, i) => ({
      id: `u${i}`,
      name: `User ${i}`,
    }));
    act(() => {
      root.render(<UserAvatarGroup users={users} max={4} />);
    });
    expect(container.textContent).toContain("+2");
  });
});
