import { beforeEach, describe, expect, test, vi } from "vitest";

const capacitorMocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  appAddListener: vi.fn(),
  appExitApp: vi.fn(),
  backButtonListener: undefined as ((event: { canGoBack: boolean }) => void) | undefined,
}));

vi.mock("@capacitor/filesystem", () => ({
  Directory: {
    Data: "DATA",
    Documents: "DOCUMENTS",
  },
  Encoding: {
    UTF8: "utf8",
  },
  Filesystem: capacitorMocks,
}));

vi.mock("@capacitor/app", () => ({
  App: {
    addListener: capacitorMocks.appAddListener,
    exitApp: capacitorMocks.appExitApp,
  },
}));

import { createPlatformBridge } from "./capacitor";

describe("capacitor platform bridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capacitorMocks.mkdir.mockResolvedValue(undefined);
    capacitorMocks.readFile.mockResolvedValue({ data: "contents" });
    capacitorMocks.writeFile.mockResolvedValue(undefined);
    capacitorMocks.appExitApp.mockResolvedValue(undefined);
    capacitorMocks.backButtonListener = undefined;
    capacitorMocks.appAddListener.mockImplementation(async (_event, listener) => {
      capacitorMocks.backButtonListener = listener;
      return { remove: vi.fn() };
    });
    vi.stubGlobal("fetch", vi.fn());
  });

  test("stores key-value data under the capacitor storage namespace", async () => {
    const bridge = createPlatformBridge();

    await bridge.storage.setItem("settings", "value");
    await bridge.storage.getItem("settings");

    expect(capacitorMocks.writeFile).toHaveBeenCalledWith({
      path: ".tg-storage/settings.json",
      data: "value",
      directory: "DATA",
      encoding: "utf8",
    });
    expect(capacitorMocks.readFile).toHaveBeenCalledWith({
      path: ".tg-storage/settings.json",
      directory: "DATA",
      encoding: "utf8",
    });
  });

  test("reads legacy .txt storage key when .json is missing", async () => {
    capacitorMocks.readFile
      .mockRejectedValueOnce(new Error("missing json"))
      .mockResolvedValueOnce({ data: "legacy-value" });
    const bridge = createPlatformBridge();

    await expect(bridge.storage.getItem("settings")).resolves.toBe("legacy-value");

    expect(capacitorMocks.readFile).toHaveBeenNthCalledWith(1, {
      path: ".tg-storage/settings.json",
      directory: "DATA",
      encoding: "utf8",
    });
    expect(capacitorMocks.readFile).toHaveBeenNthCalledWith(2, {
      path: ".tg-storage/settings.txt",
      directory: "DATA",
      encoding: "utf8",
    });
  });

  test("returns null when capacitor storage lookup fails", async () => {
    capacitorMocks.readFile.mockRejectedValue(new Error("missing"));
    const bridge = createPlatformBridge();

    await expect(bridge.storage.getItem("missing")).resolves.toBeNull();
  });

  test("writes files under the correct capacitor directories", async () => {
    const bridge = createPlatformBridge();
    const payload = new Uint8Array([1, 2, 3, 255]);

    await bridge.files.writeTextFile("notes/daily.txt", "hello");
    await bridge.files.writeBinaryFile("notes/pic.jpg", payload);
    await bridge.files.saveFile("export/settings.json", "{}", "application/json");

    expect(capacitorMocks.mkdir).toHaveBeenCalledWith({
      path: "notes",
      directory: "DATA",
      recursive: true,
    });
    expect(capacitorMocks.writeFile).toHaveBeenCalledWith({
      path: "notes/daily.txt",
      data: "hello",
      directory: "DATA",
      encoding: "utf8",
    });
    expect(capacitorMocks.writeFile).toHaveBeenCalledWith({
      path: "notes/pic.jpg",
      data: "AQID/w==",
      directory: "DATA",
    });
    expect(capacitorMocks.writeFile).toHaveBeenCalledWith({
      path: "export/settings.json",
      data: "{}",
      directory: "DOCUMENTS",
      encoding: "utf8",
    });
  });

  test("loads asset JSON and rejects unsupported file picking", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      text: async () => '{"translation":"YLT"}',
    } as Response);
    const bridge = createPlatformBridge();

    await expect(
      bridge.files.loadAssetJson<{ translation: string }>("./data/translations/YLT.json"),
    ).resolves.toEqual({
      translation: "YLT",
    });
    await expect(bridge.files.pickFileText(".json")).rejects.toThrow(
      "pickFileText is not supported in capacitor builds",
    );

    expect(fetch).toHaveBeenCalledWith("/assets/translations/YLT.json");
  });

  test("uses web history for native back and exits only when nothing can go back", async () => {
    const historyBack = vi.fn();
    vi.stubGlobal("window", { history: { back: historyBack } });
    const bridge = createPlatformBridge();
    const handleFloatingBack = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);

    await bridge.registerBackButtonHandler?.(handleFloatingBack);

    expect(capacitorMocks.appAddListener).toHaveBeenCalledWith("backButton", expect.any(Function));
    expect(capacitorMocks.backButtonListener).toBeDefined();
    capacitorMocks.backButtonListener?.({ canGoBack: false });
    expect(historyBack).toHaveBeenCalledOnce();
    expect(capacitorMocks.appExitApp).not.toHaveBeenCalled();

    capacitorMocks.backButtonListener?.({ canGoBack: true });
    expect(historyBack).toHaveBeenCalledTimes(2);
    expect(capacitorMocks.appExitApp).not.toHaveBeenCalled();

    capacitorMocks.backButtonListener?.({ canGoBack: false });
    expect(capacitorMocks.appExitApp).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  test("reads binary files as Uint8Array", async () => {
    capacitorMocks.readFile.mockResolvedValueOnce({ data: "AQID" });
    const bridge = createPlatformBridge();

    await expect(bridge.files.readBinaryFile("notes/pic.jpg")).resolves.toEqual(new Uint8Array([1, 2, 3]));

    expect(capacitorMocks.readFile).toHaveBeenCalledWith({
      path: "notes/pic.jpg",
      directory: "DATA",
    });
  });
});
