// 화면이 그려지기 전에 밝기를 정한다. 늦게 정하면 밝은 화면이 잠깐 번쩍인다.
(function () {
  let saved = null;
  try { saved = localStorage.getItem("theme"); } catch { /* 저장소를 막은 브라우저 */ }
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
