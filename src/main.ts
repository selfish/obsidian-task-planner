/**
 * Task Planner for Obsidian
 * Copyright (C) 2026 Selfish
 *
 * Based on "Proletarian Wizard" by cfe84 and contributors
 * Original project: https://github.com/cfe84/obsidian-pw
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 2 of the License, or
 * (at your option) any later version.
 *
 * See LICENSE file for full license text.
 */

import { App, Notice, Platform, Plugin, PluginManifest, TFile } from "obsidian";

import { CompleteLineCommand, OpenPlanningCommand, OpenReportCommand, QuickAddCommand, ToggleOngoingTaskCommand, ToggleTaskCommand } from "./commands";
import { FileTaskParser, FolderTaskParser, StatusOperations, TaskIndex } from "./core";
import { createAutoConvertExtension } from "./editor";
import { isTaskLine } from "./editor/due-date-edit";
import { DueDateSuggest } from "./editor/due-date-suggest";
import { ConsoleLogger, LogLevel, ObsidianFile, saveSettingsWithRetry, showErrorNotice, showInfoNotice } from "./lib";
import { same, type Defaults } from "./lib/migration-session";
import { DEFAULT_SETTINGS, parseTaskPlannerSettings, TaskPlannerSettings, TaskPlannerSettingsTab } from "./settings";
import { Logger } from "./types";
import { DueDateEditor } from "./ui/due-date-modal";
import { OnboardingModal } from "./ui/onboarding-modal";
import { QuickAddModal } from "./ui/quick-add-modal";
import { TaskMigrationModal } from "./ui/task-migration-modal";
import { PlanningView, TodoListView, TodoReportView } from "./views";

export default class TaskPlannerPlugin extends Plugin {
  logger: Logger = new ConsoleLogger(LogLevel.ERROR);
  settings!: TaskPlannerSettings;
  fileTaskParser!: FileTaskParser<TFile>;
  folderTaskParser!: FolderTaskParser<TFile>;
  taskIndex!: TaskIndex<TFile>;
  private wizard?: TaskMigrationModal;
  private upgradeNotice?: Notice;
  private onboarding?: OnboardingModal;
  private settingsWritesBlockedForDowngrade = false;
  private hasWarnedAboutBlockedSettingsWrite = false;

  constructor(app: App, manifest: PluginManifest) {
    super(app, manifest);
  }

  async onload(): Promise<void> {
    this.logger.info("Loading Task Planner");
    await this.loadSettings();

    this.fileTaskParser = new FileTaskParser(this.settings);
    this.folderTaskParser = new FolderTaskParser({
      fileTaskParser: this.fileTaskParser,
      logger: this.logger,
    });
    this.taskIndex = new TaskIndex(
      {
        fileTaskParser: this.fileTaskParser,
        folderTaskParser: this.folderTaskParser,
        logger: this.logger,
      },
      this.settings
    );

    const openPlanningCommand = new OpenPlanningCommand(this.app.workspace);
    const openReportCommand = new OpenReportCommand(this.app.workspace);
    const quickAddCommand = new QuickAddCommand(() => this.openQuickAddModal());
    const statusOperations = new StatusOperations(this.settings);

    this.addCommand({
      id: "review-task-metadata",
      name: "Open compatibility center",
      callback: () => this.reviewMetadata(),
    });
    this.addCommand(new ToggleTaskCommand(statusOperations));
    this.addCommand(new CompleteLineCommand(statusOperations));
    const dueDateEditor = new DueDateEditor(this.app, () => this.settings);
    this.registerEditorExtension(dueDateEditor.historyExtension);
    this.register(() => dueDateEditor.close());
    this.registerEditorSuggest(new DueDateSuggest(this.app, () => this.settings, dueDateEditor));
    this.addCommand({
      id: "set-task-due-date",
      name: "Set task due date",
      editorCheckCallback: (checking, editor, context) => {
        if (!context.file || !isTaskLine(editor.getValue(), editor.getCursor().line)) return false;
        if (!checking) dueDateEditor.open(editor, context.file);
        return true;
      },
    });
    this.addCommand(new ToggleOngoingTaskCommand(statusOperations));
    this.addCommand(openPlanningCommand);
    this.addCommand(openReportCommand);
    this.addCommand(quickAddCommand);
    this.addSettingTab(new TaskPlannerSettingsTab(this.app, this));

    this.addRibbonIcon("calendar-glyph", "Open planning", () => {
      openPlanningCommand.callback();
    });

    this.registerViews();
    this.registerEvents();
    this.registerEditorExtension(createAutoConvertExtension(() => this.settings));
    this.registerUriHandler();

    this.app.workspace.onLayoutReady(async () => {
      this.loadFiles();

      // Show onboarding modal for first-time users
      if (!this.settings.hasSeenOnboarding) {
        this.showOnboardingModal();
      } else if (!this.settingsWritesBlockedForDowngrade && this.settings.completedDateAttribute === "completed") {
        this.offerCompatibilityCheck();
      }

      // Warn about native menus (icons won't show in context menus)
      this.checkNativeMenusSetting();

      if (this.app.workspace.getLeavesOfType(TodoListView.viewType).length) {
        return;
      }

      if (!Platform.isMobile) {
        try {
          await this.app.workspace.getRightLeaf(false)?.setViewState({
            type: TodoListView.viewType,
          });
        } catch (err) {
          this.logger.error(`Failed to set view state: ${err}`);
        }
      }
    });

    this.logger.info("Task Planner loaded");
  }

  private registerViews(): void {
    this.registerView(TodoListView.viewType, (leaf) => {
      const view = new TodoListView(leaf, { logger: this.logger }, this.taskIndex, this.settings);
      view.render();
      return view;
    });

    this.registerView(PlanningView.viewType, (leaf) => {
      const view = new PlanningView(
        {
          logger: this.logger,
          taskIndex: this.taskIndex,
          onQuickAdd: () => this.openQuickAddModal(),
          onReviewMetadata: () => this.reviewMetadata(),
        },
        this.settings,
        leaf
      );
      return view;
    });

    this.registerView(TodoReportView.viewType, (leaf) => {
      const view = new TodoReportView(
        leaf,
        {
          logger: this.logger,
          taskIndex: this.taskIndex,
          settings: this.settings,
          app: this.app,
        },
        this.settings
      );
      view.render();
      return view;
    });
  }

  private registerEvents(): void {
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          void this.taskIndex.fileUpdated(new ObsidianFile(this.app, file));
        }
      })
    );

    // Note: 'create' event fires for every existing file during initial load.
    // Skip processing until workspace is ready to avoid blocking startup.
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (!this.app.workspace.layoutReady) return;
        if (file instanceof TFile && file.extension === "md") {
          void this.taskIndex.fileCreated(new ObsidianFile(this.app, file));
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          void this.taskIndex.fileDeleted(new ObsidianFile(this.app, file));
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile && file.extension === "md") {
          void this.taskIndex.fileRenamed(oldPath, new ObsidianFile(this.app, file));
        }
      })
    );

    // Listen to metadata cache changes (e.g., frontmatter updates)
    // This ensures shouldIgnore() reflects the latest frontmatter values
    this.registerEvent(
      this.app.metadataCache.on("changed", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          void this.taskIndex.fileUpdated(new ObsidianFile(this.app, file));
        }
      })
    );
  }

  private loadFiles(): void {
    window.setTimeout(() => {
      const files = this.app.vault.getMarkdownFiles().map((file) => new ObsidianFile(this.app, file));
      void this.taskIndex.filesLoaded(files);
    }, 50);
  }

  private registerUriHandler(): void {
    this.registerObsidianProtocolHandler("task-planner-quick-add", () => {
      this.openQuickAddModal();
    });

    this.registerObsidianProtocolHandler("task-planner-planning", () => {
      void this.openPlanningView();
    });
  }

  async openPlanningView(): Promise<void> {
    const existingLeaves = this.app.workspace.getLeavesOfType(PlanningView.viewType);
    if (existingLeaves.length > 0) {
      // Focus existing planning view
      await this.app.workspace.revealLeaf(existingLeaves[0]);
      return;
    }

    // Open new planning view in a tab
    try {
      const leaf = this.app.workspace.getLeaf(Platform.isMobile ? false : "tab");
      await leaf.setViewState({ type: PlanningView.viewType });
      await this.app.workspace.revealLeaf(leaf);
    } catch (err) {
      this.logger.error(`Failed to open planning view: ${err}`);
    }
  }

  openQuickAddModal(): void {
    const modal = new QuickAddModal(this.app, this.settings);
    modal.setOnTaskCreated(() => {
      this.refreshPlanningViews();
    });
    modal.open();
  }

  private showOnboardingModal(): void {
    this.onboarding = new OnboardingModal(
      this.app,
      this.settings,
      (action) => {
        this.settings.hasSeenOnboarding = true;
        void this.saveSettings()
          .catch(() => {
            this.settings.hasSeenOnboarding = false;
          })
          .finally(() => {
            if (!this.onboarding) return;
            if (action === "board") void this.openPlanningView();
            if (action === "review") this.reviewMetadata();
          });
      },
      this.manifest.name
    );
    this.onboarding.open();
  }

  private offerCompatibilityCheck(): void {
    const key = "task-planner:v3-compatibility";
    if (this.app.loadLocalStorage(key)) return;
    const message = createFragment();
    const box = message.createDiv({ cls: "tp-upgrade" });
    box.createEl("strong", { text: `${this.manifest.name} 3` });
    box.createDiv({ text: "Tasks may miss dates stored under “completed”. Review your setup now or later from the board menu. No automatic conversion." });
    const actions = box.createDiv();
    actions.createEl("button", { text: "Check compatibility" }).onclick = () => this.reviewMetadata();
    actions.createEl("button", { text: "Not now" }).onclick = () => this.upgradeNotice?.hide();
    this.upgradeNotice = new Notice(message, 20000);
    this.app.saveLocalStorage(key, true);
  }
  reviewMetadata(): void {
    this.upgradeNotice?.hide();
    if (this.settingsWritesBlockedForDowngrade || !this.manifest.dir) {
      showErrorNotice("Cannot migrate with newer settings or an unknown plugin folder.");
      return;
    }
    if (this.wizard?.containerEl.isConnected) return;
    const dialog: TaskMigrationModal = new TaskMigrationModal(this.app, this.settings, this.manifest.dir, (from, to) => this.changeDefaults(dialog, from, to));
    this.wizard = dialog;
    dialog.open();
  }

  private async changeDefaults(dialog: TaskMigrationModal, from: Defaults, to: Defaults): Promise<void> {
    const raw: unknown = await this.loadData();
    const current = parseTaskPlannerSettings(raw);
    if (this.wizard !== dialog || !dialog.containerEl.isConnected || this.settingsWritesBlockedForDowngrade || current.version > DEFAULT_SETTINGS.version || !same(this.settings, from) || !same(current, from) || (raw != null && (typeof raw !== "object" || Array.isArray(raw))))
      throw new Error("Settings changed");
    // Change only the two approved keys. Don't serialize normalized defaults over
    // unknown or legacy configuration in a vault upgraded from an older release.
    await this.saveData({ ...((raw ?? {}) as object), ...to });
    const stored: unknown = await this.loadData();
    if (!stored || typeof stored !== "object" || !same(stored as Defaults, to) || !same(this.settings, from)) throw new Error("Unverified defaults");
    Object.assign(this.settings, to);
    this.refreshPlanningViews();
  }

  private checkNativeMenusSetting(): void {
    if (this.settings.hasDismissedNativeMenusWarning) return;

    // Check if native menus are enabled (Obsidian internal config)
    const vaultConfig = this.app.vault as { getConfig?: (key: string) => unknown };
    if (typeof vaultConfig.getConfig !== "function") return;

    const nativeMenus = vaultConfig.getConfig("nativeMenus");
    if (nativeMenus) {
      showInfoNotice(
        "Task Planner: For the best experience with context menu icons, disable 'Native menus' in Settings → Appearance.",
        0 // Stay until dismissed
      );
      // Mark as dismissed so we don't show again
      this.settings.hasDismissedNativeMenusWarning = true;
      void this.saveSettings();
    }
  }

  onunload(): void {
    this.upgradeNotice?.hide();
    this.wizard?.close();
    this.wizard = undefined;
    this.onboarding?.close();
    this.onboarding = undefined;
  }

  async loadSettings(): Promise<void> {
    const loaded: unknown = await this.loadData();
    this.settings = parseTaskPlannerSettings(loaded);
    this.settingsWritesBlockedForDowngrade = this.settings.version > DEFAULT_SETTINGS.version;
    this.hasWarnedAboutBlockedSettingsWrite = false;
  }

  async saveSettings(): Promise<void> {
    if (this.settingsWritesBlockedForDowngrade) {
      if (!this.hasWarnedAboutBlockedSettingsWrite) {
        const message = `Task Planner settings use schema version ${this.settings.version}, newer than this plugin supports (${DEFAULT_SETTINGS.version}). Settings changes will not be saved, protecting newer data.`;
        this.logger.warn(message, {
          loadedVersion: this.settings.version,
          supportedVersion: DEFAULT_SETTINGS.version,
        });
        showInfoNotice(message);
        this.hasWarnedAboutBlockedSettingsWrite = true;
      }
      return;
    }

    try {
      await saveSettingsWithRetry(() => this.saveData(this.settings));
    } catch (error) {
      this.logger.error(error instanceof Error ? error : new Error(String(error)), {
        operation: "saveSettings",
      });
      showErrorNotice("Failed to save settings. Please try again.", "HIGH");
      throw error;
    }
  }

  refreshPlanningViews(): void {
    const leaves = this.app.workspace.getLeavesOfType(PlanningView.viewType);
    for (const leaf of leaves) {
      const view = leaf.view as PlanningView;
      if (view?.render) {
        view.render();
      }
    }
  }
}
