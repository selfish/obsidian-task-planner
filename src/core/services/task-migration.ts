import { isValidDueDate } from "../../editor/due-date-edit";
import { fencedCodeBlockLines } from "../parsers/code-block";
import { LineParser } from "../parsers/line-parser";
import { asEmoji, isEmoji, isShared, semanticKey, type TaskFormat } from "../parsers/task-format";

export type MigrationMode = "legacy" | TaskFormat;
export interface NotePreview {
  before: string;
  after: string;
  changes: { line: number; from: string; to: string }[];
  skipped: { line: number; reason: string }[];
}
const parser = new LineParser();
// Project only known tokens. A changed line must still parse as the same fields.
function project(text: string, mode: MigrationMode): { result: string } | { reason: string } {
  const duplicates = parser.duplicates(text);
  if (duplicates.length) return { reason: `Duplicate ${duplicates.join(", ")}` };
  const fields = parser.acceptedAttributes(text).filter((f) => isShared(f.key) && !f.match[0].startsWith("@"));
  const keys = fields.map((f) => semanticKey(f.key));
  if (keys.includes("completion") && keys.includes("cancelled")) return { reason: "Both completion and cancellation dates" };
  const cancelled = /^\s*(?:[-*]|\d+\.)\s+\[[-cC]\]/.test(text);
  let result = text;
  const expected: string[] = [];
  for (const { match, key, value } of fields.reverse()) {
    const raw = match[0];
    const name = semanticKey(key);
    const canonical = name === "dependson" ? "dependsOn" : name === "oncompletion" ? "onCompletion" : cancelled && key.toLowerCase() === "completed" ? "cancelled" : name;
    const normalized = name === "priority" && value === "critical" ? "highest" : value;
    const symbol = asEmoji(canonical, normalized);
    if (!symbol || (["due", "completion", "cancelled", "scheduled", "created", "start"].includes(name) && !isValidDueDate(String(value)))) return { reason: `Unsupported ${key}` };
    expected.unshift(symbol);
    let replacement = raw;
    if (mode === "emoji" && !isEmoji(raw)) replacement = symbol;
    else if (mode === "dataview" && isEmoji(raw)) replacement = `[${canonical}:: ${normalized}]`;
    else if (key.toLowerCase() === "completed") replacement = raw.replace(/completed/i, canonical);
    else if (normalized !== value) replacement = raw.replace("critical", "highest");
    result = result.slice(0, match.index) + replacement + result.slice(match.index + raw.length);
  }
  if (result !== text) {
    const actual = parser
      .acceptedAttributes(result)
      .filter((f) => isShared(f.key) && !f.match[0].startsWith("@"))
      .map((f) => asEmoji(f.key, f.value));
    if (actual.length !== expected.length || actual.some((v, i) => v !== expected[i]) || parser.parseAttributes(text).textWithoutAttributes !== parser.parseAttributes(result).textWithoutAttributes) return { reason: "Conversion would change task text" };
  }
  return { result };
}
export function previewNote(before: string, mode: MigrationMode): NotePreview {
  const parts = before.split(/(\r\n|\r|\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const fenced = fencedCodeBlockLines(lines);
  const preview: NotePreview = { before, after: before, changes: [], skipped: [] };
  let yaml = /^\uFEFF?---\s*$/.test(lines[0]);
  let html = false;
  let comment = false;
  lines.forEach((text, i) => {
    if (yaml) {
      if (i > 0 && /^(?:---|\.\.\.)\s*$/.test(text)) yaml = false;
      return;
    }
    if (fenced.has(i)) return;
    const hidden = html || comment;
    for (const m of text.matchAll(/<!--|-->|%%/g)) {
      if (m[0] === "%%") comment = !comment;
      else html = m[0] === "<!--";
    }
    if (hidden || comment || html || /<!--|-->|%%/.test(text) || !/^\s*(?:[-*]|\d+\.)\s+\[.\]\s+/.test(text)) return;
    const change = project(text, mode);
    if ("reason" in change) preview.skipped.push({ line: i + 1, reason: change.reason });
    else if (change.result !== text) {
      preview.changes.push({ line: i + 1, from: text, to: change.result });
      parts[2 * i] = change.result;
    }
  });
  preview.after = parts.join("");
  return preview;
}

type Process = (transform: (current: string) => string) => Promise<unknown>;
async function swap(expected: string, next: string, process: Process): Promise<void> {
  await process((current) => {
    if (current !== expected) throw new Error("Note changed since preview");
    return next;
  });
}
export async function applyNote(plan: NotePreview, backup: (text: string) => Promise<string>, process: Process): Promise<void> {
  if (!plan.changes.length) return;
  if ((await backup(plan.before)) !== plan.before) throw new Error("Backup verification failed");
  await swap(plan.before, plan.after, process);
}
export async function restoreNote(plan: NotePreview, process: Process): Promise<void> {
  await swap(plan.after, plan.before, process);
}
