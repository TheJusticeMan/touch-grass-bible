import {
  Command,
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  GestureCommand,
  gesturehandler,
  mergeReactive,
  Offset,
  reactive,
  renderIcon,
  stateMapping,
  van,
} from "@touchgrass/framework";
import { Terminal } from "lucide";
import Plugin from "src/core/Plugin";
import { GestureAddCommandsCategoryID } from "../categoryIDs";
import "./GestureCommands.css";

const { button } = van.tags;

type GestureCommandsSettings = {
  commandGestures: GestureCommand[];
};

const defaultSettings: GestureCommandsSettings = {
  commandGestures: [],
};

/**
 * Adds a floating palette button and gesture-to-command configuration flow.
 *
 * The plugin loads saved gesture definitions, creates a `GestureHandler` for the
 * floating button, and registers the hidden Add Gesture category. Unrecognized
 * strokes are retained in `lastLine` so the user can associate the captured path
 * with a command and save the resulting settings.
 *
 * @remarks
 * A recognized stroke is matched against the stored command ID; the current
 * match callback warns when the ID is missing rather than invoking a command.
 *
 * @see AddGesture
 * @see GestureHandler
 */
export default class GesturePlugin extends Plugin {
  settings = reactive(defaultSettings);
  lastLine: Offset[] = [];
  async onload(): Promise<void> {
    mergeReactive(this.settings, await this.loadSettings(defaultSettings));
    this.reactiveThrottleSaveSettings(this.settings);

    const el = button(
      {
        onclick: () => this.app.commandPalette.open({ topCategory: "" }),
        ...gesturehandler(
          this.settings.commandGestures.val,
          line => {
            this.lastLine = line;
            this.app.commandPalette.open({ topCategory: GestureAddCommandsCategoryID });
          },
          ({ id }) => {
            const matched = this.settings.commandGestures.val.find(gesture => gesture.id === id);
            if (!matched) {
              this.app.console.warn(`Gesture command with id "${id}" not found.`);
            }
          },
          "gesture-button",
        ),
      },
      renderIcon(Terminal),
    );

    van.add(this.app.contentEl, el);
    this.registerPalette(GestureAddCommandsCategoryID, ({ state }) => new AddGesture(state, this), true);
  }
}

/**
 * Hidden palette category that saves the latest captured stroke for a command.
 *
 * It reads executable commands from the shared command registry and uses their
 * name, description, and ID for search. Selecting a row stores the captured
 * points rounded to two decimals, persists the plugin settings, and closes the
 * palette.
 *
 * @remarks
 * This category uses `GesturePlugin.lastLine`; it does not capture gestures on
 * its own. If no stroke has been captured, it shows a non-selectable hint.
 *
 * @see GesturePlugin
 * @see GestureCommand
 */
class AddGesture extends CommandCategory<Command> {
  allItems = this.plugin.app.commandPalette.commands.commands;
  criteria: Array<(item: Command) => string> = [
    command => command.name,
    command => command.description,
    command => command.id,
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: GesturePlugin,
  ) {
    super(state, "Add Gesture", "Add a new gesture command");
    this.extras = van.derive(() => {
      if (this.plugin.lastLine.length === 0) {
        return [{ title: "No gesture captured", description: "Draw a gesture over the button first." }];
      }
      return [];
    });
  }

  renderItem(command: Command): CommandItem {
    return {
      title: `Add Gesture for: ${command.name}`,
      description: command.description,
      click: () => {
        this.plugin.settings.commandGestures.val = [
          ...this.plugin.settings.commandGestures.val,
          {
            id: command.id,
            name: command.name,
            gesturePath: JSON.stringify(
              this.plugin.lastLine.map(p => [Number(p.x.toFixed(2)), Number(p.y.toFixed(2))]),
            ),
          },
        ];
        return true;
      },
    };
  }
}
