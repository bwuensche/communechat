/**
 * FileUploader Component Tests
 * Verifies rendering, ref imperative handle, file validation
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FileUploader, type FileUploaderHandle } from "./FileUploader";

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

function makeProps(
  overrides: Partial<Parameters<typeof FileUploader>[0]> = {},
) {
  return {
    onFilesSelected: vi.fn(),
    stagedFiles: [] as File[],
    onRemoveFile: vi.fn(),
    ...overrides,
  };
}

describe("FileUploader", () => {
  it("renders without errors", () => {
    act(() => {
      root.render(<FileUploader {...makeProps()} />);
    });
    // Should render the attach button by default
    const button = container.querySelector("button[title='Attach files']");
    expect(button).not.toBeNull();
  });

  it("hides button when hideButton is true", () => {
    act(() => {
      root.render(<FileUploader {...makeProps({ hideButton: true })} />);
    });
    const button = container.querySelector("button[title='Attach files']");
    expect(button).toBeNull();
  });

  it("ref.openFilePicker triggers file input click", () => {
    const ref = createRef<FileUploaderHandle>();
    act(() => {
      root.render(<FileUploader ref={ref} {...makeProps()} />);
    });

    expect(ref.current).not.toBeNull();
    expect(typeof ref.current?.openFilePicker).toBe("function");

    // Mock click on the hidden input
    const input = container.querySelector(
      "input[type='file']",
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(input, "click");

    act(() => {
      ref.current!.openFilePicker();
    });

    expect(clickSpy).toHaveBeenCalled();
  });

  it("displays staged files", () => {
    const file = new File(["hello"], "test.txt", { type: "text/plain" });
    act(() => {
      root.render(<FileUploader {...makeProps({ stagedFiles: [file] })} />);
    });
    expect(container.textContent).toContain("test.txt");
  });

  it("calls onRemoveFile when remove button is clicked", () => {
    const onRemoveFile = vi.fn();
    const file = new File(["hello"], "test.txt", { type: "text/plain" });
    act(() => {
      root.render(
        <FileUploader {...makeProps({ stagedFiles: [file], onRemoveFile })} />,
      );
    });

    const removeButton = container.querySelector("button[title='Remove file']");
    expect(removeButton).not.toBeNull();
    act(() => {
      removeButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onRemoveFile).toHaveBeenCalledWith(0);
  });

  it("disables attach button when max files reached", () => {
    const files = Array.from(
      { length: 10 },
      (_, i) => new File(["x"], `file${i}.txt`, { type: "text/plain" }),
    );
    act(() => {
      root.render(<FileUploader {...makeProps({ stagedFiles: files })} />);
    });
    const button = container.querySelector(
      "button[title='Attach files']",
    ) as HTMLButtonElement;
    expect(button?.disabled).toBe(true);
  });
});
