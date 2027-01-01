// 모든 화면에서 쓰는 밝기 전환 버튼과 보관함 저장소.
const themeButton = document.getElementById("theme");

function showTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeButton.textContent = dark ? "밝게" : "어둡게";
  themeButton.setAttribute("aria-label", dark ? "밝은 화면으로 바꾸기" : "어두운 화면으로 바꾸기");
  themeButton.setAttribute("aria-pressed", String(dark));
}

themeButton.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch { /* 이번 화면에만 적용된다 */ }
  showTheme();
});
showTheme();

const store = {
  key: "lessons",
  read() {
    try {
      const list = JSON.parse(localStorage.getItem(this.key));
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  },
  // 저장에 성공하면 true. 저장 공간이 꽉 찼거나 막혀 있으면 false.
  write(list) {
    try { localStorage.setItem(this.key, JSON.stringify(list)); return true; } catch { return false; }
  },
};
