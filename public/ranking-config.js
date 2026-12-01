// GitHub Pagesの公開URL以外（開発・試遊）では本番の外部サービスを起動しない。
(() => {
  const production = window.location.origin === "https://chika-hyakkei.github.io";
  window.__CHIKA_PUBLIC_SITE__ = production;
  window.__CHIKA_RANKING_API_URL__ = production ? "https://chika-hyakkei-ranking.chika-hyakkei.workers.dev" : "";
  if (!production) return;
  const beacon = document.createElement("script");
  beacon.type = "module";
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.setAttribute("data-cf-beacon", '{"token":"5423cc0e6ea841d3bee5ec4b41162e50"}');
  document.head.appendChild(beacon);
})();
