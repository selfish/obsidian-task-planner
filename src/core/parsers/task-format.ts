export type TaskFormat = "dataview" | "emoji";
export type TaskField = { match: RegExpMatchArray; key: string; value: string | boolean };
const dates = new Map([
  ["due", "📅"],
  ["created", "➕"],
  ["start", "🛫"],
  ["scheduled", "⏳"],
  ["completion", "✅"],
  ["cancelled", "❌"],
]);
const priorities = new Map([
  ["highest", "🔺"],
  ["high", "⏫"],
  ["medium", "🔼"],
  ["low", "🔽"],
  ["lowest", "⏬"],
]);
const other = new Map([
  ["id", "🆔"],
  ["dependson", "⛔"],
  ["repeat", "🔁"],
  ["oncompletion", "🏁"],
]);
export const emojiPattern = /(?<!\S)(?:(?:📅|➕|🛫|⏳|✅|❌)\uFE0F?[ \t]*\d{4}-\d\d-\d\d|(?:🔺|⏫|🔼|🔽|⏬)\uFE0F?|🆔[ \t]+[a-zA-Z0-9_-]+|⛔[ \t]+[a-zA-Z0-9_-]+(?:,[a-zA-Z0-9_-]+)*|🏁[ \t]+(?:delete|keep)|🔁[ \t]+every(?:[ \t]+[a-zA-Z0-9,]+)+)(?=\s|$)/gu;
export function isEmoji(raw: string): boolean {
  return !/^[[(@]/.test(raw);
}
export function parseEmoji(raw: string): [string, string] | null {
  for (const [key, symbol] of priorities) if (raw.startsWith(symbol)) return ["priority", key];
  for (const [key, symbol] of dates) if (raw.startsWith(symbol)) return [key, raw.slice(-10)];
  for (const [key, symbol] of other) if (raw.startsWith(symbol)) return [key === "dependson" ? "dependsOn" : key === "oncompletion" ? "onCompletion" : key, raw.slice(symbol.length).trim()];
  return null;
}
export function semanticKey(key: string): string {
  const name = key.toLowerCase();
  return name === "completed" ? "completion" : name;
}
export function isShared(key: string): boolean {
  const k = semanticKey(key);
  return dates.has(k) || k === "priority" || other.has(k);
}
export function asEmoji(key: string, value: string | boolean): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = semanticKey(key);
  if (name === "priority") return priorities.get(value === "critical" ? "highest" : value);
  const symbol = dates.get(name) ?? other.get(name);
  if (!symbol) return undefined;
  const candidate = `${symbol} ${value}`;
  return [...candidate.matchAll(emojiPattern)][0]?.[0] === candidate ? candidate : undefined;
}
export function appendField(text: string, field: string): string {
  const ref = /[ \t]+\^[\w-]+[ \t]*$/.exec(text);
  const prefix = ref ? text.slice(0, ref.index) : text;
  return prefix + (prefix && !/\s$/.test(prefix) ? " " : "") + field + (ref?.[0] ?? "");
}

export function duplicateKeys(fields: TaskField[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { key, match } of fields) {
    if (match[0].startsWith("@") || !isShared(key)) continue;
    const name = semanticKey(key);
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  return [...duplicates];
}
