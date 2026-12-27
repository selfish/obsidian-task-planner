import { App, Modal, normalizePath } from "obsidian";

import { button, check, el, icon } from "./setup-elements";
import { LineParser } from "../core/parsers/line-parser";
import { moment, taskDate } from "../utils/moment";

import type { TaskPlannerSettings } from "../settings/types";

export type StartAction = "board" | "review" | "skip";
const exampleFile = "Task Planner Examples.md";
export class OnboardingModal extends Modal {
  private busy = false;
  private closed = false;
  constructor(
    app: App,
    private settings: TaskPlannerSettings,
    private finish: (action: StartAction) => void,
    private pluginName = "Task Planner"
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle(`Welcome to ${this.pluginName}`);
    const root = this.contentEl;
    root.classList.add("onboarding-modal", "tp-setup");
    el(root, "h2", "", "Plan from your notes");
    el(root, "p", "tp-lead", "Write a checkbox anywhere. Drag its card on the board and the date changes in your note.");
    const demo = el(root, "div", "tp-demo");
    const board = el(demo, "div", "tp-board");
    const lanes = ["Today", "Tomorrow"].map((day) => {
      const lane = el(board, "div", "tp-lane");
      el(lane, "strong", "", day);
      return lane;
    });
    const card = el(lanes[0], "div", "tp-card");
    icon(card, "square");
    el(card, "span", "", "Book the train");
    const source = el(demo, "code");
    source.setAttribute("aria-live", "polite");
    const tools = el(demo, "div", "tp-tools");
    el(tools, "span", "tp-hint", "Demo · no edits");
    let tomorrow = false;
    const move = button(
      tools,
      "",
      () => {
        tomorrow = !tomorrow;
        paint();
      },
      "tp-plain"
    );
    const paint = () => {
      lanes[tomorrow ? 1 : 0].appendChild(card);
      source.textContent = this.task("Book the train", tomorrow ? 1 : 0);
      move.textContent = tomorrow ? "Move back to today" : "Move to tomorrow";
    };
    // The demo handles only its own drag. Files and text from the vault
    // cannot be imported here. The button is the keyboard/touch alternative.
    let dragging = false;
    card.draggable = true;
    card.ondragstart = (event) => {
      dragging = true;
      event.dataTransfer?.setData("application/x-task-planner-demo", "move");
    };
    card.ondragend = () => {
      dragging = false;
    };
    lanes.forEach((lane, index) => {
      lane.ondragover = (event) => {
        if (dragging) event.preventDefault();
      };
      lane.ondrop = (event) => {
        if (!dragging) return;
        event.preventDefault();
        event.stopPropagation();
        dragging = false;
        tomorrow = index === 1;
        paint();
      };
    });
    paint();
    const pairing = el(root, "div", "tp-partner");
    el(pairing, "strong", "", "Pair with Tasks");
    el(pairing, "p", "tp-hint", "Let Tasks handle recurrence and queries. For dates without emoji, choose Dataview fields in both plugins.");
    button(pairing, "Check compatibility", () => this.complete("review"), "tp-plain tp-review-link");
    const opt = check(root, `Create four samples in ${exampleFile}`, false, (yes) => {
      start.textContent = yes ? "Create and open board" : "Open planning board";
    });
    const message = el(root, "div", "tp-error");
    message.setAttribute("role", "alert");
    const footer = el(root, "div", "tp-footer");
    button(footer, "Skip", () => this.complete("skip"), "tp-plain onboarding-secondary-btn");
    const start = button(
      footer,
      "Open planning board",
      () => {
        if (!opt.checked) {
          this.complete("board");
          return;
        }
        if (this.busy || this.closed) return;
        this.busy = true;
        start.disabled = true;
        opt.disabled = true;
        void this.examples().then(
          () => {
            this.busy = false;
            this.complete("board");
          },
          () => {
            this.busy = false;
            start.disabled = false;
            opt.disabled = false;
            message.textContent = `Could not create ${exampleFile}. Check for an existing file or uncheck samples.`;
          }
        );
      },
      "mod-cta"
    );
  }
  onClose(): void {
    this.closed = true;
    this.contentEl.replaceChildren();
  }
  private complete(action: StartAction) {
    if (this.closed || this.busy) return;
    this.closed = true;
    this.close();
    this.finish(action);
  }
  private task(text: string, days: number) {
    const parser = new LineParser(this.settings);
    return parser.updateAttribute(`- [ ] ${text}`, this.settings.dueDateAttribute, taskDate(moment().add(days, "day")));
  }
  private async examples() {
    const path = normalizePath(exampleFile);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error("File already exists");
    const high = new LineParser(this.settings).updateAttribute(this.task("Send the itinerary", 0), "priority", "high");
    await this.app.vault.create(path, ["# Task Planner Examples", "", this.task("Book the train", 0), this.task("Pack a bag", 1), high, "- [ ] Find a café near the station", ""].join("\n"));
  }
}
