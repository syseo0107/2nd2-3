// 입력 → fetch("/api/lesson") → 응답을 화면에 표시하는 흐름.
const form = document.getElementById("form");
const submit = document.getElementById("submit");
const statusLine = document.getElementById("status");
const statusActions = document.getElementById("status-actions");
const output = document.getElementById("output");
const count = document.getElementById("count");
const resultTitle = document.getElementById("result-title");
const formNote = document.getElementById("form-note");

const SLOW_MS = 20_000;     // 이 시간이 지나면 늦어진다고 알린다.
const GIVE_UP_MS = 45_000;  // 이 시간이 지나면 기다리기를 멈춘다.
const LIMITS = { topic: 300, audience: 60 };
const EMPTY = { topic: "무엇을 가르칠지 적어 주세요.", audience: "누구에게 가르칠지 적어 주세요." };

function setStatus(text, kind = "", actions = []) {
  statusLine.textContent = text;
  statusLine.className = kind;
  statusActions.replaceChildren(...actions);
}

/* 입력 */

function readForm() {
  return {
    topic: form.elements.topic.value.trim(),
    audience: form.elements.audience.value.trim(),
    minutes: Number(form.elements.minutes.value),
    style: form.elements.style.value,
  };
}

function fillForm(req) {
  for (const name of ["topic", "audience", "style"]) form.elements[name].value = req[name];
  // 고친 수업안은 35분일 수도 있다. 고를 수 있는 시간 가운데 가장 가까운 것을 고른다.
  form.elements.minutes.value = [15, 30, 45, 60].reduce((a, b) => (Math.abs(b - req.minutes) < Math.abs(a - req.minutes) ? b : a));
  for (const name of ["topic", "audience"]) showFieldError(name, "");
  showCount();
}

function showCount() {
  const length = form.elements.topic.value.trim().length;
  count.textContent = `${length} / ${LIMITS.topic}`;
  count.classList.toggle("error", length > LIMITS.topic);
}

function showFieldError(name, text) {
  const line = document.getElementById(`${name}-error`);
  line.textContent = text;
  line.hidden = !text;
  form.elements[name].setAttribute("aria-invalid", String(Boolean(text)));
}

function checkField(name, value) {
  const over = value.length - LIMITS[name];
  const text = !value ? EMPTY[name] : over > 0 ? `${over}자를 줄여 주세요. ${LIMITS[name]}자까지 적을 수 있어요.` : "";
  showFieldError(name, text);
  return !text;
}

form.addEventListener("input", (event) => {
  if (LIMITS[event.target.name]) showFieldError(event.target.name, "");
  showCount();
  memory.set("draft", readForm());
});

/* 요청 */

let running = null; // 진행 중인 요청을 멈출 때 쓴다.

async function requestLesson(req) {
  const controller = new AbortController();
  let stoppedBy = "";
  const stop = (who) => { stoppedBy = who; controller.abort(); };
  running = { cancel: () => stop("user") };
  const slow = setTimeout(() => { statusLine.textContent = "평소보다 오래 걸리고 있어요. 조금만 더 기다려 주세요."; }, SLOW_MS);
  const giveUp = setTimeout(() => stop("timeout"), GIVE_UP_MS);
  try {
    const response = await fetch("/api/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
      signal: controller.signal,
    });
    // 서버 함수가 죽으면 JSON이 아닌 오류 화면이 올 수 있다.
    const body = await response.json().catch((error) => {
      if (stoppedBy) throw error;
      return null;
    });
    if (!response.ok || !body?.lesson) {
      throw new Error(body?.error?.message || `서버에 문제가 생겼어요(${response.status}). 잠시 후 다시 시도해 주세요.`);
    }
    return body.lesson;
  } catch (error) {
    if (stoppedBy === "user") return null;
    if (stoppedBy === "timeout") throw new Error("45초 동안 응답이 없어 멈췄어요. 잠시 후 다시 시도해 주세요.");
    if (error instanceof TypeError) throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
    throw error;
  } finally {
    clearTimeout(slow);
    clearTimeout(giveUp);
    running = null;
  }
}

/* 입력칸 채우기 */

// 적던 내용이 있으면 덮어쓰기 전으로 되돌릴 수 있게 한다.
function fillWith(req, note) {
  const before = readForm();
  const typed = (before.topic || before.audience) && JSON.stringify(before) !== JSON.stringify(req);
  fillForm(req);
  memory.set("draft", readForm());
  formNote.replaceChildren(note);
  if (typed) {
    formNote.append(" ", textButton("적던 내용으로 되돌리기", () => {
      fillForm(before);
      memory.set("draft", readForm());
      formNote.textContent = "적던 내용으로 되돌렸어요.";
      form.elements.topic.focus();
    }));
  }
  form.elements.topic.focus({ preventScroll: true });
  formNote.scrollIntoView({ block: "center" });
}

/* 결과 */

// 지금 보는 수업안과 바로 전 수업안. { lesson, req, id } 이고 id는 보관함에 저장한 뒤에 생긴다.
let current = memory.get("last");
let other = memory.get("other");

function remember() {
  memory.set("last", current);
  memory.set("other", other);
}

function savedLink(text) {
  const link = el("a", text, "plain");
  link.href = "saved.html";
  return link;
}

function saveButton(item) {
  if (item.id && store.read().some((saved) => saved.id === item.id)) return savedLink("보관함 보기");
  const save = textButton("보관함에 저장", () => {
    const id = `${Date.now()}`;
    if (!store.write([{ id, savedAt: new Date().toISOString(), lesson: item.lesson, req: item.req }, ...store.read()])) {
      save.textContent = "저장하지 못했어요";
      return;
    }
    item.id = id;
    remember();
    const link = savedLink("저장했어요. 보관함 보기");
    save.replaceWith(link);
    link.focus();
  });
  return save;
}

function showCurrent(text) {
  const item = current;
  const view = lessonView(item, () => [saveButton(item)], () => {
    if (item.id) store.update(item); // 보관함에 저장한 것도 함께 고친다.
    remember();
  });
  view.classList.add("fresh");
  output.replaceChildren(view);
  setStatus(text, "", other ? [textButton("바로 전 수업안 보기", () => {
    [current, other] = [other, current];
    remember();
    showCurrent("바로 전 수업안으로 바꿨어요. 한 번 더 누르면 돌아가요.");
    resultTitle.focus();
  })] : []);
}

function showSample() {
  output.replaceChildren(lessonView(structuredClone(SAMPLE), () => []));
  const actions = [textButton("이 조건을 입력칸에 넣기", () => fillWith(SAMPLE.req, "예시 조건을 넣었어요. 내 수업에 맞게 고쳐 쓰세요."))];
  if (current) actions.push(textButton("내 수업안 보기", () => { leaveHash(); showCurrent("마지막으로 만든 수업안이에요."); }));
  setStatus("예시 결과예요. 막간수업이 실제로 만든 수업안을 저장해 둔 것이에요.", "", actions);
}

// 주소에 #sample이 남아 있으면 새로고침할 때 내 결과 대신 예시가 나온다.
function leaveHash() { history.replaceState(null, "", location.pathname); }

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (running) return;
  const req = readForm();
  const wrong = ["topic", "audience"].filter((name) => !checkField(name, req[name]));
  if (wrong.length) {
    form.elements[wrong[0]].focus();
    return;
  }

  leaveHash();
  formNote.textContent = "";
  submit.disabled = true;
  submit.textContent = "만드는 중";
  // 새 결과가 나올 때까지 이전 결과는 흐리게 남겨 둔다. 실패해도 잃지 않는다.
  output.classList.add("old");
  setStatus("AI가 수업안을 쓰고 있어요. 보통 10초 남짓 걸려요.", "busy", [textButton("그만두기", () => running?.cancel())]);
  resultTitle.focus(); // 모바일에서는 진행 상황이 입력칸 아래에 있어 화면 밖이다.

  try {
    const lesson = await requestLesson(req);
    if (lesson) {
      other = current;
      current = { lesson, req };
      remember();
      showCurrent("수업안을 만들었어요. 틀린 내용이 없는지 읽어 보고, 고치기를 눌러 내 수업에 맞게 바꾸세요.");
    } else {
      setStatus("만들기를 멈췄어요. 적은 내용은 그대로 있어요.");
    }
  } catch (error) {
    setStatus(error.message, "bad", [textButton("다시 시도", () => form.requestSubmit())]);
  } finally {
    output.classList.remove("old");
    submit.disabled = false;
    submit.textContent = "수업안 만들기";
  }
});

/* 첫 화면 */

const draft = memory.get("draft");
if (draft) fillForm(draft);
showCount();

const start = STARTS[location.hash.slice(1)];
const fill = start ? { req: start, note: "예시 조건을 넣었어요. 내 수업에 맞게 고쳐 쓰세요." } : memory.get("fill");
memory.set("fill", null);

if (location.hash === "#sample") {
  showSample();
  resultTitle.focus();
} else {
  if (current) showCurrent("마지막으로 만든 수업안이에요. 오래 두려면 보관함에 저장해 주세요.");
  else statusActions.replaceChildren(textButton("예시 결과 보기", () => { showSample(); resultTitle.focus(); }));
  if (fill) {
    leaveHash();
    fillWith(fill.req, fill.note);
  }
}

// 이 화면을 연 채로 예시 주소를 다시 열면 주소만 바뀌므로 새로 그린다.
addEventListener("hashchange", () => {
  const name = location.hash.slice(1);
  if (name === "sample" || STARTS[name]) location.reload();
});
