/// <reference types="bun-types" />
/// <reference lib="dom" />

import _React from "react";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, render, waitFor } from "@testing-library/react";
import { resolve } from "path";

mock.restore();

const hookModulePath = resolve(import.meta.dir, "./useAuthObjectUrl.ts");
const authFileModulePath = resolve(import.meta.dir, "../utils/authFile.ts");

const createAuthObjectUrlMock = mock<(filePath: string, signal?: AbortSignal) => Promise<string>>();

let importVersion = 0;
const originalConsoleError = console.error;
const originalRevokeObjectUrl = URL.revokeObjectURL;

mock.module(authFileModulePath, () => ({
  createAuthObjectUrl: createAuthObjectUrlMock,
}));

const loadHookModule = async () => {
  importVersion += 1;
  return import(`${hookModulePath}?use-auth-object-url-test=${importVersion}`);
};

describe("useAuthObjectUrl", () => {
  beforeEach(() => {
    createAuthObjectUrlMock.mockReset();
  });

  afterEach(() => {
    console.error = originalConsoleError;
    URL.revokeObjectURL = originalRevokeObjectUrl;
    mock.clearAllMocks();
  });

  it("can report load failures without writing to console.error", async () => {
    const expectedError = new Error("文件不存在");
    createAuthObjectUrlMock.mockRejectedValueOnce(expectedError);
    const consoleErrorMock = mock(() => {});
    const onError = mock(() => {});
    console.error = consoleErrorMock as unknown as typeof console.error;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = () => {
      const url = useAuthObjectUrl("reports/missing.pdf", {
        onError,
        logErrors: false,
      });
      return <span>{url ?? "empty"}</span>;
    };

    render(<Probe />);

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith(expectedError);
    expect(consoleErrorMock).not.toHaveBeenCalled();
  });

  it("reloads the same file when retryKey changes and revokes the superseded URL", async () => {
    createAuthObjectUrlMock
      .mockResolvedValueOnce("blob:first")
      .mockResolvedValueOnce("blob:second");
    const revokeObjectUrl = mock<(url: string) => void>(() => {});
    URL.revokeObjectURL = revokeObjectUrl;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ retryKey }: { retryKey: number }) => {
      const url = useAuthObjectUrl("reports/result.pdf", { retryKey });
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(<Probe retryKey={0} />);

    await view.findByText("blob:first");
    view.rerender(<Probe retryKey={1} />);

    await view.findByText("blob:second");
    expect(createAuthObjectUrlMock).toHaveBeenCalledTimes(2);
    expect(createAuthObjectUrlMock).toHaveBeenNthCalledWith(
      2,
      "reports/result.pdf",
      expect.anything(),
    );
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:first");
  });

  it("clears an already-published URL while the replacement request is pending", async () => {
    let resolveReplacement!: (value: string) => void;
    const replacementRequest = new Promise<string>((resolve) => {
      resolveReplacement = resolve;
    });
    createAuthObjectUrlMock
      .mockResolvedValueOnce("blob:published-old")
      .mockReturnValueOnce(replacementRequest);
    const revokeObjectUrl = mock<(url: string) => void>(() => {});
    URL.revokeObjectURL = revokeObjectUrl;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ filePath }: { filePath: string }) => {
      const url = useAuthObjectUrl(filePath);
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(<Probe filePath="reports/old.pdf" />);

    await view.findByText("blob:published-old");
    const oldSignal = createAuthObjectUrlMock.mock.calls[0]?.[1];
    view.rerender(<Probe filePath="reports/replacement.pdf" />);

    expect(view.getByText("empty")).not.toBeNull();
    expect(view.queryByText("blob:published-old")).toBeNull();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:published-old");
    expect(
      revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:published-old"),
    ).toHaveLength(1);
    expect(oldSignal?.aborted).toBeTrue();
    expect(createAuthObjectUrlMock.mock.calls[1]?.[1]?.aborted).toBeFalse();

    await act(async () => resolveReplacement("blob:replacement"));
    await view.findByText("blob:replacement");
  });

  it("ignores AbortError from an obsolete request without logging or notifying", async () => {
    const abortError = Object.assign(new Error("request aborted"), { name: "AbortError" });
    createAuthObjectUrlMock
      .mockImplementationOnce((_filePath, signal) => new Promise<string>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(abortError), { once: true });
      }))
      .mockResolvedValueOnce("blob:current-after-abort");
    const consoleErrorMock = mock(() => {});
    const onError = mock(() => {});
    console.error = consoleErrorMock as unknown as typeof console.error;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ filePath }: { filePath: string }) => {
      const url = useAuthObjectUrl(filePath, { onError });
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(<Probe filePath="reports/obsolete.pdf" />);
    view.rerender(<Probe filePath="reports/current.pdf" />);

    await view.findByText("blob:current-after-abort");
    await act(async () => Promise.resolve());
    expect(onError).not.toHaveBeenCalled();
    expect(consoleErrorMock).not.toHaveBeenCalled();
  });

  it("revokes each created URL exactly once during StrictMode replay and cleanup", async () => {
    createAuthObjectUrlMock
      .mockResolvedValueOnce("blob:strict-obsolete")
      .mockResolvedValueOnce("blob:strict-current");
    const revokeObjectUrl = mock<(url: string) => void>(() => {});
    URL.revokeObjectURL = revokeObjectUrl;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ filePath }: { filePath: string | null }) => {
      const url = useAuthObjectUrl(filePath);
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(
      <_React.StrictMode>
        <Probe filePath="reports/strict.pdf" />
      </_React.StrictMode>,
    );

    await view.findByText("blob:strict-current");
    await waitFor(() => {
      expect(
        revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:strict-obsolete"),
      ).toHaveLength(1);
    });

    view.rerender(
      <_React.StrictMode>
        <Probe filePath={null} />
      </_React.StrictMode>,
    );
    await view.findByText("empty");
    expect(
      revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:strict-current"),
    ).toHaveLength(1);

    view.unmount();
    expect(
      revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:strict-current"),
    ).toHaveLength(1);
  });

  it("never publishes a late result from an obsolete request", async () => {
    let resolveFirst!: (value: string) => void;
    const firstRequest = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    createAuthObjectUrlMock
      .mockReturnValueOnce(firstRequest)
      .mockResolvedValueOnce("blob:current");
    const revokeObjectUrl = mock<(url: string) => void>(() => {});
    URL.revokeObjectURL = revokeObjectUrl;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ filePath }: { filePath: string }) => {
      const url = useAuthObjectUrl(filePath);
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(<Probe filePath="reports/old.pdf" />);
    view.rerender(<Probe filePath="reports/current.pdf" />);

    await view.findByText("blob:current");
    await act(async () => resolveFirst("blob:late"));

    await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledWith("blob:late"));
    expect(view.queryByText("blob:late")).toBeNull();
    expect(view.getByText("blob:current")).not.toBeNull();
  });

  it("revokes the active URL when the file is cleared or the consumer unmounts", async () => {
    createAuthObjectUrlMock
      .mockResolvedValueOnce("blob:clear-me")
      .mockResolvedValueOnce("blob:unmount-me");
    const revokeObjectUrl = mock<(url: string) => void>(() => {});
    URL.revokeObjectURL = revokeObjectUrl;

    const { useAuthObjectUrl } = await loadHookModule();
    const Probe = ({ filePath }: { filePath: string | null }) => {
      const url = useAuthObjectUrl(filePath);
      return <span>{url ?? "empty"}</span>;
    };
    const view = render(<Probe filePath="reports/clear.pdf" />);

    await view.findByText("blob:clear-me");
    view.rerender(<Probe filePath={null} />);
    await view.findByText("empty");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:clear-me");
    expect(
      revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:clear-me"),
    ).toHaveLength(1);

    view.rerender(<Probe filePath="reports/unmount.pdf" />);
    await view.findByText("blob:unmount-me");
    view.unmount();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:unmount-me");
    expect(
      revokeObjectUrl.mock.calls.filter(([url]) => url === "blob:unmount-me"),
    ).toHaveLength(1);
  });
});
