// 보관함: 이 브라우저의 localStorage에 저장한 수업안을 보여 주고 지운다.
const list = document.getElementById("list");
const statusLine = document.getElementById("status");

function draw() {
  const items = store.read();
  list.replaceChildren();
  if (!items.length) {
    const link = el("a", "수업안 만들기", "button");
    link.href = "make.html";
    list.append(el("p", "아직 저장한 수업안이 없어요."), link);
    return;
  }
  for (const item of items) {
    const box = el("details", "", "saved");
    const day = new Date(item.savedAt).toLocaleDateString("ko-KR");
    const remove = el("button", "지우기", "plain");
    remove.type = "button";
    remove.addEventListener("click", () => erase(item));
    box.append(el("summary", `${item.lesson.title} (${item.req.minutes}분, ${day})`), lessonView(item.lesson, item.req, [remove]));
    list.append(box);
  }
}

function erase(item) {
  const before = store.read();
  if (!store.write(before.filter((other) => other.id !== item.id))) {
    statusLine.textContent = "지우지 못했어요.";
    return;
  }
  draw();
  const undo = el("button", "되돌리기", "plain");
  undo.type = "button";
  undo.addEventListener("click", () => {
    store.write(before);
    statusLine.textContent = "되돌렸어요.";
    draw();
  });
  statusLine.replaceChildren(`‘${item.lesson.title}’을(를) 지웠어요. `, undo);
  undo.focus();
}

draw();
