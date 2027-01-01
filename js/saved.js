// 보관함: 이 브라우저의 localStorage에 저장한 수업안을 보여 주고 지운다.
const list = document.getElementById("list");
const statusLine = document.getElementById("status");

function draw() {
  const items = store.read();
  list.replaceChildren();
  if (!items.length) {
    const link = el("a", "수업안 만들기", "button");
    link.href = "make.html";
    list.append(el("p", "저장한 수업안이 없습니다."), link);
    return;
  }
  for (const item of items) {
    const box = el("details", "", "saved");
    const day = new Date(item.savedAt).toLocaleDateString("ko-KR");
    const summary = el("summary");
    const showName = () => { summary.textContent = glue(`${item.lesson.title} (${item.req.minutes}분, ${day})`); };
    showName();
    const view = lessonView(item, () => [
      textButton("다시 만들기", () => {
        handOver(item.req, "보관함의 조건을 넣었습니다.");
        location.href = "make.html";
      }),
      textButton("지우기", () => erase(item)),
    ], () => {
      showName();
      statusLine.replaceChildren(...(store.update(item) ? [] : sentences("고친 내용을 저장하지 못했습니다. 복사해 두세요.")));
    });
    box.append(summary, view);
    list.append(box);
  }
}

function erase(item) {
  const before = store.read();
  if (!store.write(before.filter((other) => other.id !== item.id))) {
    statusLine.textContent = "지우지 못했습니다.";
    return;
  }
  draw();
  const undo = textButton("되돌리기", () => {
    store.write(before);
    statusLine.textContent = "되돌렸습니다.";
    draw();
  });
  statusLine.replaceChildren(...sentences(`‘${item.lesson.title}’ 수업안을 지웠습니다.`), " ", undo);
  undo.focus();
}

draw();
