import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectMimeType, sanitizeFileName } from "../src/modules/documents/fileType";
import { LocalDiskStorage } from "../src/storage/fileStorage";

describe("detectMimeType", () => {
  const pad = (head: Buffer) => Buffer.concat([head, Buffer.alloc(16)]);

  it.each([
    ["application/pdf", pad(Buffer.from("%PDF-1.4"))],
    ["image/jpeg", pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))],
    ["image/png", pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
    ["image/webp", Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(8)])],
  ])("recognises %s by its signature", (type, data) => {
    expect(detectMimeType(data)).toBe(type);
  });

  it.each([
    ["a Windows executable", pad(Buffer.from("MZ"))],
    ["an HTML page", pad(Buffer.from("<html><script>alert(1)</script>"))],
    ["an SVG image (can carry scripts)", pad(Buffer.from("<svg xmlns="))],
    ["an empty file", Buffer.alloc(0)],
  ])("rejects %s", (_label, data) => {
    expect(detectMimeType(data)).toBeNull();
  });
});

describe("sanitizeFileName", () => {
  it("strips paths, control characters and header-breaking characters", () => {
    expect(sanitizeFileName("../../etc/passwd", "application/pdf")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\me\\scan.pdf", "application/pdf")).toBe("scan.pdf");
    expect(sanitizeFileName('bad"name\r\n.pdf', "application/pdf")).toBe("badname.pdf");
  });

  it("falls back to a generic name", () => {
    expect(sanitizeFileName("\u0000\u0001", "image/png")).toBe("document.png");
  });
});

describe("LocalDiskStorage", () => {
  const storage = new LocalDiskStorage(path.join(os.tmpdir(), "claimhub-storage-test"));

  it("only accepts server-generated keys", async () => {
    await expect(storage.save("../../outside", Buffer.from("x"))).rejects.toThrow(/Invalid storage key/);
    expect(() => storage.read("64b000000000000000000000/../../secret")).toThrow(/Invalid storage key/);
  });
});
