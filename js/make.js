// 입력 → fetch("/api/lesson") → 응답을 화면에 표시하는 흐름.
const form = document.getElementById("form");
const submit = document.getElementById("submit");
const statusLine = document.getElementById("status");
const output = document.getElementById("output");
const count = document.getElementById("count");

const SLOW_MS = 20_000;     // 이 시간이 지나면 늦어진다고 알린다.
const GIVE_UP_MS = 45_000;  // 이 시간이 지나면 기다리기를 멈춘다.

function setStatus(text, kind = "") {
  statusLine.textContent = text;
  statusLine.className = kind;
}

function fieldError(name, text) {
  const line = document.getElementById(`${name}-error`);
  line.textContent = text;
  line.hidden = !text;
  form.elements[name].setAttribute("aria-invalid", String(Boolean(text)));
}

const showCount = () => { count.textContent = `${form.elements.topic.value.length} / 300`; };
form.elements.topic.addEventListener("input", () => { showCount(); fieldError("topic", ""); });
form.elements.audience.addEventListener("input", () => fieldError("audience", ""));
showCount();

function readForm() {
  const req = {
    topic: form.elements.topic.value.trim(),
    audience: form.elements.audience.value.trim(),
    minutes: Number(form.elements.minutes.value),
    style: form.elements.style.value,
  };
  fieldError("topic", req.topic ? "" : "무엇을 가르칠지 적어 주세요.");
  fieldError("audience", req.audience ? "" : "누구에게 가르칠지 적어 주세요.");
  const empty = ["topic", "audience"].find((name) => !req[name]);
  if (empty) {
    form.elements[empty].focus();
    return null;
  }
  return req;
}

async function requestLesson(req) {
  const controller = new AbortController();
  const slow = setTimeout(() => setStatus("평소보다 오래 걸리고 있어요. 조금만 더 기다려 주세요.", "busy"), SLOW_MS);
  const giveUp = setTimeout(() => controller.abort(), GIVE_UP_MS);
  try {
    const response = await fetch("/api/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
      signal: controller.signal,
    });
    // 서버 함수가 죽으면 JSON이 아닌 오류 화면이 올 수 있다.
    const body = await response.json().catch((error) => {
      if (error.name === "AbortError") throw error;
      return null;
    });
    if (!response.ok || !body?.lesson) {
      throw new Error(body?.error?.message || `서버에 문제가 생겼어요(${response.status}). 잠시 후 다시 시도해 주세요.`);
    }
    return body.lesson;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("45초 동안 응답이 없어 멈췄어요. 잠시 후 다시 시도해 주세요.");
    if (error instanceof TypeError) throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
    throw error;
  } finally {
    clearTimeout(slow);
    clearTimeout(giveUp);
  }
}

function saveButton(lesson, req) {
  const button = el("button", "보관함에 저장", "plain");
  button.type = "button";
  button.addEventListener("click", () => {
    const item = { id: `${Date.now()}`, savedAt: new Date().toISOString(), lesson, req };
    if (store.write([item, ...store.read()])) {
      button.textContent = "저장했어요";
      button.disabled = true;
    } else {
      button.textContent = "저장하지 못했어요";
    }
  });
  return button;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  const req = readForm();
  if (!req) return;

  submit.disabled = true;
  submit.textContent = "만드는 중";
  output.replaceChildren();
  setStatus("AI가 수업안을 쓰고 있어요. 보통 10초 남짓 걸려요.", "busy");
  try {
    const lesson = await requestLesson(req);
    const view = lessonView(lesson, req, [saveButton(lesson, req)]);
    view.classList.add("fresh");
    output.append(view);
    setStatus("수업안을 만들었어요. 수업 전에 내용이 맞는지 확인해 주세요.");
  } catch (error) {
    setStatus(error.message, "bad");
  } finally {
    submit.disabled = false;
    submit.textContent = "수업안 만들기";
    document.getElementById("result-title").focus(); // 모바일에서는 결과가 입력칸 아래에 있다.
  }
});
