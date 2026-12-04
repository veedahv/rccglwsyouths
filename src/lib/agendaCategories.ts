import { PALETTES, screenOf, type IconKind } from "@/lib/eventScreen";
import type { AgendaCategory, AgendaItem, ChurchEvent, ScreenIconSet, ScreenPalette, ScreenView } from "@/types";

/**
 * What each kind of agenda item looks like on the big screen, and which extra fields it offers
 * in the editor. Add a kind here (and to AgendaCategory) and it shows up everywhere.
 */
export interface CategoryDef {
  label: string;
  icons: IconKind[]; // the icons behind it while it is on, in the event's own colours
  titleLabel?: string; // set only when the kind has its own title (the word)
  titlePlaceholder?: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  descriptionRows: number;
}

export const AGENDA_CATEGORIES: Record<AgendaCategory, CategoryDef> = {
  prayer: {
    label: "Prayer",
    icons: ["cross", "flame", "heart", "star", "book"],
    descriptionLabel: "Prayer point (optional)",
    descriptionPlaceholder: "e.g. Thank God for bringing us together",
    descriptionRows: 2,
  },
  worship: {
    label: "Praise & worship",
    icons: ["note", "flame", "star", "cross", "heart", "spark"],
    descriptionLabel: "Song or line on screen (optional)",
    descriptionPlaceholder: "e.g. Holy, holy, holy",
    descriptionRows: 2,
  },
  praise: {
    label: "Praise",
    icons: ["note", "mic", "star", "balloon", "spark"],
    descriptionLabel: "Song or line on screen (optional)",
    descriptionPlaceholder: "e.g. The song or artist for karaoke",
    descriptionRows: 2,
  },
  games: {
    label: "Games",
    icons: ["ball", "trophy", "whistle", "stopwatch", "medal", "cone", "flag"],
    descriptionLabel: "Game or instructions (optional)",
    descriptionPlaceholder: "e.g. Teams of five, first to finish wins",
    descriptionRows: 3,
  },
  word: {
    label: "Word / message",
    icons: ["book", "bulb", "cross", "star", "globe"],
    titleLabel: "Message title",
    titlePlaceholder: "e.g. Walking in Love",
    descriptionLabel: "Text (scripture or key line)",
    descriptionPlaceholder: "e.g. 1 John 4:7. Beloved, let us love one another…",
    descriptionRows: 4,
  },
  talkshow: {
    label: "Talk show",
    icons: ["mic", "bubble", "people", "bulb", "spark", "star"],
    descriptionLabel: "About this talk show",
    descriptionPlaceholder: "What it is about, the topic, who is on…",
    descriptionRows: 4,
  },
};

export const AGENDA_CATEGORY_ORDER: AgendaCategory[] = ["prayer", "worship", "praise", "games", "word", "talkshow"];

export function categoryOf(item: AgendaItem | undefined): CategoryDef | undefined {
  return item?.category ? AGENDA_CATEGORIES[item.category] : undefined;
}

/** The item the screen is on, when it is on the item view and one is marked as on now. */
export function nowItemOf(event: ChurchEvent): AgendaItem | undefined {
  const screen = screenOf(event);
  return screen.view === "item" ? event.agenda?.[screen.nowIndex ?? -1] : undefined;
}

/**
 * What the big screen is actually showing: the cover, the agenda, or an item. The item view
 * falls back to the cover until an item is marked as on now, so the projector never shows an
 * empty page. The event's colours always stay; an item with a category swaps the faded icons for
 * its own, drawn stronger (`strong`) so they stand out from the general ones.
 */
export function screenLook(event: ChurchEvent): {
  view: ScreenView;
  item?: AgendaItem;
  palette: ScreenPalette;
  sets?: ScreenIconSet[];
  kinds?: IconKind[];
  strong: boolean;
  dark: boolean;
} {
  const screen = screenOf(event);
  const item = nowItemOf(event);
  const view: ScreenView = screen.view === "item" && !item ? "cover" : screen.view;
  const cat = view === "item" ? categoryOf(item) : undefined;
  const palette = screen.palette;
  return { view, item, palette, ...(cat ? { kinds: cat.icons } : { sets: screen.icons }), strong: !!cat, dark: PALETTES[palette].dark };
}
