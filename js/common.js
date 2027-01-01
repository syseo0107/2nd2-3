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

// 떨어지면 읽기 어려운 낱말을 붙인다: 할 말, 한 장, 다섯 가지, 쓸 수 있다, 적지 마세요, (강사 준비).
function glue(text) {
  const join = (part) => part.replaceAll(" ", "\u00a0");
  return text
    .replace(/\([^()]{1,20}\)/g, join)
    .replace(/야 할 |기로 했/g, (part) => part.replace(" ", "\u00a0"))
    .replace(/(^|[ “‘(])((?!뭘)[가-힣]) (?=[가-힣])/g, "$1$2\u00a0")
    .replace(/(두|세|네|다섯|여섯|일곱|여덟|아홉|열|몇) (?=가지|명|개|번|장|쪽|분)/g, join)
    .replace(/ (?=(수|것|때|뒤|중|점)[은는이가을를도에만]?([^가-힣]|$))/g, "\u00a0")
    .replace(/수 (?=[있없])|지 (?=않|마세요|말고)|AI 서버|다시 시도| ·/g, join);
}

// 글을 한 문장씩 묶는다. 자리가 모자라면 문장째 다음 줄로 내려간다.
function sentences(text) {
  return (text.match(/.+?(?:[.?!]+(?=\s|$)|$)/g) ?? []).flatMap((part, i) => {
    const span = document.createElement("span");
    span.className = "s";
    span.textContent = glue(part.trim());
    return i ? [" ", span] : [span];
  });
}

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
