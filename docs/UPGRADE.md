# Upgrading from Task Planner 2.2.2

**Conversion is optional.** This preview reads both formats without Tasks or Dataview. Desktop Obsidian 1.13.4 or later is required. Open the planning board’s **⋯ → Compatibility center**, **Settings → Task Planner → Task attributes** or the **Open compatibility center** command. The initial scan is read-only.

Update Planner or Tasks first. An older `completed` date can be visible in Planner but missing from a Tasks report. The update alone doesn’t fix that. Planner checks indexed tasks automatically. **Review fields** flags older dates, priorities or mixed formats without blocking edits. Using emoji alone isn’t a problem.

**Edits paused?** A task has the same field twice. The first time you open the board with conflicts, Planner can take you straight to those notes. Closing the guide leaves **Resolve conflict** on the board. Other cards still work. Keep one value, include the note and confirm, or open the source and edit it yourself. This repair won’t convert formats or change defaults. The warning clears when Planner sees the fix.

## What changes

Ordinary edits can affect other tools even if you skip the wizard:

- Planner now treats recognized emoji as metadata. `critical` still reads as Highest; new top priorities use `highest` or `🔺`. Unprioritized tasks sort above Low.
- The board and Planner editor toggles manage dates. Completion defaults to `completion` or `✅`; saved `completed` and custom keys still apply. Cancellation uses `cancelled` or `❌`. Reopening removes the status date. [Status examples](TASK-METADATA.md#status-changes)
- Repeated shared fields can block edits. [Compare conflicting values](TASK-METADATA.md#conflicts) rather than adding another date.

## Queries and scripts

Check templates and dashboards on a copy. For inline priorities, try `WHERE priority = "critical" OR priority = "highest"`. In Dataview, `completed` is a Boolean and `completion` is a date. **Do not globally replace one with the other.** Check cancellations separately. Review custom `@highest` shortcuts and scripts that add dates.

Tasks reads one format at a time. Match its format and global filter, and complete recurring tasks **in Tasks**. Planner does not run recurrence, change other plugins or verify arbitrary queries.

## Optional migration

1. **Setup.** Save edits and keep an independent backup. Confirm the current **Settings → Tasks → Task format** or select **I don’t use Tasks**. Prefer **Dataview fields** for plain text without emoji. Planner suggests the format you report; if you switch, also change it in Tasks. **Keep both formats** only updates older names.
2. **Review.** Compare before and after. Choose which duplicate value to keep, or leave the line alone. Check each note you want. **Also match new tasks** changes Planner’s fallback and, where applicable, `completed` to `completion`. Custom date keys require manual review. [Existing fields take precedence.](TASK-METADATA.md#how-planner-chooses-a-format)
3. **Confirm.** Check the list, then **Back up and apply**. Planner verifies all selected backups before the first write. Each note is guarded separately. If interrupted, earlier changes can remain.
4. **Verify.** Planner rereads changes and scans again. Review anything still flagged. Checks cover supported tasks in eligible Markdown notes, not excluded folders, ignored notes, fenced examples or every possible syntax. **Open source** leaves the wizard; rescan after editing.

## Restore a note

Reopen **Compatibility center → Restore a backup**. Select matching notes or previous defaults, review and choose **Back up and restore**. Automatic restore requires the original path and exact converted text. It saves a safety copy first. Board undo is separate.

Backups contain full notes in plain-text JSON under `<vault config>/plugins/task-planner/migration-backups/` and may sync. Keep them outside the plugin folder before uninstalling. For changed or moved notes, compare the decoded `before` text with the current note and merge manually. Never paste the JSON over a note.

## Downgrade

Reinstalling 2.2.2 does not undo edits and may miss newer fields. Restore eligible conversions before removing the preview. Reconcile later edits against your pre-upgrade copy, then test with matching plugin settings before resuming sync.

[Field and command reference](TASK-METADATA.md) · [Verification scope](ARCHITECTURE.md#interoperability-checks) · [README](../README.md)
