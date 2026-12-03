export const GTA6_GUIDE_ROOT = "/guides/gta6";
export const GTA6_GUIDE_SLUGS = ["money", "missables", "cars", "stats", "weapons"] as const;
export const GTA6_GUIDE_PATHS = [
  `${GTA6_GUIDE_ROOT}/`,
  ...GTA6_GUIDE_SLUGS.map(slug => `${GTA6_GUIDE_ROOT}/${slug}`),
];
