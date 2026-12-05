import type { DocumentMimeType } from "@claimhub/shared";

/**
 * Detects the real file type from its first bytes ("magic numbers").
 * The browser-supplied Content-Type and the file extension are both chosen by
 * the client and can lie (e.g. an .exe renamed to .pdf), so they are ignored.
 */
const SIGNATURES: Array<{ type: DocumentMimeType; matches: (b: Buffer) => boolean }> = [
  { type: "application/pdf", matches: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { type: "image/jpeg", matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    type: "image/png",
    matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    type: "image/webp",
    matches: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
];

export const detectMimeType = (data: Buffer): DocumentMimeType | null =>
  SIGNATURES.find((signature) => data.length >= 12 && signature.matches(data))?.type ?? null;

export const EXTENSIONS: Record<DocumentMimeType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** A display-safe file name: no paths, no control characters, bounded length. */
export const sanitizeFileName = (name: string, type: DocumentMimeType): string => {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim().slice(0, 150);
  return cleaned || `document.${EXTENSIONS[type]}`;
};
