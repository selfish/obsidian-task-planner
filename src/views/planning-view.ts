import { Root } from "react-dom/client";

import { ItemView, Menu, Platform, TFile, WorkspaceLeaf } from "obsidian";

import { TaskIndex } from "../core";
import { TaskPlannerSettings } from "../settings";
import { Logger } from "../types";
import { TodoReportView } from "./task-report-view";
import { mountPlanningComponent } from "../ui/planning-component";

export interface PlanningViewDeps {
  logger: Logger;
  taskIndex: TaskIndex<TFile>;
  onQuickAdd?: () => void;
  onReviewMetadata?: () => void;
  onResolve?: (files: ReadonlySet<TFile>, automatic: boolean) => void;
}

export class PlanningView extends ItemView {
  static viewType = "task-planner.planning";
  private contentView: HTMLDivElement;
  private root?: Root;

  constructor(
    private deps: PlanningViewDeps,
    private settings: TaskPlannerSettings,
    leaf: WorkspaceLeaf
  ) {
    super(leaf);
    this.contentView = this.containerEl.getElementsByClassName("view-content")[0] as HTMLDivElement;
  }

  getViewType(): string {
    return PlanningView.viewType;
  }

  getDisplayText(): string {
    return "Planning";
  }

  getIcon(): string {
    return "calendar-glyph";
  }

  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    const review = this.deps.onReviewMetadata;
    if (review && source === "more-options") menu.addItem((item) => item.setTitle("Compatibility center").setIcon("list-checks").onClick(review));
  }

  onOpen(): Promise<void> {
    this.render();
    return Promise.resolve();
  }

  onShow(): void {
    this.render();
  }

  onClose(): Promise<void> {
    this.root?.unmount();
    this.root = undefined;
    return Promise.resolve();
  }

  render(): void {
    this.deps.logger.info("Rendering planning view");
    this.root = mountPlanningComponent(
      this.contentView,
      {
        deps: this.deps,
        settings: this.settings,
        app: this.app,
        onRefresh: () => this.render(),
        onOpenReport: () => {
          void this.openReport();
        },
        onQuickAdd: this.deps.onQuickAdd,
      },
      this.root
    );
  }

  private async openReport(): Promise<void> {
    const leaf = this.app.workspace.getLeaf(Platform.isMobile ? false : "tab");
    try {
      await leaf.setViewState({ type: TodoReportView.viewType });
    } catch (err) {
      this.deps.logger.error(`Failed to open report view: ${err}`);
    }
  }
}
