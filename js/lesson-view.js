// 수업안 하나를 화면 요소로 만든다. AI가 쓴 글은 textContent로만 넣어 HTML로 실행되지 않게 한다.
const STYLE_NAMES = { explain: "설명", practice: "실습", discuss: "토론" };

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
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

function lessonView(lesson, req, buttons) {
  const box = el("article", "", "lesson");
  box.append(el("h3", lesson.title), el("p", `${req.audience} · ${req.minutes}분 · ${STYLE_NAMES[req.style]}`, "meta"), el("p", lesson.goal));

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
    text.append(el("h3", b.name), el("p", b.activity));
    if (b.say) text.append(el("p", `“${b.say}”`, "say"));
    row.append(el("span", `${at}~${at + b.minutes}분`, "mins"), text);
    plan.append(row);
    at += b.minutes;
  }
  box.append(band, plan);

  for (const [name, value] of [["준비물", lesson.materials.join(", ")], ["확인 질문", lesson.question], ["주의할 점", lesson.caution]]) {
    if (value) box.append(el("h4", name), el("p", value));
  }

  const actions = el("div", "", "actions");
  const copy = el("button", "글로 복사", "plain");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(lessonText(lesson, req));
      copy.textContent = "복사했어요";
    } catch {
      copy.textContent = "복사하지 못했어요";
    }
    setTimeout(() => { copy.textContent = "글로 복사"; }, 2000);
  });
  const pdf = el("button", "PDF로 저장", "plain");
  pdf.type = "button";
  pdf.addEventListener("click", async () => {
    pdf.disabled = true;
    pdf.textContent = "PDF 만드는 중";
    try {
      await savePdf(lesson, req);
      pdf.textContent = "저장했어요";
    } catch {
      pdf.textContent = "저장하지 못했어요";
    }
    setTimeout(() => { pdf.textContent = "PDF로 저장"; pdf.disabled = false; }, 2000);
  });
  const print = el("button", "인쇄", "plain");
  print.type = "button";
  print.addEventListener("click", () => {
    // 보관함처럼 수업안이 여러 개인 화면에서도 누른 것만 인쇄한다.
    document.querySelectorAll(".lesson").forEach((other) => other.classList.toggle("no-print", other !== box));
    window.print();
  });
  actions.append(pdf, copy, print, ...buttons);
  box.append(actions);
  return box;
}
