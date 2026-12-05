import { STATIC_GUIDE_ROOT } from "./static-guides.ts";

const guide = (label: string, slug: string, description: string) => ({
  label,
  href: `${STATIC_GUIDE_ROOT}/${slug}`,
  description,
});

export const videoAskPreview = {
  sidebar: {
    title: "Written guides",
    text: "Each guide merges several videos into one page; every claim links to its source video.",
    links: [
      guide("Making money fast", "money", "Early-game income routes"),
      guide("Missables, chapters 1–3", "missables", "Things you can't come back for"),
      guide("Free and hidden cars", "cars", "Where to find them"),
      guide("Hidden events that raise stats", "stats", "Permanent stat boosts"),
      guide("Unique weapons", "weapons", "Mission-only pickups"),
    ],
  },
  source: { type: "static", url: "/data/video-ask/gta6.json" },
  map: { type: "static", url: "/data/maps/gta6/map.json" },
} as const;
