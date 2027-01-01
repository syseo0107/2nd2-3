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
const EMPTY = { topic: "주제를 적으세요.", audience: "대상을 적으세요." };

function setStatus(text, kind = "", actions = []) {
  statusLine.replaceChildren(...sentences(text));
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
  line.replaceChildren(...sentences(text));
  line.hidden = !text;
  form.elements[name].setAttribute("aria-invalid", String(Boolean(text)));
}

function checkField(name, value) {
  const over = value.length - LIMITS[name];
  const text = !value ? EMPTY[name] : over > 0 ? `${over}자를 줄이세요. ${LIMITS[name]}자까지 적을 수 있습니다.` : "";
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
  const slow = setTimeout(() => { statusLine.replaceChildren(...sentences("평소보다 오래 걸립니다.")); }, SLOW_MS);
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
      throw new Error(body?.error?.message || `서버 오류입니다(${response.status}). 잠시 후 다시 시도하세요.`);
    }
    return body.lesson;
  } catch (error) {
    if (stoppedBy === "user") return null;
    if (stoppedBy === "timeout") throw new Error("45초 동안 응답이 없어 멈췄습니다. 잠시 후 다시 시도하세요.");
    if (error instanceof TypeError) throw new Error("서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.");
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
    formNote.append(" ", textButton("되돌리기", () => {
      fillForm(before);
      memory.set("draft", readForm());
      formNote.textContent = "되돌렸습니다.";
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

// 이미 저장한 수업안이면 링크를, 아니면 저장 버튼을 보여 준다. 보관함을 다 읽은 뒤에 한 번 더 맞춘다.
function saveButton(item) {
  const box = el("span", "", "save");
  const draw = () => box.replaceChildren(item.id && store.has(item.id) ? savedLink("보관함 보기") : save);
  const save = textButton("보관함에 저장", async () => {
    save.disabled = true;
    try {
      await store.load();
      const id = item.id ?? `${Date.now()}`;
      await store.put({ id, savedAt: new Date().toISOString(), lesson: item.lesson, req: item.req });
      item.id = id;
      remember();
      const link = savedLink("저장했습니다. 보관함 보기");
      box.replaceChildren(link);
      link.focus();
    } catch (error) {
      save.disabled = false;
      saveError.replaceChildren(...sentences(`저장하지 못했습니다. ${error.message}`));
      box.append(saveError);
    }
  });
  const saveError = el("span", "", "error");
  saveError.setAttribute("role", "alert");
  draw();
  store.load().then(draw, () => { /* 저장을 누를 때 다시 알린다 */ });
  return box;
}

function showCurrent(text) {
  const item = current;
  const view = lessonView(item, () => [saveButton(item)], () => {
    // 보관함에 저장한 것도 함께 고친다.
    const saved = store.items.find(({ id }) => id === item.id);
    if (saved) store.putSoon({ ...saved, lesson: item.lesson, req: item.req }, (error) => {
      if (error) setStatus(`보관함의 수업안은 고치지 못했습니다. ${error}`, "bad");
    });
    remember();
  });
  view.classList.add("fresh");
  output.replaceChildren(view);
  setStatus(text, "", other ? [textButton("이전 수업안 보기", () => {
    [current, other] = [other, current];
    remember();
    showCurrent("이전 수업안입니다.");
    resultTitle.focus();
  })] : []);
}

function showSample() {
  output.replaceChildren(lessonView(structuredClone(SAMPLE), () => []));
  const actions = [textButton("이 조건 쓰기", () => fillWith(SAMPLE.req, "예시 조건을 넣었습니다."))];
  if (current) actions.push(textButton("내 수업안 보기", () => { leaveHash(); showCurrent("마지막으로 만든 수업안입니다."); }));
  setStatus("예시입니다. 막간수업이 만든 수업안입니다.", "", actions);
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
  setStatus("AI가 수업안을 쓰고 있습니다. 10초쯤 걸립니다.", "busy", [textButton("그만두기", () => running?.cancel())]);
  resultTitle.focus(); // 모바일에서는 진행 상황이 입력칸 아래에 있어 화면 밖이다.

  try {
    const lesson = await requestLesson(req);
    if (lesson) {
      other = current;
      current = { lesson, req };
      remember();
      showCurrent("수업안을 만들었습니다. 틀린 내용은 ‘고치기’로 바꾸세요.");
    } else {
      setStatus("멈췄습니다. 적은 내용은 남아 있습니다.");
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
const fill = start ? { req: start, note: "예시 조건을 넣었습니다." } : memory.get("fill");
memory.set("fill", null);

if (location.hash === "#sample") {
  showSample();
  resultTitle.focus();
} else {
  if (current) showCurrent("마지막으로 만든 수업안입니다. 탭을 닫으면 사라집니다.");
  else statusActions.replaceChildren(textButton("예시 보기", () => { showSample(); resultTitle.focus(); }));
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
