export const STATIC_GUIDE_ROOT = "/guides/gta6";
export const STATIC_GUIDE_SLUGS = ["money", "missables", "cars", "stats", "weapons"] as const;
export const STATIC_GUIDE_PATHS = [
  `${STATIC_GUIDE_ROOT}/`,
  ...STATIC_GUIDE_SLUGS.map(slug => `${STATIC_GUIDE_ROOT}/${slug}`),
];
