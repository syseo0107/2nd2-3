// 모든 화면에서 쓰는 밝기 전환 버튼과 보관함 저장소.
const themeButton = document.getElementById("theme");

function showTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeButton.textContent = dark ? "밝게" : "어둡게";
  themeButton.setAttribute("aria-label", dark ? "밝은 화면으로 바꾸기" : "어두운 화면으로 바꾸기");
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
  // 저장해 둔 수업안을 고친 내용으로 바꾼다.
  update(item) {
    return this.write(this.read().map((other) => (other.id === item.id ? { ...other, lesson: item.lesson, req: item.req } : other)));
  },
};

// 탭을 닫을 때까지만 남는 저장소. 저장하지 못해도 쓰는 데는 문제없다.
const memory = {
  get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* 이번 화면에서만 쓴다 */ } },
};

// 다른 화면에서 고른 조건을 수업 만들기 화면의 입력칸으로 넘긴다.
function handOver(req, note) { memory.set("fill", { req, note }); }
