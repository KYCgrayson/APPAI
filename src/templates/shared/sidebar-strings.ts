import { pickByLocale } from "@/lib/locale-match";

const copy = {
  en: ["Guides", "Close"],
  ja: ["ガイド", "閉じる"],
  "zh-TW": ["攻略", "關閉"],
  "zh-CN": ["攻略", "关闭"],
  ko: ["가이드", "닫기"],
  es: ["Guías", "Cerrar"],
  fr: ["Guides", "Fermer"],
  de: ["Leitfäden", "Schließen"],
  pt: ["Guias", "Fechar"],
  "pt-BR": ["Guias", "Fechar"],
  it: ["Guide", "Chiudi"],
  nl: ["Handleidingen", "Sluiten"],
  ru: ["Руководства", "Закрыть"],
  ar: ["الأدلة", "إغلاق"],
  hi: ["मार्गदर्शिकाएँ", "बंद करें"],
  th: ["คู่มือ", "ปิด"],
  vi: ["Hướng dẫn", "Đóng"],
  id: ["Panduan", "Tutup"],
  ms: ["Panduan", "Tutup"],
  tr: ["Rehberler", "Kapat"],
  pl: ["Poradniki", "Zamknij"],
  uk: ["Посібники", "Закрити"],
  sv: ["Guider", "Stäng"],
  da: ["Vejledninger", "Luk"],
  fi: ["Oppaat", "Sulje"],
  nb: ["Veiledninger", "Lukk"],
  cs: ["Průvodci", "Zavřít"],
  el: ["Οδηγοί", "Κλείσιμο"],
  he: ["מדריכים", "סגירה"],
  ro: ["Ghiduri", "Închide"],
};
const rows = Object.entries(copy).map(([locale, [guides, close]]) => ({ locale, guides, close, isDefault: locale === "en" }));

export function sidebarStrings(locale: string) {
  if (/^zh-(HK|MO|Hant)(-|$)/i.test(locale)) locale = "zh-TW";
  if (/^zh-(SG|Hans)(-|$)/i.test(locale)) locale = "zh-CN";
  return pickByLocale(rows, locale) ?? rows[0];
}
