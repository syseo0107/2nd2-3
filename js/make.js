// 입력 → fetch("/api/lesson") → 응답을 화면에 표시하는 흐름.
const form = document.getElementById("form");
const submit = document.getElementById("submit");
const statusLine = document.getElementById("status");
const statusActions = document.getElementById("status-actions");
const output = document.getElementById("output");
const count = document.getElementById("count");
const resultTitle = document.getElementById("result-title");

const SLOW_MS = 20_000;     // 이 시간이 지나면 늦어진다고 알린다.
const GIVE_UP_MS = 45_000;  // 이 시간이 지나면 기다리기를 멈춘다.
const LIMITS = { topic: 300, audience: 60 };
const EMPTY = { topic: "무엇을 가르칠지 적어 주세요.", audience: "누구에게 가르칠지 적어 주세요." };

// 새로고침하거나 다른 메뉴에 다녀와도 입력과 마지막 결과가 남게 한다. 탭을 닫으면 사라진다.
const memory = {
  get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장하지 못해도 쓰는 데는 문제없다 */ } },
};

function button(text, onClick) {
  const node = el("button", text, "plain");
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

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
  for (const name of ["topic", "audience", "minutes", "style"]) form.elements[name].value = req[name];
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

/* 결과 */

function saveButton(lesson, req) {
  const save = button("보관함에 저장", () => {
    const item = { id: `${Date.now()}`, savedAt: new Date().toISOString(), lesson, req };
    if (!store.write([item, ...store.read()])) {
      save.textContent = "저장하지 못했어요";
      return;
    }
    const link = el("a", "저장했어요. 보관함 보기", "plain");
    link.href = "saved.html";
    save.replaceWith(link);
    link.focus();
  });
  return save;
}

function showLesson(lesson, req) {
  const view = lessonView(lesson, req, [saveButton(lesson, req)]);
  view.classList.add("fresh");
  output.replaceChildren(view);
}

function showSample() {
  output.replaceChildren(lessonView(SAMPLE.lesson, SAMPLE.req, []));
  setStatus("예시 결과예요. 막간수업이 실제로 만든 수업안을 저장해 둔 것이에요.", "", [
    button("이 조건을 입력칸에 넣기", () => {
      fillForm(SAMPLE.req);
      memory.set("draft", readForm());
      form.elements.topic.focus();
    }),
  ]);
}

const sampleButton = () => button("예시 결과 보기", () => { showSample(); resultTitle.focus(); });

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (running) return;
  const req = readForm();
  const wrong = ["topic", "audience"].filter((name) => !checkField(name, req[name]));
  if (wrong.length) {
    form.elements[wrong[0]].focus();
    return;
  }

  submit.disabled = true;
  submit.textContent = "만드는 중";
  // 새 결과가 나올 때까지 이전 결과는 흐리게 남겨 둔다. 실패해도 잃지 않는다.
  output.classList.add("old");
  setStatus("AI가 수업안을 쓰고 있어요. 보통 10초 남짓 걸려요.", "busy", [button("그만두기", () => running?.cancel())]);
  resultTitle.focus(); // 모바일에서는 진행 상황이 입력칸 아래에 있어 화면 밖이다.

  try {
    const lesson = await requestLesson(req);
    if (lesson) {
      showLesson(lesson, req);
      memory.set("last", { lesson, req });
      setStatus("수업안을 만들었어요. 수업 전에 내용이 맞는지 확인해 주세요.");
    } else {
      setStatus("만들기를 멈췄어요. 적은 내용은 그대로 있어요.");
    }
  } catch (error) {
    setStatus(error.message, "bad", [button("다시 시도", () => form.requestSubmit())]);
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

const last = memory.get("last");
if (location.hash === "#sample") {
  showSample();
  resultTitle.focus();
} else if (last) {
  showLesson(last.lesson, last.req);
  setStatus("마지막으로 만든 수업안이에요. 오래 두려면 보관함에 저장해 주세요.");
} else {
  statusActions.replaceChildren(sampleButton());
}
