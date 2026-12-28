# Task metadata reference

This describes the **unreleased preview**, not the published 2.2.2 plugin. [Upgrade and recovery](UPGRADE.md)

Task Planner works on the Markdown in your notes. It does not need a connection to Tasks or Dataview. Planner uses dates, priorities and checkbox marks for planning. Understanding a field does **not** mean running the feature it describes.

[Fields](#shared-fields) · [Write rules](#how-planner-chooses-a-format) · [Status changes](#status-changes) · [Custom fields](#custom-fields-and-statuses) · [Conflicts](#conflicts) · [Other plugins](#using-tasks-and-dataview-together)

## Shared fields

These two examples express the same due date and priority. Use one representation per property, not both on the same task.

```markdown
- [ ] Book the room [due:: 2026-12-28] [priority:: high]
- [ ] Book the room 📅 2026-12-28 ⏫
```

| Meaning | Inline field example | Tasks emoji example | Planner behavior |
| --- | --- | --- | --- |
| Due | `[due:: 2026-12-28]` | `📅 2026-12-28` | Default date for horizons, overdue, drag-and-drop and spreading. |
| Created | `[created:: 2026-12-20]` | `➕ 2026-12-20` | Metadata, not a due date. |
| Start | `[start:: 2026-12-21]` | `🛫 2026-12-21` | Does not delay visibility until this date. |
| Scheduled | `[scheduled:: 2026-12-22]` | `⏳ 2026-12-22` | Not the default horizon date. |
| Done | `[completion:: 2026-12-25]` | `✅ 2026-12-25` | Legacy `[completed:: 2026-12-25]` also reads as a completion date. |
| Canceled | `[cancelled:: 2026-12-25]` | `❌ 2026-12-25` | Separate status date. The key has two l's. |
| Priority | `[priority:: highest]` | `🔺` | See priority order below. |
| Identifier | `[id:: a123]` | `🆔 a123` | Metadata, not a generated Planner ID. |
| Dependencies | `[dependsOn:: a123,b456]` | `⛔ a123,b456` | Does not block a move or completion. |
| Recurrence | `[repeat:: every day]` | `🔁 every day` | Does not generate another task. |
| Completion action | `[onCompletion:: delete]` | `🏁 delete` | `delete` and `keep` are recognized; Planner does not execute them. |

**Syntax limits.** Use `YYYY-MM-DD` with ASCII digits and separate emoji fields with spaces. Inline fields can also use flat parentheses, for example `(due:: 2026-12-28)`. Use the casing above. Planner skips recognized inline code, links, escaped examples and nested contexts when looking for fields. A literal `📅 2026-12-28` in ordinary task text can become a real due date; wrap examples in backticks.

The emoji parser recognizes a subset of Tasks syntax. IDs use ASCII letters, digits, `_` or `-`; dependency lists use commas without spaces. Recurrence matching starts with `every` and accepts simple words, digits and commas. It can consume trailing words or match only part of a complex rule. For example, `[repeat:: every 3 days until 2027-02-01]` cannot be converted safely by this preview. Inspect rule boundaries before applying a conversion. Recognition is not validation by Tasks.

### Priority and planning

| Within the same status, highest first | Inline value | Emoji | Shortcut |
| --- | --- | --- | --- |
| Highest | `highest` (also reads `critical`) | 🔺 | `@highest` or `@critical` |
| High | `high` | ⏫ | `@high` |
| Medium | `medium` | 🔼 | `@medium` |
| No priority | No field | None | None |
| Low | `low` | 🔽 | `@low` |
| Lowest | `lowest` | ⏬ | `@lowest` |

The **Highest** filter still uses the saved `critical` filter value and matches both names. The menu and shortcut expansion write `highest` or `🔺`. Reading `[priority:: critical]` does not rename it. Spreading has its own rules: it protects Highest and considers Lowest before unprioritized tasks, then Low, Medium and High, subject to available capacity. This is not simply the reverse of the card order.

## How Planner chooses a format

**Settings → Task Planner → Task attributes → New task metadata** controls the first shared field on a line. It is not a vault conversion, a read filter or an instruction to other plugins.

1. **Editing an existing field:** normally update the value in its current form (square brackets, parentheses or emoji). The original key can survive, including `completed`. Spacing can change. Removing and later recreating a field is a new insertion.
2. **Adding a shared field:** if all existing shared fields are emoji, Planner uses emoji when possible. If any shared field is inline, it adds square brackets. It does not reorder the line to satisfy Tasks.
3. **No existing shared field:** use **Dataview** (default) or **Tasks emoji**, even on an old task. Custom fields and shortcuts do not select the format. New fields without an emoji representation use brackets. A trailing block reference stays last when a field is appended.

For example, choose **High** with the preference set to **Tasks emoji**:

| Before | After |
| --- | --- |
| `Book [owner:: Ada] ^room` | `Book [owner:: Ada] ⏫ ^room` |
| `Book (due:: 2026-12-28)` | `Book (due:: 2026-12-28) [priority:: high]` |
| `Book 📅 2026-12-28 [created:: 2026-12-20]` | `Book 📅 2026-12-28 [created:: 2026-12-20] [priority:: high]` |
| `Book 🔽 [created:: 2026-12-20]` | `Book ⏫ [created:: 2026-12-20]` |

### Commands and hotkeys

In the command palette, search for **Task Planner** followed by the name below. Assign shortcuts in **Settings → Hotkeys**. For integrations, the full ID starts with `task-planner:`. The seven existing command IDs remain the same. A saved hotkey can still trigger **different writes**, especially for the two status toggles.

| Command | ID after `task-planner:` | What it does |
| --- | --- | --- |
| Open planning | `open-planning` | Shows the board. Moving or changing a card edits its source note. |
| Open todo report | `open-report` | Shows completed and canceled tasks by date. |
| Quick add task | `quick-add-task` | Inserts a new task in the configured destination. |
| Complete line attributes | `complete-line` | Expands enabled shortcuts on the current line. |
| Set task due date | `set-task-due-date` | Opens the date picker for a task, even with shortcuts disabled. |
| Mark task as checked / unchecked | `toggle-task` | Changes the checkbox **and** status date. |
| Mark task as ongoing / unchecked | `toggle-ongoing-task` | Changes the checkbox and clears a status date. |
| Open compatibility center (new) | `review-task-metadata` | Opens the [wizard](UPGRADE.md#optional-migration) from the command palette or the board’s **⋯** menu. Scanning never changes notes. |

### What edits change

- **Complete line attributes** expands enabled shortcuts on the current line. It does not check off the task. **Auto-convert** is on by default and attempts expansion when leaving a `-` or `*` checkbox line containing `@`. It is not a background vault conversion. A later priority shortcut can replace an existing value: `Book ⏫ @low` becomes `Book 🔽`.
- **Quick add task** expands enabled shortcuts in the entered text before applying the task template. A literal field in a template is not a format preference. Avoid putting the same field in the template and in the input.
- **Follow-up** builds a new task after the original's indented block, with the configured prefix, chosen due date or backlog, and optional tag and priority copying. The new line chooses its own format; it is not a clone of all original metadata. Copied `critical` becomes `highest` or `🔺`. **Complete & follow-up** also marks the original done. Neither command runs recurrence.
- **Board moves** can change due date, status and custom-horizon tags together. Moving to a dated todo horizon can reopen a task and remove its status date. Moving to backlog removes the due date. A due date is not a `scheduled` date.
- **Undo** for supported planning moves, spreading and bulk actions is limited by history settings. It is not a full Markdown snapshot. Card-menu and checkbox changes do not use that history. Use editor undo for editor edits, and [restore a backup](UPGRADE.md#restore-a-note) for migration.

## Status changes

The checkbox determines status. A date alone does not check a task. The following rules apply to **Planner** status writes, not manually typed marks, Obsidian's native checkbox toggle or another plugin's commands.

| Destination | Mark | Status date after a normal change |
| --- | --- | --- |
| Completed | `[x]` | Today's local date in the completion field or `✅`. |
| Canceled | `[-]` | Today's local date in `cancelled` or `❌`. |
| Todo / in progress | `[ ]` / `[>]` | Remove the recognized completion or cancellation date. |
| Delegated / attention required | `[d]` / `[!]` | Remove the recognized completion or cancellation date. |

Switching directly between done and canceled **replaces** the old status date and uses today's date, not the previous event date. A status-only change does not clear the due date. A board move can change both.

- **Mark task as checked / unchecked** (`toggle-task`): completed → todo; any other recognized task, **including canceled** → completed.
- **Mark task as ongoing / unchecked** (`toggle-ongoing-task`): in progress → todo; other tasks → in progress. Either destination clears a status date.
- **Board checkbox:** completed **or canceled** → todo; other tasks → completed. Use the status menu when the destination matters.
- **Open todo report:** filters completed and canceled tasks by status. With `completion` or `completed` configured, canceled tasks prefer `cancelled`, then the configured key, then its alias. Done tasks use the configured key then its alias. Missing and future dates have separate report groups. A displayed date is not proof a conflict is safe to edit.

## Custom fields and statuses

- `selected` (pinning), `ignore`, tags and other Planner-specific fields have no shared emoji mapping. `[owner:: Ada]` stays inline. Migration uses the shared key list above, **not** your custom settings. If you repurpose a shared key, inspect every proposed change.
- **Due date attribute** defaults to `due`. A custom name such as `deadline` is a different key, not an alias for `📅`. Planner can add `[deadline:: …]` alongside `📅`. Choose one source of truth before editing. The duplicate check cannot infer custom aliases.
- **Completed date attribute** defaults to `completion` when absent. A saved `completed` or `finished` is retained. With `finished`, new completion dates can be `[finished:: …]`. Status writes reuse an existing standard completion field rather than adding `finished`; conflicting custom and standard dates can block that write. **Report lookup with a custom key only reads that key**, so `✅`, `❌` or `cancelled` alone can leave a task under **No completion date**. Do not assume a board undo recovers a date the custom setting did not read.
- `importance` can supply a fallback for card display, filtering, sorting and spreading when `priority` is absent. It is not a migration alias. The priority menu writes `priority`; removing that can reveal `importance` again. Follow-up copying reads `priority` specifically.
- Planner recognizes its own marks, including `X` for done and `c`/`C` for canceled. Other plugins' custom status definitions are not imported. An unknown mark such as `[?]` is treated as todo. Metadata conversion leaves the mark alone, but an explicit status change can replace it. Use the owning plugin for custom workflows.

## Conflicts

`- [ ] Book 📅 2026-12-28 [due:: 2026-12-29]` has two due dates. It is **not** the same as mixing a due date and a priority in different formats.

- Repeated shared fields count even if the values agree. `completed`, `completion` and `✅` count as one kind. Board writes and editor status commands can be blocked, and shortcuts leave the line alone. The wizard offers a choice for a single duplicated due date or priority (up to eight occurrences) when the remaining line can be converted safely. It never chooses a value for you. Changing a choice clears that note’s approval. **Resolve conflict** on the board only removes the extra occurrences you reviewed. The retained value keeps its syntax. Group drags and workload spreading leave paused cards in place.
- **Due date exception:** place the cursor on the task and run **Set task due date**. Saving replaces the matching dates with one choice; removing clears them. It also removes recognized relative-date shortcuts. Cancel to leave the line alone. This is not a general conflict resolver.
- For other duplicates, compare the original values and edit the source manually. Keep one representation. Completion **and** cancellation are distinct fields, but having both blocks a status change and migration. Confirm the intended status and retain the correct event date; move any history into ordinary prose.
- Shortcuts and arbitrary custom fields are outside the shared duplicate check. Do not rely on it to validate all metadata. If the note changed since the board loaded, reopen it and check the current line before retrying.

## Using Tasks and Dataview together

Planner can read both representations simultaneously. Tasks uses its selected format. Match that format for new fields; choosing it in Planner does not configure Tasks. If you rely on recurrence or completion actions, **complete the task in Tasks**. Removing either optional plugin leaves the Markdown in place but removes that plugin's behavior.

The [coexistence fixtures](../test/e2e/completion-fixtures.json) illustrate why one date is safer than two. These are **observations**, not recommendations. The lines below show the metadata suffixes of checked tasks. The Tasks column is its serializer in **Dataview format**, not emoji mode.

| Suffix, in source order | Dataview completion date | Tasks completion date |
| --- | --- | --- |
| `[completed:: 2026-10-08]` | Oct 8 | None |
| `[completion:: 2026-10-09]` | Oct 9 | Oct 9 |
| `[completed:: 2026-10-08] [completion:: 2026-10-09]` | Oct 8 | Oct 9 |
| `[completion:: 2026-10-09] [completed:: 2026-10-08]` | Oct 8 | None |
| `✅ 2026-10-10` | Oct 10 | None in this mode |

Tasks reads metadata from the end of the line. A trailing unsupported field can hide an earlier date. Keep custom fields before the shared metadata and verify the result in Tasks. Planner does not reorder your notes. Prefer a single `completion` in Dataview format, or a single `✅` in emoji format, rather than changing the order of two aliases.

[Upgrade and recovery](UPGRADE.md) · [Verification scope and plugin versions](ARCHITECTURE.md#interoperability-checks) · [Back to the README](../README.md)
