import { previewNote, applyNote, restoreNote } from "../../src/core/services/task-migration";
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
