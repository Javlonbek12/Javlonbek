// The result of an upload goes from the form to the upload page as lines in the page's address:
// «file|kind|created|…» for a sheet that was loaded (see importConnectFileAction) and
// «file|!problem» for a file that was not. Shared by the action, the form and the page.

// Why a file was not loaded though nothing is wrong with the upload itself: no sheet of it is
// known by its columns; it is the samples file as it was downloaded. Such a file does not stop
// the files chosen with it.
export const UPLOAD_PROBLEMS = ["unknown", "sample"] as const;
export type UploadProblem = (typeof UPLOAD_PROBLEMS)[number];

export const isUploadProblem = (value: unknown): value is UploadProblem =>
  (UPLOAD_PROBLEMS as readonly unknown[]).includes(value);

// A file's name inside a line: without the characters the lines are split by, and not longer
// than this — a dozen files with long names would otherwise make an address the server refuses
// (a Cyrillic letter takes six characters of it). The start and the extension are kept.
const NAME_MAX = 60;
export function lineName(name: string) {
  const clean = name.replace(/[|\r\n]+/g, " ").trim();
  return clean.length > NAME_MAX ? `${clean.slice(0, NAME_MAX - 16)}…${clean.slice(-15)}` : clean;
}

export const problemLine = (name: string, problem: UploadProblem) =>
  `${lineName(name)}|!${problem}`;

// The problem a line's second field stands for (null: the line is a loaded sheet).
export function lineProblem(kind: string): UploadProblem | null {
  const problem = kind.startsWith("!") ? kind.slice(1) : null;
  return isUploadProblem(problem) ? problem : null;
}
