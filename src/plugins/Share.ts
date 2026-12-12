import { menu } from "@touchgrass/framework";
import { Share2 } from "lucide";
import Plugin from "../core/Plugin";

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
        const verse = verseInfo.verse;
        const translation = this.app.translationState.val;
        menu(verseInfo.event.currentTarget as HTMLElement, [
          ...[
            { name: "YouVersion", url: verse.YouVersionURL },
            { name: "Blue Letter Bible", url: verse.blbURL },
            { name: "Bible Gateway", url: verse.getGatewayURL(translation) },
          ].map(link => ({
            label: `Open in ${link.name}`,
            action: () => window.open(link.url, "_blank"),
          })),
          {
            label: "Copy verse text to clipboard",
            action: () => {
              navigator.clipboard.writeText(
                `${this.app.translationManager.getVerseText(verse, translation) ?? ""} (${verse.toString()} ${translation})`,
              );
            },
          },
        ]);
      },
    });
  }
}
