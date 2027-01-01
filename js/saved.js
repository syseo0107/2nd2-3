// 보관함: 저장한 수업안을 보여 주고, 고치고, 지운다.
const list = document.getElementById("list");
const statusLine = document.getElementById("status");
const where = document.getElementById("where");
const loginBox = document.getElementById("login");

function say(text, ...more) { statusLine.replaceChildren(...sentences(text), ...more); }

function draw() {
  list.replaceChildren();
  if (!store.items.length) {
    const link = el("a", "수업안 만들기", "button");
    link.href = "make.html";
    list.append(el("p", "저장한 수업안이 없습니다."), link);
    return;
  }
  for (const item of store.items) {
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
      textButton("지우기", (event) => erase(item, event.currentTarget)),
    ], () => {
      showName();
      store.putSoon(item, (error) => say(error && `고친 내용을 저장하지 못했습니다. ${error}`));
    });
    box.append(summary, view);
    list.append(box);
  }
}

async function erase(item, button) {
  button.disabled = true;
  try {
    await store.remove(item.id);
  } catch (error) {
    say(`지우지 못했습니다. ${error.message}`);
    button.disabled = false;
    return;
  }
  draw();
  const undo = textButton("되돌리기", async () => {
    undo.disabled = true;
    try {
      await store.put(item);
      say("되돌렸습니다.");
      draw();
    } catch (error) {
      say(`되돌리지 못했습니다. ${error.message}`, " ", undo);
      undo.disabled = false;
    }
  });
  say(`‘${item.lesson.title}’ 수업안을 지웠습니다.`, " ", undo);
  undo.focus();
}

// 로그인하기 전에 이 브라우저에 저장한 수업안을 계정으로 옮긴다. 옮긴 것부터 브라우저에서 지운다.
function moveButton() {
  const button = textButton(`이 브라우저의 수업안 ${local.read().length}개를 계정으로 옮기기`, async () => {
    button.disabled = true;
    try {
      for (const item of local.read()) {
        await store.put(item);
        local.write(local.read().filter((other) => other.id !== item.id));
      }
      loginBox.hidden = true;
      say("옮겼습니다.");
    } catch (error) {
      say(`모두 옮기지 못했습니다. ${error.message}`);
      button.disabled = false;
    }
    draw();
  });
  return button;
}

function showPlace() {
  if (account.user) {
    where.replaceChildren(...sentences(`${account.user.name} 님의 계정에 저장됩니다. 다른 기기에서도 볼 수 있습니다.`));
    loginBox.hidden = !local.read().length;
    if (!loginBox.hidden) loginBox.append(moveButton());
    return;
  }
  where.replaceChildren(...sentences(account.clientId
    ? "이 브라우저에만 저장됩니다. 로그인하면 계정에 저장됩니다."
    : "이 브라우저에만 저장됩니다. 방문 기록을 지우면 사라질 수 있습니다."));
  if (account.clientId) {
    loginBox.hidden = false;
    showGoogleButton(loginBox, say);
  }
}

say("불러오는 중입니다.");
store.load().then(() => {
  say("");
  showPlace();
  draw();
}, (error) => say(error.message));
