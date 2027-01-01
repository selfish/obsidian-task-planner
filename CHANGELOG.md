# Changelog

All notable changes to Task Planner are documented here. The project follows [Semantic Versioning](https://semver.org/) and keeps breaking removals for explicitly planned major releases.

## [Unreleased]

## [3.0.1] - 2027-01-01

### Fixed

- Use Obsidian’s native element helper in onboarding and the Compatibility center. No changes to task formatting, settings, or vault data.

## [3.0.0] - 2027-01-01

### Read before upgrading from 2.2.2

**No migration is required. Ordinary edits can change the Markdown other tools read.** Update Planner and Tasks in either order. For plain text, choose Dataview in both plugins. See the [upgrade guide](docs/UPGRADE.md) and [metadata reference](docs/TASK-METADATA.md).

### Potentially breaking changes

- Recognized Tasks emoji now affect planning, display and reports even in untouched notes. Low priority sorts below tasks with no priority. Highest still accepts `critical`, but the menu, `@critical`, `@highest` and copied top priorities can now produce `highest` or `🔺`.
- New inline completion dates default to `completion` instead of `completed` when no preference was saved. Cancellation writes `cancelled` or `❌`. Planner's editor status commands now manage dates too. Reopening clears the status date. [Check queries and scripts](docs/UPGRADE.md#queries-and-scripts).
- Repeated shared fields can block board and status edits. The due-date picker warns before replacing or removing duplicate due dates. Other conflicts need manual review.

### Added

- Read Tasks emoji and Dataview-style fields together. Choose the fallback for new fields in **New task metadata**. Neither plugin is required. Tasks still owns recurrence execution. Desktop Obsidian minimum remains 1.13.4.
- First run now has a working demo instead of slides. Sample tasks are opt-in and never appended to an existing note.
- The board flags conflicting fields automatically. Closing the guide leaves **Resolve conflict** visible until the issue clears. Only the affected cards pause. Repair duplicates without converting other fields or changing preferences. Older names and mixed formats are advisory.
- **Open compatibility center** asks which format Tasks uses rather than guessing from your notes. It shows older fields and conflicts, and requires separate acknowledgment before switching away from the format you reported. Select each note and optionally update defaults. Verified plain-text backups may sync. [Restore](docs/UPGRADE.md#restore-a-note) requires unchanged converted text at the original path. Earlier writes can remain after an interruption.

## [2.2.2] - 2026-10-10

### Security

- Bound excluded-folder normalization work so malformed saved preferences cannot stall task indexing; preserve folder matching, settings, and Markdown contents.

## [2.2.1] - 2026-10-10

### Fixed

- Keep Ctrl/Cmd+Z in search fields and other editors from undoing task operations; preserve board undo outside text editing.
- Keep notes with identical names in different folders in separate groups, including group drag-and-drop.
- Restore the empty-horizon preference after leaving ignored-only mode, without persisting the temporary view override.
- Sort a copy of incoming task arrays so one view cannot reorder another view's data.
- Release Today Focus and completed-task report subscriptions when their views close, and reuse each view's React root during refreshes.
- Show every completed or canceled task in the report, with explicit sections for missing and future completion dates instead of treating due dates as completion dates.
- Refresh Today Focus at local midnight and after wake/focus so its Today, Overdue, and Done Today sections cannot remain on the previous date.
- Refresh the planning board's date horizons and completed-today count, and the report's completion periods, at local midnight and after wake/focus without editing notes or resetting view filters.

### Security

- Refresh compatible development-toolchain `brace-expansion` and `fast-uri` patches, and override the Obsidian npm package's pinned Moment dependency to 2.31.0. This changes the npm validation tree, not Obsidian's host-provided Moment or the shipped plugin assets.

### Performance

- Rebuild the task index's combined array in a single linear pass rather than repeatedly copying earlier files' tasks.
- Subscribe to filename metadata changes only for visible file references; grouped cards share their group header's listener.

## [2.2.0] - 2026-09-18

### Added

- Maximum horizons per column: choose a stacking limit or preserve the automatic layout, without hiding horizons or changing Today.

### Changed

- Settings now use one flat, searchable page with Obsidian's native groups, typed controls and editable lists. Removed nested Essential/Advanced pages and the legacy settings renderer.
- Requires **Obsidian 1.13.4 or newer**, the first public 1.13 desktop release. Existing preferences and custom lists are preserved; 2.1.0 remains the compatible release for older hosts.
- Custom horizons, shortcuts and excluded folders use validated draft editors with explicit Save and Cancel.
- Keep the compact weekday selector: all seven days in one button row, ordered by your chosen start of week.

### Fixed

- Expose every active preference, including previously inaccessible undo-history and notification options.
- Apply indexing-related preference changes immediately, and restore preferences if saving fails.
- Respect the configured selected-task field when expanding `@selected`; correct its settings help.

## [2.1.0] - 2026-09-17

### Added

- Choose or edit task due dates directly in notes using the native `@date` suggestion or **Set task due date** command. Supports configured field names, remove/cancel, ordinary editor undo, and protection against stale picker writes.
- Documented how to expand multiple shortcuts on the current task without pressing Enter.

### Security

- Replaced the WebdriverIO test runner with a direct Obsidian Launcher and Chrome DevTools Protocol harness, removing the vulnerable `deepmerge-ts` and `extract-zip` development paths and the unused Chromedriver download.

### Fixed

- Restored recorded completion dates exactly when undoing or redoing status changes.
- Preserved blank lines and CRLF endings when Quick Add inserts a task, without adding a blank first line to a new inbox.
- Preserved field-shaped Markdown link and image labels during metadata and tag edits.
- Preserved hashtags inside bare email addresses with dotted domains and metadata-shaped text inside bare URLs during tag edits.
- Preserved Markdown link destinations that resemble parenthesized Dataview fields during metadata edits.
- Preserved hashtags inside HTML tags, comments, and other angle-bracket contexts during tag parsing and removal.
- Preserved escaped Dataview attributes and `@` shortcuts as literal task text during metadata parsing and edits.
- Preserved enabled `@` shortcuts inside bare email addresses with dotted domains during metadata parsing and edits.
- Preserved angle-bracket links and HTML containing field-like text during metadata parsing and edits.
- Preserved escaped literal hashtags when reading or removing task tags.
- Preserved URL fragments that resemble hashtags when reading or removing task tags.
- Kept the task index accurate when notes move into or out of ignored folders, including during the initial vault scan, without hiding similarly named sibling folders.
- Restored the native horizontal scrollbar for overflowing future horizons and made the scroll region keyboard-focusable.

## [2.0.6] - 2026-08-01

### Added

- Added a real Obsidian product screenshot above the fold and a social-preview crop based on the same synthetic planning scene.

### Changed

- Kept planning controls pinned to the right on wide boards while allowing search to consume the available row on narrow boards.
- Reworked the README and release metadata around the concrete workflow of planning Markdown tasks that remain in their source notes.
- Updated contributor guidance for the Node.js 22 development baseline and real-Obsidian test command.

### Security

- Updated every `brace-expansion` lockfile entry to its fixed compatible backport and removed the temporary development-audit exception ([#124](https://github.com/selfish/obsidian-task-planner/issues/124)).

## [2.0.5] - 2026-08-01

### Fixed

- Removed a redundant V8-only stack-trace call that triggered the final community scanner finding.

## [2.0.4] - 2026-08-01

### Fixed

- Validated persisted settings recursively, isolated loaded settings from mutable defaults, and blocked downgrade writes for future settings schemas.
- Replaced unsafe DOM and runtime patterns identified by the Obsidian community scanner while preserving current and minimum-version settings behavior.

## [2.0.3] - 2026-08-01

### Changed

- Raised the minimum supported Obsidian version to public 1.8.7, where Task Planner's existing vault-local settings APIs are public ([#136](https://github.com/selfish/obsidian-task-planner/issues/136)).

### Fixed

- Reused and unmounted the planning view's React root so repeated refreshes do not leak subscriptions or document listeners.
- Preserved date-like values such as `tomorrow` in unrelated Dataview fields during attribute completion.
- Preserved concurrent edits when adding onboarding examples to an existing note.
- Preserved dollar-sign sequences entered through Quick Add instead of interpreting them as JavaScript replacement tokens.
- Restored the published Obsidian compatibility floor for each existing release so older app versions can still install the newest compatible Task Planner build.
- Preserved `{date}`, `{time}`, and `{datetime}` text entered through Quick Add instead of treating it as part of the configured task template.

## [2.0.2] - 2026-07-30

### Added

- Permanent real-Obsidian CI on the current runtime and declared supported floor, using a synthetic CRLF vault and SHA-256-verified runtime archives ([#122](https://github.com/selfish/obsidian-task-planner/issues/122)).
- Flat scalar parenthesized Dataview field input with targeted edits that resolve fields case-insensitively in source order, update only the last effective duplicate while preserving earlier fields and existing key casing, and leave malformed or nested forms, Tasks emoji text, unknown metadata, inline code, and wiki links untouched ([#107](https://github.com/selfish/obsidian-task-planner/issues/107)).
- Tasks and Dataview metadata compatibility characterization covering canonical fields, legacy Task Planner aliases, unsupported forms, and current lossy rewrite behavior ([#108](https://github.com/selfish/obsidian-task-planner/pull/108)).
- Private-first vulnerability reporting guidance and a documented security support policy.
- A CI dependency audit that fails on high or critical known vulnerabilities, except for the documented, expiring development-only `brace-expansion` exception tracked in [#124](https://github.com/selfish/obsidian-task-planner/issues/124); the production dependency audit remains clean.

### Changed

- Raised the minimum supported Obsidian version to the public 1.4.10 release, which provides the public input-suggest API used by Task Planner ([#123](https://github.com/selfish/obsidian-task-planner/issues/123)).
- Replaced the direct `eslint-plugin-react` development dependency with the maintained `@eslint-react/eslint-plugin` alternative while preserving the existing lint baseline.
- Updated vulnerable development and build dependencies without changing generated plugin assets.
- Pinned third-party GitHub Actions to immutable commit SHAs and migrated Codecov test-result uploads to the supported unified action.

### Fixed

- Made task, follow-up, and Quick Add writes atomic so stale task positions cannot overwrite concurrent vault edits ([#120](https://github.com/selfish/obsidian-task-planner/issues/120)).

## Historical releases

Detailed notes and source comparisons for releases before this changelog are available on the [GitHub Releases](https://github.com/selfish/obsidian-task-planner/releases) page. This file intentionally does not invent retroactive release details.

- [2.0.1](https://github.com/selfish/obsidian-task-planner/releases/tag/2.0.1)
- [2.0.0](https://github.com/selfish/obsidian-task-planner/releases/tag/2.0.0)
- [1.5.0](https://github.com/selfish/obsidian-task-planner/releases/tag/1.5.0)
