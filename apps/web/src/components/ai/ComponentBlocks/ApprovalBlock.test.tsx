import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import ReactDOM from "react-dom/client";

// Tell React 19 this is a test environment so act() works without warnings.
// @ts-expect-error — global set for React act() environment detection
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Mock the messages store before importing the component
const mockSendComponentInteraction = vi.fn();

vi.mock("../../../stores/messages", () => ({
  useMessagesStore: vi.fn((selector: (s: unknown) => unknown) =>
    selector({ sendComponentInteraction: mockSendComponentInteraction }),
  ),
}));

// Must import after mock setup
import { ApprovalBlock } from "./ApprovalBlock";
import type { ApprovalBlock as ApprovalBlockType } from "@commune/types";

// CSS modules return empty objects in the test environment — class assertions
// are not meaningful, but behaviour (DOM structure, click handlers) are.

function makeBlock(
  overrides: Partial<ApprovalBlockType> = {},
): ApprovalBlockType {
  return {
    type: "approval",
    id: "block-1",
    title: "Deploy to production",
    approveAction: "action-approve",
    rejectAction: "action-reject",
    status: "pending",
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: ReactDOM.Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = ReactDOM.createRoot(container);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function renderBlock(
  block: ApprovalBlockType,
  messageId = "msg-1",
  channelId = "ch-1",
) {
  act(() => {
    root.render(
      <ApprovalBlock
        block={block}
        messageId={messageId}
        channelId={channelId}
      />,
    );
  });
}

describe("ApprovalBlock", () => {
  it("renders title and status badge", () => {
    renderBlock(makeBlock({ status: "pending" }));
    expect(container.textContent).toContain("Deploy to production");
    expect(container.textContent).toContain("pending");
  });

  it("shows Approve and Reject buttons when status is pending", () => {
    renderBlock(makeBlock({ status: "pending" }));
    const buttons = container.querySelectorAll("button");
    const labels = Array.from(buttons).map((b) => b.textContent?.trim());
    expect(labels).toContain("Approve");
    expect(labels).toContain("Reject");
  });

  it("hides action buttons when status is approved", () => {
    renderBlock(makeBlock({ status: "approved" }));
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBe(0);
  });

  it("hides action buttons when status is rejected", () => {
    renderBlock(makeBlock({ status: "rejected" }));
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBe(0);
  });

  it("hides action buttons when status is expired", () => {
    renderBlock(makeBlock({ status: "expired" }));
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBe(0);
  });

  it("calls sendComponentInteraction with correct args on Approve click", () => {
    renderBlock(makeBlock({ status: "pending" }), "msg-42", "ch-99");
    const buttons = Array.from(container.querySelectorAll("button"));
    const approveBtn = buttons.find((b) => b.textContent?.trim() === "Approve");
    expect(approveBtn).toBeTruthy();
    act(() => {
      approveBtn!.click();
    });
    expect(mockSendComponentInteraction).toHaveBeenCalledTimes(1);
    expect(mockSendComponentInteraction).toHaveBeenCalledWith(
      "msg-42",
      "ch-99",
      "action-approve",
      "button",
    );
  });

  it("calls sendComponentInteraction with correct args on Reject click", () => {
    renderBlock(makeBlock({ status: "pending" }), "msg-42", "ch-99");
    const buttons = Array.from(container.querySelectorAll("button"));
    const rejectBtn = buttons.find((b) => b.textContent?.trim() === "Reject");
    expect(rejectBtn).toBeTruthy();
    act(() => {
      rejectBtn!.click();
    });
    expect(mockSendComponentInteraction).toHaveBeenCalledTimes(1);
    expect(mockSendComponentInteraction).toHaveBeenCalledWith(
      "msg-42",
      "ch-99",
      "action-reject",
      "button",
    );
  });

  it("renders code preview diff lines", () => {
    renderBlock(
      makeBlock({ codePreview: "+ added line\n- removed line\n  context" }),
    );
    expect(container.textContent).toContain("+ added line");
    expect(container.textContent).toContain("- removed line");
    expect(container.textContent).toContain("  context");
  });

  it("renders signer avatar pips for approvedBy list", () => {
    renderBlock(
      makeBlock({ status: "approved", approvedBy: ["alice", "bob"] }),
    );
    // Pips show first 2 chars uppercased
    expect(container.textContent).toContain("AL");
    expect(container.textContent).toContain("BO");
  });

  it("shows combined approvedBy and rejectedBy signers", () => {
    renderBlock(
      makeBlock({
        status: "rejected",
        approvedBy: ["charlie"],
        rejectedBy: ["dave"],
      }),
    );
    expect(container.textContent).toContain("CH");
    expect(container.textContent).toContain("DA");
  });

  it("shows approval count when signers are present", () => {
    renderBlock(
      makeBlock({
        status: "approved",
        approvedBy: ["alice", "bob"],
        requiredApprovals: 3,
      }),
    );
    expect(container.textContent).toContain("2/3");
  });
});
