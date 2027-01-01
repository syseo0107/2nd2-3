// 수업안을 교안 모양의 A4 PDF 파일로 내려받는다: 표지, 과정 개요, 진행 흐름, 준비물, Step별 진행, 운영과 문제 해결.
// PDF 라이브러리를 쓰지 않는다. 한글 글꼴을 PDF에 넣으면 파일이 수 MB로 커지므로, 쪽을 그림으로 그린 뒤 PDF에 담는다.
// 그래서 PDF 안의 글자는 선택할 수 없다. 글자가 필요하면 '복사'나 '인쇄'를 쓴다.
const A4 = { width: 794, height: 1123, scale: 2, side: 64, top: 68, bottom: 1040 }; // 1인치에 96점 기준, 그림은 두 배로 선명하게
const INK = { navy: "#0b1f4b", ink: "#15191f", sub: "#4d5562", line: "#c3cad6", soft: "#f2f4f8", accent: "#e0115f", accentBg: "#fde7ef", warn: "#8a4b00", warnBg: "#fff3df", pink: "#ff7aa8", pale: "#dbe3f5" };
const DISPLAY = 'Paperlogy, Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const TEXT = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

/* 글꼴: PDF를 처음 저장할 때만 받는다. 받지 못하면 기기 글꼴로 그린다. */

const CDN = "https://cdn.jsdelivr.net/gh";
const PDF_FONTS = [
  ["Paperlogy", 700, `${CDN}/projectnoonnu/2408-3@1.0/Paperlogy-7Bold.woff2`],
  ["Paperlogy", 800, `${CDN}/projectnoonnu/2408-3@1.0/Paperlogy-8ExtraBold.woff2`],
  ["Pretendard", 400, `${CDN}/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/web/static/woff2/Pretendard-Regular.woff2`],
  ["Pretendard", 600, `${CDN}/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/web/static/woff2/Pretendard-SemiBold.woff2`],
];
const FONT_WAIT_MS = 10_000;
let fontsReady = null;

function loadPdfFonts() {
  const loading = PDF_FONTS.map(async ([family, weight, url]) => {
    document.fonts.add(await new FontFace(family, `url(${url})`, { weight }).load());
  });
  const wait = new Promise((done) => setTimeout(done, FONT_WAIT_MS));
  return Promise.race([Promise.allSettled(loading), wait]);
}

/* 쪽 그리기 */

// 낱말 단위로 줄을 바꾸고, 한 줄보다 긴 낱말만 글자 단위로 자른다. 마지막 줄에 낱말이 하나만 남으면 앞줄의 낱말을 하나 내린다.
function wrapLines(ctx, text, width) {
  const lines = [];
  for (const paragraph of glue(text).split("\n")) {
    const first = lines.length;
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const joined = line ? `${line} ${word}` : word;
      if (ctx.measureText(joined).width <= width) { line = joined; continue; }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        if (ctx.measureText(line + char).width > width) { lines.push(line); line = ""; }
        line += char;
      }
    }
    const above = lines.length > first ? lines.at(-1).split(" ") : [];
    if (above.length > 2 && line && !line.includes(" ")) {
      const moved = `${above.at(-1)} ${line}`;
      if (ctx.measureText(moved).width <= width) {
        lines[lines.length - 1] = above.slice(0, -1).join(" ");
        line = moved;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawLesson(lesson, req) {
  const pages = [];
  const left = A4.side;
  const inner = A4.width - A4.side * 2;
  let ctx, y;

  const addPage = (background = "#fff") => {
    const canvas = document.createElement("canvas");
    canvas.width = A4.width * A4.scale;
    canvas.height = A4.height * A4.scale;
    ctx = canvas.getContext("2d");
    ctx.scale(A4.scale, A4.scale);
    ctx.textBaseline = "middle";
    fill(0, 0, A4.width, A4.height, background);
    pages.push(ctx);
    y = A4.top;
  };
  const fill = (x, top, width, height, color, radius = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, top, width, height, radius);
    ctx.fill();
  };
  const room = (height) => { if (y + height > A4.bottom) addPage(); };

  // 글 한 덩어리의 줄과 높이를 미리 잰다. 그릴 자리가 충분한지 본 뒤에 그린다.
  const measure = (text, width, { size = 15, weight = 400, font = TEXT, color = INK.ink, leading = 1.7 } = {}) => {
    const style = `${weight} ${size}px ${font}`;
    ctx.font = style;
    const lines = wrapLines(ctx, text, width);
    const step = size * leading;
    return { lines, step, style, color, height: lines.length * step };
  };
  const draw = (block, x, top, align = "left") => {
    ctx.font = block.style;
    ctx.fillStyle = block.color;
    ctx.textAlign = align;
    block.lines.forEach((line, i) => ctx.fillText(line, x, top + block.step * (i + 0.5)));
    ctx.textAlign = "left";
  };
  // 쪽을 넘길 수 있는 본문
  const write = (text, options) => {
    const block = measure(text, inner, options);
    for (const line of block.lines) {
      room(block.step);
      draw({ ...block, lines: [line] }, left, y);
      y += block.step;
    }
  };
  const chapter = (number, title, keep = 120) => {
    const label = measure(number, inner, { size: 22, weight: 800, font: DISPLAY, color: INK.accent, leading: 1.3 });
    const labelWidth = ctx.measureText(number).width + 12;
    const heading = measure(title, inner - labelWidth, { size: 26, weight: 800, font: DISPLAY, color: INK.navy, leading: 1.25 });
    if (y > A4.top) y += 30;
    room(heading.height + 24 + keep);
    draw(label, left, y + 3);
    draw(heading, left + labelWidth, y);
    y += heading.height + 8;
    fill(left, y, inner, 3, INK.navy);
    y += 17;
  };
  const tags = (names) => {
    let x = left;
    for (const name of names) {
      const tag = measure(name, 9999, { size: 12.5, weight: 600, color: INK.navy });
      const width = ctx.measureText(name).width + 20;
      if (x > left && x + width > left + inner) { x = left; y += 32; }
      fill(x, y, width, 25, INK.soft, 13);
      draw(tag, x + 10, y + 2);
      x += width + 10;
    }
    y += 37;
  };
  const box = (label, text, { background, labelColor, color = INK.ink, bar }) => {
    const title = measure(label, inner - 32, { size: 13.5, weight: 700, font: DISPLAY, color: labelColor });
    const body = measure(text, inner - 32, { color });
    const height = title.height + body.height + 24;
    y += 10;
    room(height);
    fill(left, y, inner, height, background, 10);
    if (bar) fill(left, y, 4, height, bar);
    draw(title, left + 16, y + 10);
    draw(body, left + 16, y + 12 + title.height);
    y += height + 10;
  };

  /* 표지 */
  addPage(INK.navy);
  const coverX = 83;
  const coverWidth = A4.width - coverX * 2;
  y = 113;
  const put = (text, options, after) => {
    const block = measure(text, coverWidth, options);
    draw(block, coverX, y);
    y += block.height + after;
  };
  put(STYLE_NAMES[req.style], { size: 18, weight: 700, font: DISPLAY, color: INK.pink }, 12);
  put(lesson.title, { size: 46, weight: 800, font: DISPLAY, color: "#fff", leading: 1.25 }, 16);
  put(lesson.goal, { size: 19, color: INK.pale }, 34);
  const cells = lesson.blocks.slice(0, 3);
  const cellWidth = (coverWidth - 10 * (cells.length - 1)) / cells.length;
  const names = cells.map((b) => measure(b.name, cellWidth - 24, { size: 14, color: "#e8edf8", leading: 1.55 }));
  const cellHeight = Math.max(...names.map((n) => n.height)) + 52;
  cells.forEach((b, i) => {
    const x = coverX + i * (cellWidth + 10);
    ctx.strokeStyle = "rgba(255,255,255,.3)";
    ctx.beginPath();
    ctx.roundRect(x, y, cellWidth, cellHeight, 10);
    ctx.stroke();
    draw(measure(`Step ${i + 1}`, cellWidth, { size: 16, weight: 700, font: DISPLAY, color: "#fff" }), x + 12, y + 10);
    draw(names[i], x + 12, y + 38);
  });
  const facts = [["버전", "1.0"], ["수업 자료", lesson.materials.join(", ")], ["확인", "AI가 만든 초안입니다. 수업 전에 내용을 확인하세요."]]
    .filter(([, value]) => value)
    .map(([name, value]) => [measure(name, 105, { weight: 600, color: "#fff" }), measure(value, coverWidth - 117, { color: INK.pale })]);
  y = A4.height - 91 - facts.reduce((sum, [, value]) => sum + value.height + 8, 0);
  fill(coverX, y - 18, coverWidth, 1, "rgba(255,255,255,.25)");
  for (const [name, value] of facts) {
    draw(name, coverX, y);
    draw(value, coverX + 117, y);
    y += value.height + 8;
  }

  /* 과정 개요 */
  addPage();
  chapter("1", "과정 개요");
  tags([`대상: ${req.audience}`, `${req.minutes}분`, STYLE_NAMES[req.style]]);
  write("학습 목표", { size: 18, weight: 700, font: DISPLAY, color: INK.navy });
  write(lesson.goal);

  /* 진행 흐름 */
  chapter("2", "진행 흐름", 200);
  const count = lesson.blocks.length;
  const flowWidth = (inner - 6 * (count - 1)) / count;
  lesson.blocks.forEach((b, i) => {
    const x = left + i * (flowWidth + 6);
    fill(x, y, flowWidth, 56, INK.navy, 8);
    draw(measure(`Step ${i + 1}`, flowWidth, { size: 14, weight: 700, font: DISPLAY, color: "#fff" }), x + flowWidth / 2, y + 6, "center");
    draw(measure(`${b.minutes}분`, flowWidth, { size: 12.5, color: INK.pale }), x + flowWidth / 2, y + 29, "center");
  });
  y += 70;
  const columns = [85, 95, inner - 180];
  const row = (values, heading) => {
    const look = { size: 13.5, weight: heading ? 600 : 400 };
    const blocks = values.map((value, i) => measure(value, columns[i] - 16, look));
    const height = Math.max(...blocks.map((b) => b.height)) + 12;
    room(height);
    let x = left;
    blocks.forEach((b, i) => {
      if (heading) fill(x, y, columns[i], height, INK.soft);
      ctx.strokeStyle = INK.line;
      ctx.strokeRect(x, y, columns[i], height);
      draw(b, x + 8, y + 6);
      x += columns[i];
    });
    y += height;
  };
  row(["구분", "시간", "내용"], true);
  let at = 0;
  lesson.blocks.forEach((b, i) => {
    row([`Step ${i + 1}`, `${at}~${at + b.minutes}분`, b.name]);
    at += b.minutes;
  });

  /* 준비물 */
  if (lesson.materials.length) {
    chapter("3", "준비물", 40);
    for (const name of lesson.materials) write(`• ${name}`);
  }

  /* Step별 진행 */
  addPage();
  at = 0;
  lesson.blocks.forEach((b, i) => {
    // 한 Step의 설명과 강사 멘트가 두 쪽으로 갈라지지 않게 한다.
    const say = b.say ? measure(`“${b.say}”`, inner - 32).height + 67 : 0;
    chapter(`Step ${i + 1}`, b.name, Math.min(37 + measure(b.activity, inner).height + say, 800));
    tags([`${b.minutes}분`, `${at}~${at + b.minutes}분`]);
    write(b.activity);
    if (b.say) box("강사 멘트", `“${b.say}”`, { background: INK.soft, labelColor: INK.navy, bar: INK.navy });
    at += b.minutes;
  });
  if (lesson.question) box("발문", lesson.question, { background: INK.accentBg, labelColor: INK.accent });

  /* 운영과 문제 해결 */
  if (lesson.caution) {
    chapter(lesson.materials.length ? "4" : "3", "운영과 문제 해결");
    box("주의", lesson.caution, { background: INK.warnBg, labelColor: INK.warn, color: INK.warn });
  }

  pages.slice(1).forEach((page, i) => {
    ctx = page;
    const look = { size: 11.5, color: INK.sub };
    const title = measure(lesson.title, inner - 60, look);
    draw({ ...title, lines: title.lines.slice(0, 1) }, left, A4.height - 54);
    draw(measure(String(i + 2), 60, look), left + inner, A4.height - 54, "right");
  });
  return pages.map((page) => page.canvas);
}

/* PDF 파일 만들기 */

// PDF는 번호 붙은 객체들과, 각 객체가 파일의 몇 번째 바이트에서 시작하는지 적은 표로 이루어진다.
function buildPdf(images) {
  const encoder = new TextEncoder();
  const parts = [];
  const starts = [];
  let size = 0;
  const put = (data) => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (number, head, stream) => {
    starts[number] = size;
    put(`${number} 0 obj\n${head}\n`);
    if (stream) { put("stream\n"); put(stream); put("\nendstream\n"); }
    put("endobj\n");
  };

  put("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  images.forEach((jpeg, i) => {
    const page = 3 + i * 3;
    const draw = encoder.encode("q 595 0 0 842 0 0 cm /Im Do Q");
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ${page + 2} 0 R >> >> /Contents ${page + 1} 0 R >>`);
    object(page + 1, `<< /Length ${draw.length} >>`, draw);
    object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${A4.width * A4.scale} /Height ${A4.height * A4.scale} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  });
  const table = size;
  put(`xref\n0 ${starts.length}\n0000000000 65535 f \n`);
  for (const start of starts.slice(1)) put(`${String(start).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

async function savePdf(lesson, req) {
  fontsReady ??= loadPdfFonts();
  await fontsReady;
  const images = await Promise.all(drawLesson(lesson, req).map(async (canvas) => {
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    return new Uint8Array(await blob.arrayBuffer());
  }));
  const url = URL.createObjectURL(buildPdf(images));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${lesson.title.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60)}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
