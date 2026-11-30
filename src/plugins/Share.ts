import { Share2 } from "lucide";
import Plugin from "../core/Plugin";
import { MenuVan } from "@touchgrass/framework";
import { VerseRef } from "src/models/VerseRef";

/**
 * Adds contextual sharing actions for the currently selected verse.
 *
 * The plugin registers one verse action that opens a menu of external Bible-site
 * links and a clipboard option containing the verse text, reference, and default
 * translation.
 *
 * @remarks
 * URLs are supplied by `VerseRef`; the action does not upload verse content to
 * a sharing service. Clipboard availability and popup handling are provided by
 * the host browser/runtime.
 *
 * @see VerseRef
 */
export default class SharePlugin extends Plugin {
  async onload() {
    this.addVerseAction({
      id: "share-verse",
      name: "Share Verse",
      description: "Copy a link to this verse to your clipboard.",
      icon: Share2,
      onTrigger: verseInfo => {
        const menu = new MenuVan();
        const verse = verseInfo.verse;
        [
          { name: "YouVersion", url: verse.YouVersionURL },
          { name: "Blue Letter Bible", url: verse.blbURL },
          { name: "Bible Gateway", url: verse.gatewayURL },
        ].forEach(link =>
          menu.addItem({
            title: `Open in ${link.name}`,
            onClick: () => window.open(link.url, "_blank"),
          }),
        );
        menu.addItem({
          title: "Copy verse text to clipboard",
          onClick: () => {
            navigator.clipboard.writeText(
              `${verse.text(VerseRef.defaultTranslation)} (${verse.toString()} ${VerseRef.defaultTranslation})`,
            );
          },
        });
        menu.showAtMouseEvent(verseInfo.event);
      },
    });
  }
}
