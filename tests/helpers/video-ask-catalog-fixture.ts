import type { StaticVideoCatalog } from "../../src/lib/video-ask-static.ts";

const categories = [
  { code: "setup", labels: { en: "Telescope setup", ja: "望遠鏡の準備", "zh-TW": "望遠鏡架設", "zh-CN": "望远镜架设", es: "Montaje del telescopio" } },
  { code: "alignment", labels: { en: "Polar alignment", ja: "極軸合わせ", "zh-TW": "極軸校準", "zh-CN": "极轴校准", es: "Alineación polar" } },
  { code: "lunar", labels: { en: "Lunar photography", ja: "月面撮影", "zh-TW": "月面攝影", "zh-CN": "月面摄影", es: "Fotografía lunar" } },
  { code: "meteors", labels: { en: "Meteor showers", ja: "流星群", "zh-TW": "流星雨", "zh-CN": "流星雨", es: "Lluvias de meteoros" } },
  { code: "stacking", labels: { en: "Image stacking", ja: "画像スタッキング", "zh-TW": "影像疊合", "zh-CN": "图像叠加", es: "Apilado de imágenes" } },
] as const;
const languages = ["en", "ja", "zh", "es"] as const;
const sites = ["Alder Ridge", "Silver Basin", "North Fen", "Birch Point", "Juniper Lake", "Cedar Dunes", "Willow Bluff"];
const equipment = ["Atlas mount", "Kepler refractor", "Meridian tracker", "Orion reflector", "Solstice camera", "Polaris tripod"];
const conditions = ["light haze", "a bright moon", "cold wind", "patchy cloud", "heavy dew", "dark skies"];

export function createSyntheticVideoCatalog({ singleLanguage = false } = {}): StaticVideoCatalog {
  let seed = 169;
  function choose<T>(values: readonly T[]): T {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return values[Math.floor(seed / 2 ** 32 * values.length)];
  }

  const languageCounts: Record<string, number> = {};
  const categoryCounts = categories.map(({ code, labels }) => ({ code, labels, count: 0 }));
  const videos = Array.from({ length: 500 }, (_, index) => {
    const category = categoryCounts[index % categories.length];
    const secondary = choose(categoryCounts);
    const videoCategories = category === secondary ? [category] : [category, secondary];
    for (const entry of videoCategories) entry.count++;
    const lang = singleLanguage ? "en" : languages[index % languages.length];
    const locale = lang === "zh" ? "zh-TW" : lang;
    languageCounts[lang] = (languageCounts[lang] ?? 0) + 1;
    const { labels } = category;
    const id = `astro${String(index).padStart(6, "0")}`;
    const site = choose(sites);
    const gear = choose(equipment);
    const condition = choose(conditions);
    const exposure = 5 + choose([5, 10, 15, 25, 55, 85]);
    const frames = 12 + index % 83;
    const title = `${labels[locale]} · ${site} · ${gear} #${index + 1}`;
    const translated = {
      ja: `${site}で${gear}を使って${labels.ja}を試します。焦点を合わせてから、露光時間${exposure}秒で${frames}枚を撮影します。星像を確認し、手ぶれのあるコマを除外します。`,
      "zh-TW": `在 ${site} 用 ${gear} 示範${labels["zh-TW"]}。對焦後曝光 ${exposure} 秒，拍攝 ${frames} 張。檢查星點，捨棄晃動的畫面，再比較調整前後的結果。`,
      "zh-CN": `在 ${site} 用 ${gear} 演示${labels["zh-CN"]}。对焦后曝光 ${exposure} 秒，拍摄 ${frames} 张。检查星点，丢弃抖动的画面，再比较调整前后的结果。`,
      es: `Practicamos ${labels.es.toLowerCase()} en ${site} con ${gear}. Tras enfocar, tomamos ${frames} imágenes con exposiciones de ${exposure} segundos y descartamos las que muestran vibración.`,
    };
    return {
      id,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      title,
      channel: `${site} Observatory`,
      lang,
      category: category.code,
      categories: videoCategories.map(({ code }) => code),
      views: (500 - index) * 129,
      upload_date: `2026-11-${String(index % 30 + 1).padStart(2, "0")}`,
      duration: 240 + index,
      embeddable: index % 5 !== 0,
      summary: {
        en: `This field session demonstrates ${labels.en.toLowerCase()} at ${site} with the ${gear} under ${condition}. After focusing, capture ${frames} frames at ${exposure} seconds per exposure. Inspect star shapes, discard frames with vibration, and compare the results before and after adjustment.`,
        ...(singleLanguage ? {} : translated),
      },
      search: `${site} ${gear} ${condition} ${category.code} ${secondary.code} exposure focus observing session ${index + 1}`,
      terms: {
        en: "focus tracking exposure calibration",
        ...(singleLanguage ? {} : { ja: "ピント 追尾 露光 補正", "zh-TW": "對焦 追蹤 曝光 校準", es: "enfoque seguimiento exposición calibración" }),
      },
      guides: [{
        href: `/guides/backyard-astronomy/${category.code}`,
        title: singleLanguage ? labels.en : labels,
        t: 30 + index % 60,
        anchor: `observation-${index + 1}`,
      }],
    };
  });

  return {
    format: "video-ask-static/1",
    topic: "backyard-astronomy",
    title: { en: "Backyard astronomy videos", ...(singleLanguage ? {} : { ja: "裏庭の天体観測", "zh-TW": "庭院天文觀測", es: "Astronomía desde el patio" }) },
    generated_at: "2026-12-01T00:00:00Z",
    aliases: singleLanguage ? [["meteor showers", "shooting stars"]] : [
      ["meteor showers", "shooting stars", "流星群", "流星雨", "lluvias de meteoros"],
      ["polar alignment", "極軸合わせ", "極軸校準", "alineación polar"],
      ["image stacking", "画像スタッキング", "影像疊合", "apilado de imágenes"],
    ],
    stopwords: singleLanguage ? ["backyard astronomy"] : ["backyard astronomy", "怎麼", "どうやって", "cómo"],
    stats: { videos: videos.length, languages: languageCounts },
    categories: categoryCounts.map(({ labels, ...category }) => ({ ...category, labels: singleLanguage ? { en: labels.en } : labels })),
    videos,
  };
}
