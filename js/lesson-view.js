// 수업안 하나를 화면 요소로 만든다. AI가 쓴 글은 textContent로만 넣어 HTML로 실행되지 않게 한다.
const STYLE_NAMES = { explain: "설명", practice: "실습", discuss: "토론" };

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function sentenceLine(text, className) {
  const line = el("p", "", className);
  line.append(...sentences(text));
  return line;
}

function lessonText(lesson, req) {
  const lines = [lesson.title, `${req.audience} / ${req.minutes}분 / ${STYLE_NAMES[req.style]}`, "", `목표: ${lesson.goal}`];
  if (lesson.materials.length) lines.push(`준비물: ${lesson.materials.join(", ")}`);
  let at = 0;
  for (const b of lesson.blocks) {
    lines.push("", `[${at}~${at + b.minutes}분] ${b.name}`, b.activity);
    if (b.say) lines.push(`강사: ${b.say}`);
    at += b.minutes;
  }
  if (lesson.question) lines.push("", `확인 질문: ${lesson.question}`);
  if (lesson.caution) lines.push(`주의할 점: ${lesson.caution}`);
  return lines.join("\n");
}

function textButton(text, onClick) {
  const node = el("button", text, "plain");
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

// item은 { lesson, req }, buttons는 덧붙일 버튼들을 돌려주는 함수. onChange를 주면 '고치기'를 쓸 수 있고, 고칠 때마다 item을 바꾼 뒤 부른다.
function lessonView(item, buttons, onChange) {
  const box = el("article", "", "lesson");
  const draw = () => box.replaceChildren(...readParts(item, box, buttons, onChange && edit));
  const edit = () => {
    const before = structuredClone({ lesson: item.lesson, req: item.req });
    box.replaceChildren(editForm(item, onChange, (keep) => {
      if (!keep) { Object.assign(item, before); onChange(); }
      draw();
      box.querySelector(".edit").focus();
    }));
    box.querySelector("textarea").focus();
  };
  draw();
  return box;
}

/* 읽는 화면 */

function readParts(item, box, buttons, edit) {
  const { lesson, req } = item;
  const head = el("div", "", "lesson-head");
  head.append(el("h3", glue(lesson.title)));
  if (edit) {
    const button = textButton("고치기", edit);
    button.classList.add("edit");
    head.append(button);
  }

  const band = el("ol", "", "band");
  band.setAttribute("aria-hidden", "true"); // 아래 목록에 같은 내용이 글로 있다.
  const plan = el("ol", "", "plan");
  let at = 0;
  for (const b of lesson.blocks) {
    const cell = el("li");
    cell.style.setProperty("--m", b.minutes);
    cell.append(el("b", String(b.minutes)));
    band.append(cell);

    const row = el("li");
    const text = el("div");
    text.append(el("h3", glue(b.name)), sentenceLine(b.activity));
    if (b.say) text.append(sentenceLine(`“${b.say}”`, "say"));
    row.append(el("span", `${at}~${at + b.minutes}분`, "mins"), text);
    plan.append(row);
    at += b.minutes;
  }

  const extra = [];
  for (const [name, value] of [["준비물", lesson.materials.join(", ")], ["확인 질문", lesson.question], ["주의할 점", lesson.caution]]) {
    if (value) extra.push(el("h4", name), sentenceLine(value));
  }

  const actions = el("div", "", "actions");
  const pdf = textButton("PDF로 저장", async () => {
    pdf.disabled = true;
    pdf.textContent = "PDF 만드는 중";
    try {
      await savePdf(item.lesson, item.req);
      pdf.textContent = "내려받았습니다";
    } catch {
      pdf.textContent = "저장하지 못했습니다";
    }
    setTimeout(() => { pdf.textContent = "PDF로 저장"; pdf.disabled = false; }, 2000);
  });
  const copy = textButton("복사", async () => {
    try {
      await navigator.clipboard.writeText(lessonText(item.lesson, item.req));
      copy.textContent = "복사했습니다";
    } catch {
      copy.textContent = "복사하지 못했습니다";
    }
    setTimeout(() => { copy.textContent = "복사"; }, 2000);
  });
  const print = textButton("인쇄", () => {
    // 보관함처럼 수업안이 여러 개인 화면에서도 누른 것만 인쇄한다.
    document.querySelectorAll(".lesson").forEach((other) => other.classList.toggle("no-print", other !== box));
    window.print();
  });
  actions.append(pdf, copy, print, ...buttons());

  return [head, el("p", glue(`${req.audience} · ${req.minutes}분 · ${STYLE_NAMES[req.style]}`), "meta"), sentenceLine(lesson.goal), band, plan, ...extra, actions];
}

/* 고치는 화면 */

function editField(parent, label, value, rows) {
  const wrap = el("label", label, "edit-field");
  const input = el("textarea");
  input.rows = rows;
  input.value = value;
  wrap.append(input);
  parent.append(wrap);
  return input;
}

function editForm(item, onChange, close) {
  const { lesson } = item;
  const chosen = item.req.minutes;
  const box = el("div", "", "editor");
  const title = editField(box, "제목", lesson.title, 1);
  const goal = editField(box, "목표", lesson.goal, 2);
  const steps = el("div");
  const total = el("p", "", "total");
  total.setAttribute("role", "status");
  box.append(steps);

  const addStep = (b) => {
    const step = el("fieldset", "", "edit-step");
    step.append(el("legend"));
    const minutesLabel = el("label", "시간(분)", "edit-field");
    const minutes = el("input");
    Object.assign(minutes, { type: "number", min: 1, max: 180, value: b.minutes, inputMode: "numeric" });
    minutesLabel.append(minutes);
    const row = el("div", "", "edit-row");
    step.fields = { name: editField(row, "단계 이름", b.name, 1) };
    row.append(minutesLabel);
    step.append(row);
    step.fields.minutes = minutes;
    step.fields.activity = editField(step, "하는 일", b.activity, 3);
    step.fields.say = editField(step, "할 말", b.say, 2);
    step.append(textButton("단계 지우기", () => {
      const next = step.nextElementSibling ?? step.previousElementSibling;
      step.remove();
      apply();
      next.querySelector("textarea").focus();
    }));
    steps.append(step);
    return step;
  };
  lesson.blocks.forEach(addStep);

  const more = textButton("단계 추가", () => {
    const step = addStep({ name: "", minutes: 5, activity: "", say: "" });
    apply();
    step.fields.name.focus();
  });
  const materials = el("div", "", "edit-rest");
  box.append(more, materials);
  const fields = {
    materials: editField(materials, "준비물 (쉼표로 구분)", lesson.materials.join(", "), 2),
    question: editField(materials, "확인 질문", lesson.question, 2),
    caution: editField(materials, "주의할 점", lesson.caution, 3),
  };

  // 적는 대로 바로 반영한다. 새로고침해도 고친 내용이 남는다.
  const apply = () => {
    const text = (input) => input.value.trim();
    const all = [...steps.children];
    all.forEach((step, i) => {
      step.querySelector("legend").textContent = `단계 ${i + 1}`;
      step.lastElementChild.hidden = all.length === 1;
    });
    const blocks = all.map(({ fields: f }, i) => ({
      name: text(f.name) || `단계 ${i + 1}`,
      minutes: Math.min(180, Math.max(1, Math.round(Number(f.minutes.value)) || 1)),
      activity: text(f.activity),
      say: text(f.say),
    }));
    const sum = blocks.reduce((n, b) => n + b.minutes, 0);
    total.textContent = sum === chosen ? `합계 ${sum}분` : `합계 ${sum}분 (처음 ${chosen}분)`;
    item.lesson = {
      title: text(title) || lesson.title,
      goal: text(goal),
      materials: text(fields.materials).split(",").map((m) => m.trim()).filter(Boolean),
      blocks,
      question: text(fields.question),
      caution: text(fields.caution),
    };
    item.req = { ...item.req, minutes: sum };
    onChange();
  };
  box.addEventListener("input", apply);
  apply();

  const actions = el("div", "", "actions edit-bar");
  const done = el("button", "완료", "button");
  done.type = "button";
  done.addEventListener("click", () => close(true));
  actions.append(total, done, textButton("취소", () => close(false)));
  box.append(actions);
  return box;
}
