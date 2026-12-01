// The Content-Disposition header of a download under a name people gave the file: any letters,
// spaces, quotes and apostrophes. `filename*` carries the real name (RFC 5987: UTF-8, percent
// encoded — encodeURIComponent leaves «'», «(», «)» and «*» as they are, and an apostrophe there
// ends the language tag, so they are encoded too); `filename` is the same name in plain ASCII
// for a client that reads only that.
export function attachmentDisposition(name: string): string {
  // No line breaks or other control characters in a header; no path either.
  const clean =
    name
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/[\\/]+/g, "_")
      .trim() || "file";
  const encoded = encodeURIComponent(clean).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const ascii = clean.replace(/[^\x20-\x7e]+/g, "_").replace(/["%]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
