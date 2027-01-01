// 구글 로그인과 보관함. 로그인하면 계정에, 아니면 이 브라우저에 저장한다.
const account = { user: null, clientId: "", failed: false };

// 실패하면 화면에 그대로 보여 줄 문장을 담은 Error를 던진다.
async function api(method, path, data, keepalive = false) {
  let response;
  try {
    response = await fetch(`/api/account/${path}`, {
      method,
      keepalive,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error("서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error?.message || `서버 오류입니다(${response.status}). 잠시 후 다시 시도하세요.`);
  return body;
}

account.ready = api("GET", "me").then(({ user, clientId }) => {
  account.user = user;
  account.clientId = clientId;
}, () => { account.failed = true; }).then(showAccount);

function showAccount() {
  const link = document.getElementById("account");
  link.hidden = !account.clientId;
  if (!account.user) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "plain";
  button.textContent = "로그아웃";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await store.flush();
      await api("POST", "logout");
      // 같은 컴퓨터를 쓰는 다음 사람에게 보이지 않게 이 탭의 내용도 지운다.
      for (const key of ["draft", "last", "other", "fill"]) memory.set(key, null);
      location.reload();
    } catch {
      button.textContent = "로그아웃하지 못했습니다";
      button.disabled = false;
    }
  });
  link.replaceWith(button);
}

/* 구글 로그인 버튼 */

// 앱 안에서 열리는 브라우저에서는 구글이 로그인을 막는다.
const inApp = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV| Line\//i.test(navigator.userAgent);

function showGoogleButton(box, onError) {
  if (inApp) {
    onError("앱 안의 브라우저에서는 구글 로그인을 쓸 수 없습니다. Safari나 Chrome에서 여세요.");
    return;
  }
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.onerror = () => onError("구글 로그인을 불러오지 못했습니다. 새로고침하세요.");
  script.onload = () => {
    google.accounts.id.initialize({
      client_id: account.clientId,
      callback: async ({ credential }) => {
        try {
          await api("POST", "login", { credential });
          location.reload();
        } catch (error) { onError(error.message); }
      },
    });
    const dark = document.documentElement.dataset.theme === "dark";
    google.accounts.id.renderButton(box, { theme: dark ? "filled_black" : "outline", size: "large", text: "signin_with", locale: "ko" });
  };
  document.head.append(script);
}

/* 보관함. 수업안 하나는 { id, savedAt, lesson, req } */

const local = {
  key: "lessons",
  read() {
    try {
      const list = JSON.parse(localStorage.getItem(this.key));
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  },
  write(list) {
    try { localStorage.setItem(this.key, JSON.stringify(list)); } catch { throw new Error("이 브라우저에 저장할 수 없습니다."); }
  },
};

const store = {
  items: [],
  waiting: new Map(), // 고치는 중이라 잠시 뒤에 보낼 수업안
  last: Promise.resolve(), // 앞의 요청이 끝난 뒤에 다음 요청을 보내 순서가 바뀌지 않게 한다

  send(...request) {
    const sent = this.last.then(() => api(...request));
    this.last = sent.catch(() => { /* 실패는 부른 쪽에서 알린다 */ });
    return sent;
  },

  load() {
    this.ready ??= account.ready.then(async () => {
      if (account.failed) throw new Error("계정을 확인하지 못했습니다. 새로고침하세요.");
      this.items = account.user ? (await api("GET", "lessons")).lessons : local.read();
    });
    return this.ready;
  },

  has(id) { return this.items.some((item) => item.id === id); },

  async put({ id, savedAt, lesson, req }, keepalive) {
    const item = { id, savedAt, lesson, req };
    if (account.user) {
      const request = ["PUT", `lessons/${id}`, { savedAt, lesson, req }, keepalive];
      await (keepalive ? api(...request) : this.send(...request)); // 화면을 닫을 때는 기다릴 시간이 없다.
    }
    else local.write([item, ...local.read().filter((other) => other.id !== id)].sort(newest));
    this.items = [item, ...this.items.filter((other) => other.id !== id)].sort(newest);
  },

  async remove(id) {
    clearTimeout(this.waiting.get(id)?.timer);
    this.waiting.delete(id);
    if (account.user) await this.send("DELETE", `lessons/${id}`);
    else local.write(local.read().filter((item) => item.id !== id));
    this.items = this.items.filter((item) => item.id !== id);
  },

  // 글자를 칠 때마다 서버를 부르지 않고, 손을 멈추면 마지막 내용을 한 번 보낸다.
  putSoon(item, onDone) {
    clearTimeout(this.waiting.get(item.id)?.timer);
    const send = (keepalive) => {
      this.waiting.delete(item.id);
      return this.put(item, keepalive).then(() => onDone(""), (error) => onDone(error.message));
    };
    this.waiting.set(item.id, { send, timer: setTimeout(send, account.user ? 800 : 0) });
  },

  flush(keepalive = false) {
    const all = [...this.waiting.values()];
    all.forEach(({ timer }) => clearTimeout(timer));
    return Promise.all(all.map(({ send }) => send(keepalive)));
  },
};

function newest(a, b) { return a.savedAt < b.savedAt ? 1 : -1; }

addEventListener("pagehide", () => store.flush(true));
