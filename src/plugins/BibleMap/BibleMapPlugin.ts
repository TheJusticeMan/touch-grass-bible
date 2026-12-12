import { Map } from "lucide";
import Plugin from "src/core/Plugin";
import { BIBLE_MAP_VIEW_ID, BibleMapView } from "./BibleMapView";

/**
 * Registers the Bible Map workspace view and its open command.
 *
 * Invoking the command focuses the map when it is already the active view;
 * otherwise the plugin asks the workspace to add a map view. The view factory is
 * registered through the plugin lifecycle so disabling the plugin unregisters it.
 *
 * @see BibleMapView
 */
export default class BibleMapPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(BIBLE_MAP_VIEW_ID, () => new BibleMapView(this));

    this.registerCommand({
      id: "open-bible-map",
      name: "Open Bible Map",
      icon: Map,
      description: "Explore the places and journeys described in Scripture",
      callback: () => this.revealBibleMap(),
    });
  }

  private revealBibleMap(): void {
    const activeView = this.app.workspace.layout.activeView.val;
    if (activeView?.viewTypeId === BIBLE_MAP_VIEW_ID) return void this.app.workspace.layout.focusActiveView();

    this.app.workspace.layout.addViewToPanel(BIBLE_MAP_VIEW_ID);
  }
}
