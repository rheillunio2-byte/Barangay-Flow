// Checks files before they are uploaded. The database and storage bucket check again;
// these checks give the resident a clear message and catch renamed files early.

export const MAX_BYTES = 5 * 1024 * 1024;   // 5 MB, same limit as the storage bucket

// The first bytes of a real file identify its type, whatever the file name says.
const SIGNATURES = {
  "image/jpeg": [0xFF, 0xD8, 0xFF],
  "image/png": [0x89, 0x50, 0x4E, 0x47],
  "application/pdf": [0x25, 0x50, 0x44, 0x46]
};

export function detectType(bytes) {
  for (const [mime, sig] of Object.entries(SIGNATURES)) {
    if (sig.every((value, i) => bytes[i] === value)) return mime;
  }
  return null;
}

// Keeps letters, digits, dot, dash and underscore; limits the length.
export function safeFileName(name) {
  const cleaned = String(name || "file").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+/, "");
  const dot = cleaned.lastIndexOf(".");
  const base = (dot > 0 ? cleaned.slice(0, dot) : cleaned).slice(0, 60) || "file";
  const ext = dot > 0 ? cleaned.slice(dot + 1).slice(0, 5) : "";
  return ext ? `${base}.${ext}` : base;
}

// Throws an Error with a friendly message, or returns { mime }.
export async function checkFile(file) {
  if (!file || file.size === 0) throw new Error("That file is empty.");
  if (file.size > MAX_BYTES) throw new Error("That file is larger than 5 MB.");
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const mime = detectType(head);
  if (!mime) throw new Error("Only JPG, PNG or PDF files can be uploaded.");
  return { mime };
}
