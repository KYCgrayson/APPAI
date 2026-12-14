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
  layerLoading: string;
  layerError: string;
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
  videoLanguage: string;
  officialAlways: string;
  noVideosInLanguage: string;
  chapters: string;
  approximate: string;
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
  noMatches: "Nothing matches. Try another word, or search the video list.",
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
  layerLoading: "Loading layer…",
  layerError: "This layer could not load. Tap it again to retry.",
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
  videoLanguage: "Video language",
  officialAlways: "Official videos always show.",
  noVideosInLanguage: "No {language} video for this spot yet; showing the others.",
  chapters: "Missions by chapter",
  approximate: "Approximate location: sources only give the town, not the exact building.",
};

const strings: Record<string, InteractiveMapStrings> = {
  en,
  "zh-TW": {
    mapView: "地圖", listView: "影片列表", search: "搜尋地圖", searchPlaceholder: "搜尋地點或任務",
    layers: "圖層", showAll: "全部顯示", hideAll: "全部隱藏", places: "地點",
    noMatches: "沒有符合的項目。換個詞，或到影片列表搜尋。", pinCount: "地圖上顯示 {shown}／{total} 個",
    videos: "攻略影片", noVideos: "目前還沒有專講這個地點的影片。", moreVideos: "搜尋相關影片：「{query}」",
    guide: "文字攻略", watch: "到 YouTube 觀看", play: "播放 {title}", close: "關閉",
    loading: "地圖載入中…", loadError: "地圖載入失敗，下方清單仍可使用。",
    layerLoading: "圖層載入中…", layerError: "這個圖層載入失敗。再點一次即可重試。",
    mapLabel: "互動地圖。拖曳移動，用 + 和 − 或滑鼠滾輪縮放。每個標示點也都列在清單裡。",
    zoomIn: "放大", zoomOut: "縮小", copyLink: "複製連結", copied: "已複製連結",
    backToList: "全部標示點", keyPoints: "重點", originalName: "英文原名：{name}", startsAt: "從 {time} 開始", playFrom: "從 {time} 播放來源影片", videosFailed: "這個點的影片載入失敗，請稍後再試。", official: "官方", happensHere: "在這裡發生", language: "語言", allLanguages: "全部", views: "{count} 次觀看", unplacedGroup: "尚無位置", unplacedCount: "另有 {count} 個尚無位置", notOnMap: "還沒標在地圖上：目前沒有來源寫出它的位置。",
    videoLanguage: "影片語言", officialAlways: "官方影片一律顯示。", noVideosInLanguage: "這個點還沒有{language}影片，先顯示其他語言。", chapters: "依章節瀏覽任務", approximate: "約略位置：來源只寫到城鎮，沒有確切建築位置。",
  },
  "zh-CN": {
    mapView: "地图", listView: "视频列表", search: "搜索地图", searchPlaceholder: "搜索地点或任务",
    layers: "图层", showAll: "全部显示", hideAll: "全部隐藏", places: "地点",
    noMatches: "没有符合的项目。换个词，或到视频列表搜索。", pinCount: "地图上显示 {shown}／{total} 个",
    videos: "攻略视频", noVideos: "目前还没有专讲这个地点的视频。", moreVideos: "搜索相关视频：“{query}”",
    guide: "文字攻略", watch: "到 YouTube 观看", play: "播放 {title}", close: "关闭",
    loading: "地图加载中…", loadError: "地图加载失败，下方列表仍可使用。",
    layerLoading: "图层加载中…", layerError: "这个图层加载失败。再点一次即可重试。",
    mapLabel: "互动地图。拖动移动，用 + 和 − 或鼠标滚轮缩放。每个标记点也都列在列表里。",
    zoomIn: "放大", zoomOut: "缩小", copyLink: "复制链接", copied: "已复制链接",
    backToList: "全部标记点", keyPoints: "重点", originalName: "英文原名：{name}", startsAt: "从 {time} 开始", playFrom: "从 {time} 播放来源视频", videosFailed: "这个点的视频加载失败，请稍后再试。", official: "官方", happensHere: "在这里发生", language: "语言", allLanguages: "全部", views: "{count} 次观看", unplacedGroup: "尚无位置", unplacedCount: "另有 {count} 个尚无位置", notOnMap: "还没标在地图上：目前没有来源写出它的位置。",
    videoLanguage: "视频语言", officialAlways: "官方视频一律显示。", noVideosInLanguage: "这个点还没有{language}视频，先显示其他语言。", chapters: "按章节浏览任务", approximate: "约略位置：来源只写到城镇，没有确切建筑位置。",
  },
  ja: {
    mapView: "マップ", listView: "動画リスト", search: "マップを検索", searchPlaceholder: "場所やミッションを検索",
    layers: "レイヤー", showAll: "すべて表示", hideAll: "すべて非表示", places: "スポット",
    noMatches: "一致するものがありません。別の言葉を試すか、動画リストで検索してください。", pinCount: "マップ上に {shown}／{total} 件",
    videos: "攻略動画", noVideos: "この場所だけを扱う動画はまだありません。", moreVideos: "関連動画を検索：「{query}」",
    guide: "文章ガイド", watch: "YouTube で見る", play: "{title} を再生", close: "閉じる",
    loading: "マップを読み込み中…", loadError: "マップを読み込めませんでした。下のリストは使えます。",
    layerLoading: "レイヤーを読み込み中…", layerError: "このレイヤーを読み込めませんでした。もう一度タップしてください。",
    mapLabel: "インタラクティブマップ。ドラッグで移動、+ と − またはホイールでズーム。すべてのピンはリストにもあります。",
    zoomIn: "拡大", zoomOut: "縮小", copyLink: "リンクをコピー", copied: "コピーしました",
    backToList: "ピン一覧", keyPoints: "ポイント", originalName: "英語名：{name}", startsAt: "{time} から", playFrom: "出典動画を {time} から再生", videosFailed: "このピンの動画を読み込めませんでした。後でもう一度お試しください。", official: "公式", happensHere: "ここで起きること", language: "言語", allLanguages: "すべて", views: "{count} 回視聴", unplacedGroup: "位置未確定", unplacedCount: "位置未確定 {count} 件", notOnMap: "まだマップにありません：場所を示す出典がありません。",
    videoLanguage: "動画の言語", officialAlways: "公式動画は常に表示します。", noVideosInLanguage: "この場所の{language}動画はまだありません。ほかの言語を表示しています。", chapters: "章ごとのミッション", approximate: "おおよその位置：出典は町までで、正確な建物は不明です。",
  },
  es: {
    mapView: "Mapa", listView: "Lista de vídeos", search: "Buscar en el mapa", searchPlaceholder: "Busca lugares y misiones",
    layers: "Capas", showAll: "Mostrar todo", hideAll: "Ocultar todo", places: "Lugares",
    noMatches: "Nada coincide. Prueba otra palabra o busca en la lista de vídeos.", pinCount: "{shown} de {total} en el mapa",
    videos: "Vídeos guía", noVideos: "Aún no hay un vídeo solo sobre este lugar.", moreVideos: "Buscar vídeos relacionados: «{query}»",
    guide: "Guía escrita", watch: "Ver en YouTube", play: "Reproducir {title}", close: "Cerrar",
    loading: "Cargando mapa…", loadError: "No se pudo cargar el mapa. La lista de abajo sigue funcionando.",
    layerLoading: "Cargando capa…", layerError: "No se pudo cargar esta capa. Toca de nuevo para reintentar.",
    mapLabel: "Mapa interactivo. Arrastra para moverte; usa + y − o la rueda para hacer zoom. Todos los puntos están también en la lista.",
    zoomIn: "Acercar", zoomOut: "Alejar", copyLink: "Copiar enlace", copied: "Enlace copiado",
    backToList: "Todos los puntos", keyPoints: "Claves", originalName: "Nombre en inglés: {name}", startsAt: "desde {time}", playFrom: "Reproducir el vídeo fuente desde {time}", videosFailed: "No se pudieron cargar los vídeos de este punto. Inténtalo más tarde.", official: "Oficial", happensHere: "Pasa aquí", language: "Idioma", allLanguages: "Todos", views: "{count} visualizaciones", unplacedGroup: "Sin ubicación aún", unplacedCount: "{count} sin ubicación aún", notOnMap: "Aún no está en el mapa: ninguna fuente indica su ubicación.",
    videoLanguage: "Idioma de los vídeos", officialAlways: "Los vídeos oficiales siempre se muestran.", noVideosInLanguage: "Aún no hay vídeos en {language} de este lugar; se muestran los demás.", chapters: "Misiones por capítulo", approximate: "Ubicación aproximada: las fuentes solo indican la ciudad, no el edificio exacto.",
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
