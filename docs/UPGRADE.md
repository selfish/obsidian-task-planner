# Upgrading from Task Planner 2.2.2

**Unreleased preview.** The build is labeled `2.3.0`. We recommend **3.0.0** if the behavior below ships unchanged: other tools can depend on the exact Markdown Planner writes. The preview number is not a release decision.

**You do not need to convert your notes.** Loading the plugin and previewing a migration do not rewrite Markdown. But ordinary edits can now write different fields, even if you never run the migration command. Existing emoji can also change where tasks appear without changing a single character in the file.

[What changes](#what-changes) · [Queries and scripts](#queries-and-scripts) · [Optional migration](#optional-migration) · [Restore a note](#restore-a-note) · [Downgrade](#downgrade) · [Field reference](TASK-METADATA.md)

## Before you upgrade

1. Back up the vault **and its configuration**, including the Task Planner plugin folder and `data.json` if present. Keep a copy outside the vault. Try this preview on a copy, not your only vault.
2. Use desktop Obsidian **1.13.4 or later**, unchanged from 2.2.2. Neither Tasks nor Dataview is required. If using Tasks, note which metadata format it reads.
3. In 2.2.2, record **Due date attribute**, **Completed date attribute** and **Pinned attribute** under **Settings → Task Planner → Task attributes**. After upgrading the copy, compare those values. Leave saved names alone if you depend on them. The new **New task metadata** setting defaults to **Dataview** (inline fields), not emoji.
4. Check templates, shortcuts, queries and scripts before editing. For a read-only comparison, turn off **Auto-convert** under **@ shortcuts** before moving through task lines. Leaving a line with shortcuts can otherwise expand them. This setting does not disable board writes, Quick Add or explicit commands.

| If you use… | Start here |
| --- | --- |
| Planner alone | Keep the defaults and skip migration. Check Today, overdue and backlog for tasks that already had `📅`. |
| Tasks | Match **New task metadata** to the format selected in Tasks. Complete recurring tasks in Tasks. Check one shared task in both plugins. |
| Dataview or scripts | Keep inline fields until you have checked [queries and scripts](#queries-and-scripts). Changing the format preference does not update existing fields or queries. |
| Custom fields or statuses | Read [custom fields and statuses](TASK-METADATA.md#custom-fields-and-statuses) before touching a status. Do not assume Planner knows your Tasks status definitions. |
| A workflow that requires exact 2.2.2 output | Stay on 2.2.2 until you can adapt and test it. There is no single switch that restores all previous writes. |

### Choose what new tasks should look like

For a task with no shared fields, such as `- [ ] Call Ada`, this is what completing it on December 25 would add:

| Goal | New task metadata | Completed date attribute | Added text |
| --- | --- | --- | --- |
| Keep a legacy inline query working | Dataview | `completed` | `[completed:: 2026-12-25]` |
| Share inline dates with Tasks | Dataview | `completion` | `[completion:: 2026-12-25]` |
| Share emoji dates with Tasks | Tasks emoji | `completion` | `✅ 2026-12-25` |

For either Tasks setup, also use `due` for **Due date attribute** and select the corresponding format in Tasks. With no Tasks plugin, either format works in Planner. **Existing fields take precedence** over this choice. A task with `[due:: 2026-12-28]` can still get an inline date even if you choose emoji. [See mixed-line examples](TASK-METADATA.md#how-planner-chooses-a-format).

## What changes

| Action or data | 2.2.2 | Preview | What to check |
| --- | --- | --- | --- |
| Open a task with `📅` or `🔺` | These symbols were text to Planner. | Recognized symbols are metadata. They can change card text, dates, order, filters and spreading. | Put literal examples in inline code. Check any symbols you used as decoration. |
| Complete a task without a date | Default inline key `completed` | Default `completion` if no key was saved. A saved `completed` or custom name still applies. | Check the actual setting, not just whether the vault is old. A single existing completion field is normally updated in place. |
| Cancel from the board | Used the configured completion field | Writes `cancelled` or `❌`, replacing a recognized completion date. | Count cancellations separately. Reopening removes the status date; it is not a history log. |
| Use Planner's editor toggles | Changed the checkbox alone | Also add, replace or remove the status date. | Check hotkeys and scripts that add their own dates. [See exact transitions](TASK-METADATA.md#status-changes). |
| Choose the top priority, expand `@critical` or copy `critical` to a follow-up | `critical` | `highest` or `🔺`. `@highest` is now built in. | Old `critical` still reads as Highest. Rename any custom `highest` shortcut if built-in priority shortcuts are enabled. |
| Sort by priority | Low ranked above no priority. | Unprioritized tasks rank above Low. The Highest filter includes both spellings. | Check list order separately from workload spreading. |
| Edit a task with repeated shared fields | Some edits could proceed. | Board edits and Planner status commands can refuse the line, even for equal values. | [Resolve duplicates](TASK-METADATA.md#conflicts) rather than adding another field. |

For example, on **2026-12-25**, with the new defaults, the following are successive states of **one** task. The first change is the Planner editor check command; the next two use the board status menu. No migration is involved.

```markdown
- [ ] Call Ada [due:: 2026-12-28]
- [x] Call Ada [due:: 2026-12-28] [completion:: 2026-12-25]
- [-] Call Ada [due:: 2026-12-28] [cancelled:: 2026-12-25]
- [ ] Call Ada [due:: 2026-12-28]
```

With a saved **Completed date attribute** of `completed`, the second line instead ends in `[completed:: 2026-12-25]`. The cancellation key is still `cancelled`. Changing the preference affects future writes; it neither renames existing fields nor disables status dates.

## Queries and scripts

Search your templates, Dataview blocks, scripts and other automation for `critical`, `@highest`, `completed::`, `completion::`, `cancelled::`, and any custom keys. Check whether each consumer reads raw Markdown or a plugin's parsed values.

- **Dataview priority example:** for inline fields, replace a condition such as `WHERE priority = "critical"` with a check for both values. This is not an emoji parser.

  ```dataview
  TASK
  WHERE priority = "critical" OR priority = "highest"
  ```

- **Dataview completion:** `completed` on a Dataview task is a Boolean. `completion` is the date. Do **not** globally replace `completed` with `completion`. An unchecked task can carry a date. Check status separately from date and verify canceled tasks against your own query.
- **Raw Markdown consumers:** accept either `completed` or `completion` for a done date and `cancelled` for cancellations. Older canceled tasks can still have `completed`. Inspect the checkbox first. Handle `✅`, `❌` and `🔺` if you choose emoji. Flag conflicting fields for review rather than picking the last value. Do not dual-write aliases.
- **Tasks:** use one consistent format for shared notes. Even valid fields can be missed if unsupported fields follow them. See the [observed field-order examples](TASK-METADATA.md#using-tasks-and-dataview-together).

Try one old and one new task in a copy of the vault. Compare task **identities, status and dates**, not only totals, in Planner, your query results and Tasks. Verify a cancellation and a reopen too. If a consumer misses a task, stop before converting more notes.

### Quick check on a copy

1. Create a note in an included folder with two separate tasks: `- [ ] Old #task [priority:: critical]` and `- [ ] New #task @highest`. If Tasks uses a different global filter, include it on both lines.
2. With priority shortcuts enabled, run **Complete line attributes** on New. In **Open planning**, filter by **Highest**. Both should match, even though the spelling on Old has not changed.
3. Clear the filter and turn off **Hide completed tasks**. Complete New from the board. Check the source against the format you chose, then check **Open todo report**. On the board, choose **Mark as cancelled** from the task’s status menu. Check that the cancellation date replaced the completion date. Click the canceled board checkbox to reopen it. The status date should disappear. If you use a custom completion key, [check the report limitations](TASK-METADATA.md#custom-fields-and-statuses).
4. Check both tasks in any other tools you use. If you only want to keep planning, **stop here**. Conversion is optional.

## Optional migration

Use this only to standardize existing Markdown. It changes neither settings nor queries. For example, converting old `completed` fields without changing a saved `completed` preference can produce more legacy fields on future tasks.

1. Run **Task Planner: Review task metadata** from the command palette. Pick one mode below and click **Preview**. Opening the command and scanning do not change notes or create backups.
2. Expand a note. Read every line number, `−` original, `+` replacement and skip reason. Counts are **lines**, not fields. A note may have only skips. Change mode and preview again to compare options.
3. If every proposed change in that note is right, click **Back up and apply**. This applies **all proposed changes in that one note**, not individual checkboxes or the entire vault. Skipped lines stay as they were. Close without applying to leave the note alone.
4. Look for **Applied**. Open the note, check the board, report and dependent tools, then preview again. Repeat only for notes you want to change. A second preview can still show skipped lines.

| Mode | What happens on eligible lines |
| --- | --- |
| **Legacy names only** (default) | Keep the format. Rename `completed` to `completion`, or to `cancelled` on `[-]`, `[c]` and `[C]`. Change the priority value `critical` to `highest`. This does not reinterpret an existing `completion` or `✅` on a canceled task. |
| **Convert to Dataview** | Apply the legacy changes and convert recognized emoji to square-bracket fields. Existing inline fields can stay parenthesized. |
| **Convert to Tasks emoji** | Convert supported shared inline fields to emoji, including the legacy changes. Planner-only and other custom fields stay inline. |
| **Restore a backup** | Find eligible previous conversions. This is not a reverse format conversion. [See recovery](#restore-a-note). |

One original line, then the results of the three conversion modes **each starting from the original**:

```markdown
- [x] Call [[Ada]] [owner:: Sam] (completed:: 2026-12-25) [priority:: critical] 📅 2026-12-28 ^call
- [x] Call [[Ada]] [owner:: Sam] (completion:: 2026-12-25) [priority:: highest] 📅 2026-12-28 ^call
- [x] Call [[Ada]] [owner:: Sam] (completion:: 2026-12-25) [priority:: highest] [due:: 2026-12-28] ^call
- [x] Call [[Ada]] [owner:: Sam] ✅ 2026-12-25 🔺 📅 2026-12-28 ^call
```

### What the scan covers

- It scans Markdown files except Planner's ignored folders and notes with `task-planner-ignore: true` in frontmatter. **Board filters, archived-task visibility and individual task flags are not scan exclusions.**
- It looks for checkbox lines beginning with `-`, `*` or a number and period, including indented tasks. It excludes leading YAML frontmatter, fenced code and lines in or containing recognized HTML or `%%` comments. It does not expand `@` shortcuts, rename arbitrary custom fields or change checkbox marks.
- A duplicate shared field, both completion and cancellation, invalid calendar date, unsupported recognized value or failed conversion check skips the **entire line**, even in legacy mode. Some text is not recognized as metadata at all and gets no skip message. Zero skips is not proof that every token was understood. Review complex recurrence rules and custom statuses by hand.

### Backup and privacy

Before applying, Planner writes and reads back a JSON file in the plugin's `migration-backups` folder, normally `.obsidian/plugins/task-planner/migration-backups/`. It contains the original path, conversion mode and **the complete original note in plain text**, including unrelated private content. It may sync, be copied into version control or disappear with the plugin folder. Check your sync and backup policies **before** applying. Keep an independent protected copy. Ordinary edits do not create these backups.

Restore does not delete the backup. Treat these files like the notes they contain. Keep only trusted backups in this folder. Reading the file back checks that Planner saved the expected text; it does not authenticate later changes. If you remove a backup, the command can no longer use it.

## Restore a note

1. Run **Review task metadata → Restore a backup → Preview**. Expand the matching note and check the reverse diff.
2. Choose **Restore this note** and look for **Restored**. Verify the Markdown. Restore replaces the whole note with the saved original; it does not make another safety copy. It does not restore settings or queries.
3. Automatic restore requires an eligible Markdown note at the original path whose **entire contents** still match the conversion reconstructed from the backup. For successive conversions, restore the latest matching one first, then preview again.

| Symptom | Next step |
| --- | --- |
| **Not confirmed** | Inspect the note and backup before retrying. A backup may exist even when application was refused. A moved, excluded or edited note must be previewed again. |
| **Unreadable backup(s) skipped** | The restore scan could not read or validate one or more JSON backups. Other matching backups are still available. Keep the originals, check permissions and compare damaged files with an independent backup. |
| **Scan incomplete** | Do not rely on partial results. Check access to notes and the backup folder, then preview again. |
| No matching restore entry, or you edited the note | Save a copy of the current note. In a trusted local JSON reader, open the matching backup, verify `path` and extract the **decoded `before` string** to a separate file. Compare it with today's note and merge only the intended changes. Do not paste the JSON wrapper into Markdown or discard later edits to force a match. |
| Command unavailable | Check that this preview is installed. Planner blocks the command, including restore, if it detects a newer settings schema or cannot locate its plugin directory. Keep copies; use a compatible build or recover manually. |

## Downgrade

Reinstalling 2.2.2 does **not** undo Markdown edits. It may display emoji as text, miss canonical dates or treat tasks differently. A successful restore of a converted note is not a test of plugin downgrade compatibility.

Before removing the preview, copy the current vault, settings and migration backups outside the plugin folder. Restore eligible conversions while the command is available. Compare subsequent ordinary edits with your pre-upgrade snapshot. If returning to 2.2.2, use a copy with the matching plugin files and settings, then check dates, tasks and queries before resuming work or syncing. Do not replace a live vault with an older snapshot without reconciling new edits.

[Back to the README](../README.md) · [Metadata reference](TASK-METADATA.md) · [Verification scope](ARCHITECTURE.md#interoperability-checks)
