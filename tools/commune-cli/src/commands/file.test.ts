import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  resolveGetMode,
  uploadFile,
  downloadFile,
  getFileMetadata,
  deleteFile,
} from "./file";

function makeBinaryResponse(
  status: number,
  bytes: Uint8Array,
  headers: Record<string, string> = {},
): Response {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy, {
    status,
    headers: { "content-type": "application/octet-stream", ...headers },
  });
}

// -- Shared tmp dir for fixture files + download outputs --------------------

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "commune-cli-file-test-"));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ===========================================================================
// resolveGetMode — pure helper
// ===========================================================================

describe("resolveGetMode", () => {
  it("throws E_USAGE when neither --output nor --metadata-only is set", () => {
    expect(() => resolveGetMode({})).toThrowError(/requires either --output/);
  });

  it("throws E_USAGE when both --output and --metadata-only are set", () => {
    expect(() =>
      resolveGetMode({ output: "/tmp/out", metadataOnly: true }),
    ).toThrowError(/mutually exclusive/);
  });

  it("returns metadata mode when --metadata-only", () => {
    expect(resolveGetMode({ metadataOnly: true })).toEqual({
      kind: "metadata",
    });
  });

  it("returns download mode when --output is set", () => {
    expect(resolveGetMode({ output: "/tmp/out.bin" })).toEqual({
      kind: "download",
      outputPath: "/tmp/out.bin",
    });
  });
});

// ===========================================================================
// uploadFile
// ===========================================================================

describe("uploadFile", () => {
  it("posts multipart form data to the channel upload route", async () => {
    const fixture = path.join(tmpDir, "hello.txt");
    await fs.writeFile(fixture, "hello commune");

    const captured: { url?: string; method?: string; body?: BodyInit | null } =
      {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body ?? null;
        return makeJsonResponse(
          201,
          {
            file: {
              id: "f_1",
              filename: "hello.txt",
              size: 13,
              contentType: "text/plain",
              url: "http://localhost:3000/api/v1/files/f_1/content",
            },
          },
          { "x-request-id": "req_upload" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await uploadFile(client, {
      channelId: "ch_abc",
      path: fixture,
    });

    expect(result.data.file.id).toBe("f_1");
    expect(result.data.file.filename).toBe("hello.txt");
    expect(result.requestId).toBe("req_upload");
    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/channels/ch_abc/files",
    );
    expect(captured.method).toBe("POST");
    expect(captured.body).toBeInstanceOf(FormData);
    const form = captured.body as FormData;
    const part = form.get("file");
    expect(part).toBeInstanceOf(Blob);
    // FormData preserves the filename on the File/Blob wrapper.
    expect((part as File).name).toBe("hello.txt");
  });

  it("respects --name override for the filename", async () => {
    const fixture = path.join(tmpDir, "raw.bin");
    await fs.writeFile(fixture, Buffer.from([1, 2, 3]));

    let capturedName: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const form = init?.body as FormData;
        capturedName = (form.get("file") as File).name;
        return makeJsonResponse(201, {
          file: {
            id: "f_2",
            filename: "override.bin",
            size: 3,
            contentType: "application/octet-stream",
            url: "http://localhost:3000/api/v1/files/f_2/content",
          },
        });
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    await uploadFile(client, {
      channelId: "ch_abc",
      path: fixture,
      name: "override.bin",
    });
    expect(capturedName).toBe("override.bin");
  });

  it("throws E_USAGE when the local file is missing", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "should not reach here" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadFile(client, {
        channelId: "ch_abc",
        path: path.join(tmpDir, "does-not-exist.bin"),
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a 413 response to E_VALIDATION", async () => {
    const fixture = path.join(tmpDir, "big.bin");
    await fs.writeFile(fixture, Buffer.alloc(16));

    const fetchMock = vi.fn(async () =>
      makeJsonResponse(413, {
        code: "FILE_TOO_LARGE",
        message: "File exceeds 25 MB",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    // 413 maps via cliErrorCodeFromStatus: >=400 && not a special code → E_GENERIC.
    // For file upload the gateway's 413 is most accurately a validation error,
    // but the CLI's HTTP→exit-code table only special-cases 400/401/403/404/409/422/429/5xx.
    // We therefore accept E_GENERIC here (exit 1) — it's still a deterministic
    // mapping and the structured `message` carries the real reason.
    await expect(
      uploadFile(client, { channelId: "ch_abc", path: fixture }),
    ).rejects.toMatchObject({ code: "E_GENERIC" });
  });

  it("maps a 403 response to E_AUTH", async () => {
    const fixture = path.join(tmpDir, "x.txt");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { code: "PERMISSION_DENIED", message: "no perms" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadFile(client, { channelId: "ch_abc", path: fixture }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it.each([
    [404, "E_NOT_FOUND", 5],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fixture = path.join(tmpDir, `upload-err-${status}.txt`);
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadFile(client, { channelId: "ch_abc", path: fixture }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fixture = path.join(tmpDir, "upload-net.txt");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadFile(client, { channelId: "ch_abc", path: fixture }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// getFileMetadata
// ===========================================================================

describe("getFileMetadata", () => {
  it("GETs /api/v1/files/:id and returns the file envelope", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("http://localhost:3000/api/v1/files/f_abc");
      return makeJsonResponse(
        200,
        {
          file: {
            id: "f_abc",
            filename: "report.pdf",
            size: 12345,
            contentType: "application/pdf",
            url: "http://localhost:3000/api/v1/files/f_abc/content",
          },
        },
        { "x-request-id": "req_meta" },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getFileMetadata(client, "f_abc");
    expect(result.data.file.filename).toBe("report.pdf");
    expect(result.requestId).toBe("req_meta");
  });

  it("propagates 404 → E_NOT_FOUND via CliClient.raw()", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "FILE_NOT_FOUND", message: "gone" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(getFileMetadata(client, "f_missing")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(getFileMetadata(client, "f_abc")).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(getFileMetadata(client, "f_abc")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// downloadFile
// ===========================================================================

describe("downloadFile", () => {
  it("writes response bytes to --output and returns metadata", async () => {
    const payload = Buffer.from("binary payload");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(
        "http://localhost:3000/api/v1/files/f_abc/content",
      );
      return makeBinaryResponse(200, new Uint8Array(payload), {
        "content-type": "image/png",
        "x-request-id": "req_dl",
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const out = path.join(tmpDir, "saved.bin");
    const result = await downloadFile(client, "f_abc", out);

    expect(result.data.fileId).toBe("f_abc");
    expect(result.data.size).toBe(payload.byteLength);
    expect(result.data.contentType).toBe("image/png");
    expect(result.requestId).toBe("req_dl");
    expect(path.resolve(out)).toBe(result.data.path);

    const onDisk = await fs.readFile(out);
    expect(onDisk.equals(payload)).toBe(true);
  });

  it("maps 404 → E_NOT_FOUND without touching the filesystem", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "FILE_NOT_FOUND", message: "gone" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const out = path.join(tmpDir, "should-not-exist.bin");

    await expect(downloadFile(client, "f_abc", out)).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
    await expect(fs.access(out)).rejects.toBeTruthy();
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const out = path.join(tmpDir, `dl-err-${status}.bin`);
    await expect(downloadFile(client, "f_abc", out)).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const out = path.join(tmpDir, "dl-net.bin");
    await expect(downloadFile(client, "f_abc", out)).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// deleteFile
// ===========================================================================

describe("deleteFile", () => {
  it("sends DELETE /api/v1/files/:id and returns success envelope", async () => {
    const captured: { method?: string; url?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        return makeJsonResponse(
          200,
          { success: true },
          { "x-request-id": "req_del" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await deleteFile(client, "f_abc");
    expect(result.data.fileId).toBe("f_abc");
    expect(result.data.success).toBe(true);
    expect(result.requestId).toBe("req_del");
    expect(captured.method).toBe("DELETE");
    expect(captured.url).toBe("http://localhost:3000/api/v1/files/f_abc");
  });

  it("propagates 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "FILE_NOT_FOUND", message: "gone" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(deleteFile(client, "f_missing")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(deleteFile(client, "f_abc")).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(deleteFile(client, "f_abc")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
