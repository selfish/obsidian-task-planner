import { previewNote, applyNote, restoreNote } from "../../src/core/services/task-migration";
import { DEFAULT_SETTINGS } from "../../src/settings/types";
const line = "- [x] Buy [[milk]] [owner:: Ada] (completed:: 2026-12-24) [priority:: critical] ^abc";
const protectedText = "---\r\n- [ ] YAML [priority:: critical]\r\n---\n~~~md\n" + line + "\n~~~\r\n%%\n" + line + "\n%%\n";
it("limits the default migration to aliases, keeps line endings, and can repeat safely", () => {
  const input = protectedText + line + "\r\n- [-] Skip [completed:: 2026-12-25]";
  const p = previewNote(input, "legacy");
  expect(p.after).toBe(protectedText + line.replace("completed", "completion").replace("critical", "highest") + "\r\n- [-] Skip [cancelled:: 2026-12-25]");
  expect(previewNote(p.after, "legacy").changes).toEqual([]);
});
it("converts only representable fields, protecting code, unknown keys and links", () => {
  const base = "- [ ] `📅 2026-12-24` [[link]] [unknown:: ١٢]";
  const converted = previewNote(base + " [id:: abc123] [dependsOn:: def456] [repeat:: every day] [due:: 2028-02-29] [priority:: high] ^a", "emoji");
  expect(converted.after).toBe(base + " 🆔 abc123 ⛔ def456 🔁 every day 📅 2028-02-29 ⏫ ^a");
  expect(previewNote(converted.after, "dataview").after).toBe(converted.before);
});
it.each(["📅 2028-02-29 [due:: 2026-12-25]", "[completed:: 2026-01-01] ✅ 2026-01-02", "[due:: 2027-02-29]", "[priority:: custom]", "[repeat:: every 3 days until 2027-02-01]", "[completion:: 2026-12-24] [cancelled:: 2026-12-25]"])("holds ambiguous/unsupported lines: %s", (suffix) => {
  const input = `- [x] Task ${suffix}`;
  const p = previewNote(input, "emoji");
  expect(p.after).toBe(input);
  expect(p.skipped).toHaveLength(1);
});
it("verifies backup before atomic write and refuses stale apply or rollback", async () => {
  const p = previewNote(line, "emoji");
  let current = line;
  let backup = "";
  const process = jest.fn(async (fn: (s: string) => string) => {
    current = fn(current);
  });
  const save = async (s: string) => {
    backup = s;
    return backup;
  };
  await expect(applyNote(p, async () => "", process)).rejects.toThrow();
  expect(process).not.toHaveBeenCalled();
  current += "!";
  await expect(applyNote(p, save, process)).rejects.toThrow();
  expect(current).toBe(line + "!");
  current = line;
  await applyNote(p, save, process);
  expect(current).toBe(p.after);
  expect(backup).toBe(line);
  current += "!";
  await expect(restoreNote(p, process)).rejects.toThrow();
  expect(current).toBe(p.after + "!");
  current = p.after;
  await restoreNote(p, process);
  expect(current).toBe(line);
});
describe("guided conversion", () => {
  const audit = (choices: Record<number, string> = {}) => ({ settings: DEFAULT_SETTINGS, stats: { tasks: 0, inline: 0, emoji: 0 }, choices });
  it.each([
    "- [?] Custom [priority:: critical]",
    "- [ ] Open [completed:: 2027-01-01]",
    "- [x] Done ❌ 2027-01-03",
    "- [-] Cancelled [completion:: 2027-01-01]",
    "- [-] Both [completed:: 2027-01-01] [cancelled:: 2027-01-01]",
    "- [ ] Impossible 📅 2027-02-29",
    "- [ ] Unsupported [priority:: urgent]",
    "- [ ] Rule 🔁 every week on Monday",
    "- [ ] Rule [repeat:: every other Monday]",
    "- [ ] Example `📅 2027-01-01` [priority:: critical]",
    "- [ ] Malformed [due: 2027-01-01] [priority:: critical]",
    "- [ ] Read [importance:: high] [priority:: critical]",
    "- [ ] Shortcut @today [priority:: critical]",
    "- [ ] Wrong order [due:: 2026-12-29] #after",
    "- [ ] Bad [due:: 2027-01-01] 📅 2027-02-29",
    "- [ ] Multiple [priority:: high] 🔺 📅 2027-01-01 [due:: 2027-02-02]",
    "- [ ] Too many" + " [priority:: high]".repeat(9),
    "    - [ ] Potential code [priority:: critical]",
    "\t- [ ] Indented [priority:: high]",
    "+ [ ] Alternative [priority:: critical]",
    "> - [ ] Quoted [priority:: critical]",
  ])("holds %s even with a stored choice", (text) => {
    const plan = previewNote(text, "emoji", audit({ 1: "high" }));
    expect(plan.after).toBe(text);
    expect(plan.skipped).toHaveLength(1);
    expect(plan.conflicts).toBeUndefined();
  });
  it("only accepts a priority actually on the line, never silently collapses repeats", () => {
    const text = "- [ ] Phone [[Dan]] [priority:: critical] 🔽 [priority:: critical] ^ref";
    const pending = previewNote(text, "dataview", audit({ 1: "medium" }));
    expect(pending.conflicts?.[0]?.values).toEqual(["critical", "low"]);
    expect(pending.after).toBe(text);
    expect(previewNote(text, "dataview", audit({ 1: "critical" })).after).toBe("- [ ] Phone [[Dan]] [priority:: highest] ^ref");
    expect(previewNote(text, "emoji", audit({ 1: "low" })).after).toBe("- [ ] Phone [[Dan]] 🔽 ^ref");
  });
  it("leaves custom dates and colliding shared names for explicit review", () => {
    for (const [key, override] of [
      ["selectedAttribute", "priority"],
      ["completedDateAttribute", "closed"],
      ["dueDateAttribute", "deadline"],
    ]) {
      const text = `- [ ] Check [${override}:: 2027-01-01]`;
      const plan = previewNote(text, "emoji", { ...audit(), settings: { ...DEFAULT_SETTINGS, [key]: override } });
      expect(plan.skipped[0].reason).toMatch(/custom/i);
      expect(plan.after).toBe(text);
    }
  });
  it("round-trips mixed line endings, list numbers, unknown fields and links; second pass is empty", () => {
    const text = protectedText + "1. [x] [[Trip|רכבת]] [owner:: א] [completion:: 2027-01-02] [priority:: highest] ^t\r\n* [ ] Order [repeat:: every week] [due:: 2028-02-29]\n";
    const emoji = previewNote(text, "emoji", audit());
    expect(emoji.changes).toHaveLength(2);
    expect(emoji.after).toContain("[owner:: א] ✅ 2027-01-02 🔺 ^t\r\n");
    expect(previewNote(emoji.after, "emoji", audit()).changes).toEqual([]);
    expect(previewNote(emoji.after, "dataview", audit()).after).toBe(text);
  });
});
