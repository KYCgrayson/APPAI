export interface InteractiveMapStrings {
  mapView: string;
  listView: string;
  search: string;
  searchPlaceholder: string;
  layers: string;
  showAll: string;
  hideAll: string;
  places: string;
  noMatches: string;
  pinCount: string;
  videos: string;
  noVideos: string;
  moreVideos: string;
  guide: string;
  watch: string;
  play: string;
  close: string;
  loading: string;
  loadError: string;
  mapLabel: string;
  zoomIn: string;
  zoomOut: string;
  copyLink: string;
  copied: string;
  backToList: string;
  keyPoints: string;
  originalName: string;
  startsAt: string;
  playFrom: string;
  videosFailed: string;
  official: string;
  happensHere: string;
  language: string;
  allLanguages: string;
  views: string;
  unplacedGroup: string;
  unplacedCount: string;
  notOnMap: string;
}

const en: InteractiveMapStrings = {
  mapView: "Map",
  listView: "Video list",
  search: "Search the map",
  searchPlaceholder: "Search places and missions",
  layers: "Layers",
  showAll: "Show all",
  hideAll: "Hide all",
  places: "Places",
  noMatches: "Nothing on the map matches. Try another word, or search the video list.",
  pinCount: "{shown} of {total} on the map",
  videos: "Guide videos",
  noVideos: "No video covers just this spot yet.",
  moreVideos: "Search related videos: “{query}”",
  guide: "Written guide",
  watch: "Watch on YouTube",
  play: "Play {title}",
  close: "Close",
  loading: "Loading map…",
  loadError: "The map could not load. The list below still works.",
  mapLabel: "Interactive map. Drag to move, use + and − or the mouse wheel to zoom. Every pin is also in the list.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  copyLink: "Copy link",
  copied: "Link copied",
  backToList: "All pins",
  keyPoints: "Key points",
  originalName: "English name: {name}",
  startsAt: "from {time}",
  playFrom: "Play the source video from {time}",
  videosFailed: "This pin's videos could not load. Try again later.",
  official: "Official",
  happensHere: "Happens here",
  language: "Language",
  allLanguages: "All",
  views: "{count} views",
  unplacedGroup: "No location yet",
  unplacedCount: "{count} with no location yet",
  notOnMap: "Not on the map yet: no source gives its location.",
};

const strings: Record<string, InteractiveMapStrings> = {
  en,
  "zh-TW": {
    mapView: "地圖", listView: "影片列表", search: "搜尋地圖", searchPlaceholder: "搜尋地點或任務",
    layers: "圖層", showAll: "全部顯示", hideAll: "全部隱藏", places: "地點",
    noMatches: "地圖上沒有符合的點。換個詞，或到影片列表搜尋。", pinCount: "地圖上顯示 {shown}／{total} 個",
    videos: "攻略影片", noVideos: "目前還沒有專講這個地點的影片。", moreVideos: "搜尋相關影片：「{query}」",
    guide: "文字攻略", watch: "到 YouTube 觀看", play: "播放 {title}", close: "關閉",
    loading: "地圖載入中…", loadError: "地圖載入失敗，下方清單仍可使用。",
    mapLabel: "互動地圖。拖曳移動，用 + 和 − 或滑鼠滾輪縮放。每個標示點也都列在清單裡。",
    zoomIn: "放大", zoomOut: "縮小", copyLink: "複製連結", copied: "已複製連結",
    backToList: "全部標示點", keyPoints: "重點", originalName: "英文原名：{name}", startsAt: "從 {time} 開始", playFrom: "從 {time} 播放來源影片", videosFailed: "這個點的影片載入失敗，請稍後再試。", official: "官方", happensHere: "在這裡發生", language: "語言", allLanguages: "全部", views: "{count} 次觀看", unplacedGroup: "尚無位置", unplacedCount: "另有 {count} 個尚無位置", notOnMap: "還沒標在地圖上：目前沒有來源寫出它的位置。",
  },
  "zh-CN": {
    mapView: "地图", listView: "视频列表", search: "搜索地图", searchPlaceholder: "搜索地点或任务",
    layers: "图层", showAll: "全部显示", hideAll: "全部隐藏", places: "地点",
    noMatches: "地图上没有符合的点。换个词，或到视频列表搜索。", pinCount: "地图上显示 {shown}／{total} 个",
    videos: "攻略视频", noVideos: "目前还没有专讲这个地点的视频。", moreVideos: "搜索相关视频：“{query}”",
    guide: "文字攻略", watch: "到 YouTube 观看", play: "播放 {title}", close: "关闭",
    loading: "地图加载中…", loadError: "地图加载失败，下方列表仍可使用。",
    mapLabel: "互动地图。拖动移动，用 + 和 − 或鼠标滚轮缩放。每个标记点也都列在列表里。",
    zoomIn: "放大", zoomOut: "缩小", copyLink: "复制链接", copied: "已复制链接",
    backToList: "全部标记点", keyPoints: "重点", originalName: "英文原名：{name}", startsAt: "从 {time} 开始", playFrom: "从 {time} 播放来源视频", videosFailed: "这个点的视频加载失败，请稍后再试。", official: "官方", happensHere: "在这里发生", language: "语言", allLanguages: "全部", views: "{count} 次观看", unplacedGroup: "尚无位置", unplacedCount: "另有 {count} 个尚无位置", notOnMap: "还没标在地图上：目前没有来源写出它的位置。",
  },
  ja: {
    mapView: "マップ", listView: "動画リスト", search: "マップを検索", searchPlaceholder: "場所やミッションを検索",
    layers: "レイヤー", showAll: "すべて表示", hideAll: "すべて非表示", places: "スポット",
    noMatches: "マップに一致するものがありません。別の言葉を試すか、動画リストで検索してください。", pinCount: "マップ上に {shown}／{total} 件",
    videos: "攻略動画", noVideos: "この場所だけを扱う動画はまだありません。", moreVideos: "関連動画を検索：「{query}」",
    guide: "文章ガイド", watch: "YouTube で見る", play: "{title} を再生", close: "閉じる",
    loading: "マップを読み込み中…", loadError: "マップを読み込めませんでした。下のリストは使えます。",
    mapLabel: "インタラクティブマップ。ドラッグで移動、+ と − またはホイールでズーム。すべてのピンはリストにもあります。",
    zoomIn: "拡大", zoomOut: "縮小", copyLink: "リンクをコピー", copied: "コピーしました",
    backToList: "ピン一覧", keyPoints: "ポイント", originalName: "英語名：{name}", startsAt: "{time} から", playFrom: "出典動画を {time} から再生", videosFailed: "このピンの動画を読み込めませんでした。後でもう一度お試しください。", official: "公式", happensHere: "ここで起きること", language: "言語", allLanguages: "すべて", views: "{count} 回視聴", unplacedGroup: "位置未確定", unplacedCount: "位置未確定 {count} 件", notOnMap: "まだマップにありません：場所を示す出典がありません。",
  },
  es: {
    mapView: "Mapa", listView: "Lista de vídeos", search: "Buscar en el mapa", searchPlaceholder: "Busca lugares y misiones",
    layers: "Capas", showAll: "Mostrar todo", hideAll: "Ocultar todo", places: "Lugares",
    noMatches: "Nada en el mapa coincide. Prueba otra palabra o busca en la lista de vídeos.", pinCount: "{shown} de {total} en el mapa",
    videos: "Vídeos guía", noVideos: "Aún no hay un vídeo solo sobre este lugar.", moreVideos: "Buscar vídeos relacionados: «{query}»",
    guide: "Guía escrita", watch: "Ver en YouTube", play: "Reproducir {title}", close: "Cerrar",
    loading: "Cargando mapa…", loadError: "No se pudo cargar el mapa. La lista de abajo sigue funcionando.",
    mapLabel: "Mapa interactivo. Arrastra para moverte; usa + y − o la rueda para hacer zoom. Todos los puntos están también en la lista.",
    zoomIn: "Acercar", zoomOut: "Alejar", copyLink: "Copiar enlace", copied: "Enlace copiado",
    backToList: "Todos los puntos", keyPoints: "Claves", originalName: "Nombre en inglés: {name}", startsAt: "desde {time}", playFrom: "Reproducir el vídeo fuente desde {time}", videosFailed: "No se pudieron cargar los vídeos de este punto. Inténtalo más tarde.", official: "Oficial", happensHere: "Pasa aquí", language: "Idioma", allLanguages: "Todos", views: "{count} visualizaciones", unplacedGroup: "Sin ubicación aún", unplacedCount: "{count} sin ubicación aún", notOnMap: "Aún no está en el mapa: ninguna fuente indica su ubicación.",
  },
};

/** Page locale → UI strings: exact → Chinese script → primary subtag → en. */
export function interactiveMapStrings(locale = "en"): InteractiveMapStrings {
  const lower = locale.toLowerCase();
  if (strings[locale]) return strings[locale];
  if (lower.startsWith("zh")) return /hant|tw|hk|mo/.test(lower) ? strings["zh-TW"] : strings["zh-CN"];
  return strings[lower.split("-")[0]] ?? en;
}

/** Replace {name} placeholders. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);
}
