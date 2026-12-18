/* Plan spokoju: wspólna logika czterech modułów.
   Wszystkie obliczenia wykonują się lokalnie w przeglądarce. */

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  /* Separator tysięcy zawsze co trzy cyfry, także przy kwotach poniżej
     10 000 zł: polskie locale samo pomija spację w „8000”. */
  const groupDigits = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  const money = (n) => groupDigits(String(Math.round(n))) + " zł";
  const num = (value) => {
    if (typeof value === "number") return isFinite(value) ? Math.max(0, value) : 0;
    const parsed = parseFloat(String(value || "").replace(/\s|\u00a0/g, "").replace(",", "."));
    return isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const inputMoney = (n) => (n ? groupDigits(String(Math.round(n))) : "");
  /* Wpisywana kwota od razu dostaje separator tysięcy, a kursor zostaje
     przy tej samej cyfrze, żeby edycja w środku liczby nie skakała. */
  const formatMoneyTyping = (el) => {
    const raw = el.value;
    const caret = el.selectionStart == null ? raw.length : el.selectionStart;
    const digitsBefore = (raw.slice(0, caret).match(/\d/g) || []).length;
    const digits = raw.replace(/\D/g, "");
    const out = digits ? groupDigits(digits) : "";
    el.value = out;
    if (document.activeElement !== el) return;
    let pos = 0;
    let seen = 0;
    while (pos < out.length && seen < digitsBefore) {
      if (/\d/.test(out[pos])) seen += 1;
      pos += 1;
    }
    el.setSelectionRange(pos, pos);
  };

  /* W wynikach każde zdanie zaczynamy od nowej linii. Zawinięcie w środku
     zdania potrafiło zostawić samą kwotę w wierszu i zmienić odbiór tekstu.
     Skróty typu „np.” czy „m.in.” nie łamią linii, bo po kropce nie ma tam
     wielkiej litery. `sentenceBreak` działa na gotowym HTML, `sentenceLines`
     najpierw zabezpiecza zwykły tekst. */
  const sentenceBreak = (html) => String(html || "").replace(/([.!?])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ„<])/g, "$1<br>");
  const escapeText = (text) => String(text || "").replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  const sentenceLines = (text) => sentenceBreak(escapeText(text));

  /* Duża liczba na wyjściu z modułu: liczy się w górę, żeby wynik był nagrodą,
     a nie kolejnym wierszem tabeli. Przy ograniczonym ruchu pokazujemy od razu. */
  function countUp(el, to, format, duration = 900) {
    if (!el) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = Math.max(0, Number(to) || 0);
    if (reduce || !target) {
      el.textContent = format(target);
      return;
    }
    const start = performance.now();
    function frame(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = format(target * eased);
      if (progress < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* Pierścień pokrycia w module 3 liczy się razem z dużą kwotą. */
  function animateRing(el, pct) {
    if (!el) return;
    const val = $("b", el);
    const target = Math.max(0, Math.min(100, Number(pct) || 0));
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !target) {
      el.style.setProperty("--pct", String(target));
      if (val) val.textContent = Math.round(target) + "%";
      return;
    }
    const start = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - start) / 900);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = target * eased;
      el.style.setProperty("--pct", v.toFixed(1));
      if (val) val.textContent = Math.round(v) + "%";
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* =========================================================
     Zdarzenia: nazwa, strona, wariant testu, źródło.
     Bez cookies, bez identyfikatorów, bez odpowiedzi klienta.
     ========================================================= */

  const EVENTS_KEY = "planSpokoju.zdarzenia";
  const MAX_EVENTS = 300;

  function readEvents() {
    try {
      return JSON.parse(localStorage.getItem(EVENTS_KEY) || "[]");
    } catch (error) {
      return [];
    }
  }

  /* Wariant testu A/B czytamy z adresu (?ab=b) i trzymamy w karcie, żeby
     kolejne strony pokazywały ten sam układ. Domyślnie wariant A. */
  function abVariant() {
    try {
      const saved = sessionStorage.getItem("planSpokoju.ab");
      if (saved) return saved;
      const fromUrl = new URLSearchParams(location.search).get("ab");
      const variant = fromUrl === "b" ? "b" : "a";
      sessionStorage.setItem("planSpokoju.ab", variant);
      return variant;
    } catch (error) {
      return "a";
    }
  }

  function track(name, extra) {
    const row = Object.assign({
      n: name,
      t: new Date().toISOString().slice(0, 16).replace("T", " "),
      p: (document.body && document.body.dataset.page) || "index",
      ab: abVariant(),
    }, extra || {});

    try {
      const list = readEvents();
      list.push(row);
      localStorage.setItem(EVENTS_KEY, JSON.stringify(list.slice(-MAX_EVENTS)));
    } catch (error) { /* tryb prywatny: zdarzenia zostają w pamięci karty */ }
    (window.planSpokojuEvents = window.planSpokojuEvents || []).push(row);

    /* Zbiorczy endpoint ustawia się jednym wpisem, bez biblioteki i bez
       cookies: window.PLAN_ANALYTICS_ENDPOINT = "https://..."; */
    const endpoint = window.PLAN_ANALYTICS_ENDPOINT;
    if (!endpoint) return;
    try {
      const body = JSON.stringify(row);
      if (navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: "text/plain;charset=UTF-8" }));
      } else {
        fetch(endpoint, { method: "POST", body, keepalive: true, mode: "no-cors" });
      }
    } catch (error) { /* brak sieci: zdarzenie zostaje lokalnie */ }
  }

  /* Wynik pokazujemy raz na moduł, żeby nie dublować zdarzenia przy każdej
     zmianie kwoty. */
  const trackedResults = {};
  function trackResult(n) {
    if (trackedResults[n]) return;
    trackedResults[n] = true;
    track("result_shown", { n });
  }

  function captureSource() {
    try {
      const src = new URLSearchParams(location.search).get("src");
      if (src) saveData({ src: String(src).slice(0, 40) });
    } catch (error) { /* adres bez parametrów */ }
  }

  /* ---------- Szybki wynik na stronie głównej ---------- */

  /* Trzy liczby i jedno kliknięcie. Domyślnie liczymy 24 miesiące bez dochodu,
     tak jak domyślny scenariusz poważnego zachorowania w module 3. Klient może
     zmienić ten okres, bo choroba trwa różnie. */
  const QUICK_MONTHS = 24;
  const QUICK_MONTHS_MAX = 120;

  function quickNumbers(expenses, coverage, savings, months = QUICK_MONTHS) {
    const need = expenses * months;
    const gap = Math.max(0, need - Math.min(savings, need) - coverage);
    return { need, gap, months, yearsOfExpenses: expenses > 0 ? gap / (expenses * 12) : 0 };
  }

  /* „24 miesiące”, „1 miesiąc”, „5 miesięcy”: odmiana po liczbie. */
  const monthsText = (months) => `${months} ${plural(months, "miesiąc", "miesiące", "miesięcy")}`;

  const decimal = (value) => String(value.toFixed(1)).replace(".", ",");

  /* Lata wydatków mówimy po ludzku, zaokrąglone do pół roku: „prawie pół
     roku”, „pół roku”, „ponad pół roku”, aż do „dwa lata”. Liczba „2,0 roku”
     brzmi jak wyliczenie, a nie jak odpowiedź. Pełne dwa lata wychodzą przy
     zerowej ochronie i zerowych oszczędnościach. */
  const YEARS_PHRASES = [
    [6, "pół roku"],
    [12, "rok"],
    [18, "półtora roku"],
    [24, "dwa lata"],
  ];

  function yearsPhrase(years) {
    const months = years * 12;
    let i = Math.round(months / 6);
    if (i < 1) i = 1;
    if (i > YEARS_PHRASES.length) i = YEARS_PHRASES.length;
    const [target, label] = YEARS_PHRASES[i - 1];
    const diff = months - target;
    if (Math.abs(diff) < 0.5) return label;
    return (diff < 0 ? "prawie " : "ponad ") + label;
  }

  /* =========================================================
     Postęp i odblokowywanie modułów
     ========================================================= */

  const KEY = "planSpokoju.v2";
  /* Link do kalendarza (Calendly lub podobna aplikacja). Gdy jest pusty,
     strona pokazuje dawny wybór dnia i przedziału godzin. */
  const BOOKING_URL = "";
  const PAGES = {
    1: "modul-1-ryzyko.html",
    2: "modul-2-wydatki.html",
    3: "modul-3-luka.html",
    4: "modul-4-zdolnosc.html",
  };
  const NAMES = {
    1: "analiza ryzyka",
    2: "analiza wydatków",
    3: "analiza ochrony",
    4: "zdolność ubezpieczeniowa",
  };
  const PAGE_NUM = { risk: 1, expenses: 2, gap: 3, capacity: 4 };

  let store = loadStore();

  /* Imię na wejściu do modułu: tytuł zaczyna się od klienta, nie od formularza. */
  function paintModuleName() {
    const first = String((store && store.data && store.data.name) || "").trim().split(/\s+/)[0];
    $$("h1[data-question]").forEach((h) => {
      const q = h.dataset.question;
      h.textContent = first ? `${first}, ${q.charAt(0).toLowerCase()}${q.slice(1)}` : q;
    });
  }

  /* ---------- Płeć klienta do odmiany zwrotów ---------- */

  /* Imiona męskie zakończone na -a, których nie traktujemy jak żeńskich. */
  const MALE_NAMES_WITH_A = new Set(["kuba", "barnaba", "bonawentura", "kosma", "jarema", "dyzma", "żegota"]);

  function clientGender() {
    /* Zaznaczona płeć ma pierwszeństwo przed zgadywaniem z imienia. */
    const chosen = store && store.data && store.data.gender;
    if (chosen === "f" || chosen === "m") return chosen;
    const name = String((store && store.data && store.data.name) || "").trim().toLowerCase();
    if (!name) return "";
    const first = name.split(/\s+/)[0];
    if (MALE_NAMES_WITH_A.has(first)) return "m";
    return /a$/.test(first) ? "f" : "m";
  }

  /* g("zaznaczyłeś", "zaznaczyłaś") zwraca formę zgodną z imieniem z modułu 1. */
  const g = (male, female) => (clientGender() === "f" ? female : male);

  /* Polska odmiana po liczbie: 1 czynnik, 2 czynniki, 5 czynników, 12 czynników,
     22 czynniki. Liczby 12–14 to wyjątek, dlatego patrzymy na dwie ostatnie cyfry. */
  function plural(n, one, few, many) {
    const abs = Math.abs(Number(n) || 0);
    if (abs === 1) return one;
    const last = abs % 10;
    const lastTwo = abs % 100;
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
    return many;
  }

  /* Dopóki strona jest w budowie, przejście z ekranu startowego dalej wymaga
     hasła (brama w gate.js). Ekran priorytetów pyta o hasło zawsze, dlatego
     wołający może poprosić o bramę także wtedy, gdy przeglądarka już ją zna. */
  function gateThen(action, options) {
    const force = !!(options && options.force);
    if (window.planGate && (!window.planGate.isUnlocked() || force)) {
      window.planGate.require(action, options);
      return;
    }
    action();
  }

  /* Priorytety z ekranu powitalnego muszą wracać w wynikach. Inaczej użytkownik
     wykonuje pracę, której produkt nigdzie nie używa. */
  const PRIORITY_NOTES = {
    plan: (label) =>
      `${g("Zacząłeś", "Zaczęłaś")} od „${label}”, dlatego plan poniżej ustawiamy wokół tej potrzeby.`,
  };

  const topPriority = () => (priorities()[0] || "");

  function paintPriorityNote(host, where) {
    if (!host) return;
    const label = topPriority();
    const old = $(".priority-note", host);
    if (!label || !PRIORITY_NOTES[where]) {
      if (old) old.remove();
      return;
    }
    const note = old || document.createElement("p");
    note.className = "priority-note";
    note.textContent = PRIORITY_NOTES[where](label);
    if (!old) host.insertBefore(note, host.firstChild);
  }

  /* Elementy z data-gender="forma męska|forma żeńska" podmieniamy przy starcie. */
  function paintGender() {
    $$("[data-gender]").forEach((el) => {
      const parts = el.dataset.gender.split("|");
      if (parts.length !== 2) return;
      el.textContent = clientGender() === "f" ? parts[1] : parts[0];
    });
  }


  /* ---------- Pasek telefonu po wyniku (widoczny tylko na wąskim ekranie) ---------- */

  function showCallBar() {
    const bar = $("#call-bar");
    if (!bar) return;
    bar.hidden = false;
  }

  function initCallBar() {
    const bar = $("#call-bar");
    if (!bar) return;
    const close = $(".call-bar-close", bar);
    if (close) close.addEventListener("click", () => { bar.hidden = true; });
  }

  /* ---------- Link do wyników: kwoty w adresie, bez serwera ---------- */

  /* Kodujemy tylko liczby: wydatki, lukę, pokrycie, scenariusze i ścieżkę.
     Bez imienia, wieku i danych kontaktowych. */
  function resultCode() {
    const d = store.data;
    if (!d.expensesTotal && !d.gap && !d.capacity) return "";
    const payload = {
      v: 1,
      e: Math.round(d.expensesTotal || 0),
      c: Math.round((d.gap && d.gap.capitalGap) || 0),
      p: Math.round((d.gap && d.gap.coveragePct) || 0),
      s: ((d.gap && d.gap.scenarios) || []).map((s) => [s.name, Math.round(s.need), Math.round(s.gap), s.years]),
      k: d.capacity ? d.capacity.level : "",
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeResult(code) {
    const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /* Doradca, który dostaje link, widzi te same liczby bez sięgania do
     przeglądarki klienta. */
  function renderSharedResult() {
    const host = $("#shared-result");
    if (!host) return;
    const match = /^#w=(.+)$/.exec(window.location.hash);
    if (!match) return;
    let data = null;
    try { data = decodeResult(match[1]); } catch (error) { return; }
    if (!data || data.v !== 1) return;

    const tiles = [
      ["Wydatki miesięczne", data.e ? money(data.e) : "brak danych"],
      ["Luka w ochronie", data.c ? money(data.c) : "brak danych"],
      ["Pokrycie potrzeb", data.p ? data.p + "%" : "brak danych"],
      ["Ścieżka wniosku", data.k && CAPACITY_META[data.k] ? CAPACITY_META[data.k].label : "brak danych"],
    ];
    const grid = $("#shared-result-grid");
    if (grid) {
      grid.innerHTML = tiles.map(([label, value]) =>
        `<div class="shared-tile"><small>${label}</small><b>${value}</b></div>`).join("");
    }
    const note = $("#shared-result-note");
    const rows = (data.s || []).filter((row) => row[1] > 0);
    if (note) {
      note.textContent = rows.length
        ? "Scenariusze: " + rows.map(([name, need, gap]) =>
          `${name}, potrzeba ${money(need)}, luka ${money(gap)}`).join(". ") + "."
        : "";
    }
    host.hidden = false;
  }

  function loadStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
      const loaded = { progress: raw.progress || {}, data: raw.data || {} };

      // Moduł 1 nie liczy już punktów. Stary wynik procentowy usuwamy,
      // żeby nie wracał w podsumowaniu dla doradcy.
      if (loaded.data.risk && !Array.isArray(loaded.data.risk.groups)) {
        delete loaded.data.risk;
        delete loaded.progress[1];
        try {
          localStorage.setItem(KEY, JSON.stringify(loaded));
        } catch {
          /* brak dostępu do localStorage, działamy dalej bez zapisu */
        }
      }

      return loaded;
    } catch {
      return { progress: {}, data: {} };
    }
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch {
      /* tryb prywatny: postęp nie zostanie zapisany, strona nadal działa */
    }
  }

  /* Ukończenie kroku poznajemy nie tylko po zapisanej fladze, ale też po jego
     danych. Dzięki temu krok nie blokuje się, gdy zapis flagi nie doszedł
     (np. po wyczyszczeniu części pamięci przeglądarki). */
  const hasStepData = (n) => {
    const d = store.data || {};
    /* Wynik musi mieć sens, a nie tylko istnieć jako pusty obiekt. Dzięki
       temu stary lub częściowy zapis nie udaje ukończonego kroku. */
    if (n === 1) return !!(d.risk && Array.isArray(d.risk.groups) && d.risk.groups.length);
    if (n === 2) {
      // Liczy się wysłany wynik, a nie same wpisywane kwoty.
      return !!((Number(d.expensesTotal) || 0) > 0 || (d.expensesByCategory && Object.keys(d.expensesByCategory).length));
    }
    if (n === 3) return !!(d.gap && Array.isArray(d.gap.scenarios) && d.gap.scenarios.length);
    if (n === 4) return !!(d.capacity && d.capacity.level);
    return false;
  };
  /* Sam wpis w progress nie wystarczy: ukończenie liczy się z wyniku.
     Stara flaga bez danych nie pokaże „4 z 4” ani przycisku planu. */
  const isDone = (n) => hasStepData(n);
  /* Moduły nie są już zamykane. Kolejność zostaje rekomendacją: krok bez
     danych z poprzedniego etapu działa, tylko liczy mniej dokładnie. */
  const isUnlocked = () => true;
  const doneCount = () => [1, 2, 3, 4].filter(isDone).length;

  /* Plan zbiera wyniki wszystkich czterech kroków. Sprawdzamy je po danych,
     a nie po samej fladze postępu: ominięty albo niepełny moduł nie może
     otworzyć planu z brakującym wynikiem. */
  const STEP_SHORT = { 1: "ryzyko", 2: "wydatki", 3: "ochrona", 4: "ocena" };
  const missingSteps = () => [1, 2, 3, 4].filter((n) => !hasStepData(n));

  function planBlockedMessage() {
    const missing = missingSteps();
    if (!missing.length) return "";
    const labels = missing.map((n) => `kroku ${n} (${STEP_SHORT[n]})`);
    const list = labels.length === 1
      ? labels[0]
      : labels.slice(0, -1).join(", ") + " i " + labels[labels.length - 1];
    return `Plan zbiera wyniki wszystkich czterech kroków. Brakuje jeszcze ${list}. Otworzy się, gdy je przejdziesz.`;
  }

  function complete(n) {
    // Flagę zapisujemy zawsze, także gdy dane kroku już istnieją.
    if (!store.progress[n]) {
      store.progress[n] = true;
      persist();
    }
    track("step_done", { n });
    paintChrome();
  }

  function saveData(patch) {
    Object.assign(store.data, patch);
    persist();
  }

  /* Udział wydatków, które zostają po Twojej stronie. Domyślnie 100%:
     singiel i jedyny żywiciel nic nie zmieniają. Suwak w module 2 pozwala
     zmniejszyć udział do 50% co 5%. */
  const sharePctOf = (data) => {
    const raw = Number((data || store.data || {}).sharePct);
    if (!isFinite(raw) || raw <= 0) return 100;
    return clamp(Math.round(raw / 5) * 5, 50, 100);
  };
  const protectedExpenses = (data) => {
    const d = data || store.data || {};
    const total = Number(d.expensesTotal) || 0;
    return Math.round((total * sharePctOf(d)) / 100);
  };
  const protectedExpensesInfo = (data) => {
    const d = data || store.data || {};
    const full = Math.round(Number(d.expensesTotal) || 0);
    const pct = sharePctOf(d);
    return { full, pct, part: Math.round((full * pct) / 100) };
  };

  /* Wzrost i waga są potrzebne w module 1 i w module 4. Zapisujemy je po
     każdej zmianie, żeby kolejność modułów nie zmuszała do wpisywania ich
     dwa razy. */
  function saveBody(height, weight) {
    const h = Math.round(+height);
    const w = Math.round(+weight * 10) / 10;
    if (!(h >= 120) || !(w >= 35)) return;
    const body = store.data.body || {};
    if (body.height === h && body.weight === w) return;
    saveData({ body: { height: h, weight: w } });
  }

  function firstIncomplete() {
    let n = 1;
    while (n < 4 && isDone(n)) n++;
    return n;
  }

  function paintChrome() {
    const current = PAGE_NUM[document.body.dataset.page] || 0;

    /* Pytanie o długą chorobę stoi na pierwszym ekranie, zanim padnie imię.
       Dlatego mówi ogólnie, bez imienia. Imię pojawia się dopiero przy
       pytaniu o priorytety. Czas trwania podajemy szeroko (wiele miesięcy
       lub kilka lat), żeby pytanie nie zamykało się na jednym scenariuszu. */
    const quickTitle = $("#quick-title");
    if (quickTitle) {
      quickTitle.textContent = "Gdyby choroba wyłączyła Cię z pracy na wiele miesięcy lub kilka lat, ile pieniędzy brakuje Ci do spokoju?";
    }

    /* Górny pasek pokazuje tylko, gdzie klient jest. Ukończenie modułów
       widać na planszy z krokami, więc nic nie sugeruje tu z góry wybranego
       kroku. */
    /* Ukończony moduł dostaje ptaszek przy swojej numeracji w nagłówku. */
    const eyebrow = $(".module-eyebrow");
    if (eyebrow) {
      const finished = current > 0 && isDone(current);
      eyebrow.classList.toggle("is-done", finished);
      const badge = $(".module-done", eyebrow);
      if (badge) badge.hidden = !finished;
    }

    $$("[data-step]").forEach((link) => {
      const n = +link.dataset.step;
      link.classList.toggle("is-current", n === current);
      link.classList.remove("is-done");
      link.classList.toggle("is-locked", !isUnlocked(n));
    });

    const done = doneCount();
    const planReady = missingSteps().length === 0;

    paintModuleName();

    /* Skrót do planu w nagłówku pojawia się dopiero po czwartym kroku:
       wcześniej nie ma czego pokazać. Plan wymaga wyników wszystkich kroków. */
    const planLink = $("#topbar-plan");
    if (planLink) planLink.hidden = !planReady;

    const fill = $("#progress-fill");
    if (fill) fill.style.width = (done / 4) * 100 + "%";
    const pct = $("#progress-pct");
    if (pct) {
      pct.textContent = done === 0
        ? "Zaczynamy od pierwszego kroku"
        : `${done} z 4 kroków za Tobą`;
    }
    /* Po czwartym kroku zamiast czasu do końca pokazujemy mocny przycisk
       z gotowym planem. Sam tekst „plan gotowy” ginął w pasku. */
    const planBtn = $("#progress-plan");
    if (planBtn) planBtn.hidden = !planReady;

    const eta = $("#progress-eta");
    if (eta) {
      eta.hidden = done === 4;
      eta.textContent = [
        "około 15 minut do planu",
        "zostało około 10 minut",
        "zostało około 6 minut",
        "zostało 3 do 5 minut",
        "plan gotowy",
      ][done];
    }

    const track = $("#progress-track");
    if (track) track.setAttribute("aria-valuenow", String(done));

    $$("[data-tile]").forEach((tile) => {
      const n = +tile.dataset.tile;
      const finished = isDone(n);

      tile.classList.remove("is-locked");
      tile.classList.toggle("is-done", finished);
      tile.dataset.locked = "";

      const state = $("[data-tile-state]", tile);
      const cta = $("[data-tile-cta]", tile);
      if (finished) {
        state.textContent = "Ukończony";
        cta.textContent = "Zobacz wynik";
      } else {
        state.textContent = "Wybierz";
        cta.textContent = "Zacznij tutaj";
      }
    });

    /* Pasek „Wdrożenie planu” mówi, co czeka po czwartym kroku. Na stronie
       z kafelkami pokazujemy go dopiero, gdy plan jest gotowy: wcześniej
       zdradzał wynik, zanim klient go policzył. */
    const planBand = $("#plan-band");
    if (planBand) planBand.hidden = !planReady;

    const over = $("#start-over");
    if (over) over.hidden = done === 0;
  }

  /* Miękka bramka: moduł nigdy nie jest zamknięty. Pokazujemy ją tylko tam,
     gdzie krok naprawdę korzysta z wcześniejszych danych, i mówimy wprost
     z których. Moduł 2 (wydatki) i moduł 4 (ocena zdrowia) są niezależne:
     nie ma czego uzupełniać, więc żadnej bramki w nich nie ma. */
  const DEPENDS = {
    3: {
      on: 2,
      text: "<b>Ten krok liczy z miesięcznych wydatków z modułu 2.</b> Najpierw policz wydatki, a potem wróć tutaj: bez tej kwoty nie policzymy ochrony.",
    },
  };

  function initSoftGate(n) {
    const dep = DEPENDS[n];
    if (!dep || isDone(dep.on)) return;
    const wrap = $(".module .wrap") || $("#module-body");
    if (!wrap) return;
    const note = document.createElement("aside");
    note.className = "soft-gate";
    note.innerHTML = [
      `<p>${dep.text}</p>`,
      `<a class="soft-gate-link" href="${PAGES[dep.on]}">Przejdź do modułu ${dep.on}: ${NAMES[dep.on]} →</a>`,
    ].join("");
    const head = $(".module-head", wrap);
    wrap.insertBefore(note, head || wrap.firstChild);
  }

  /* =========================================================
     MODUŁ 1: ryzyko zdrowotne
     Ocena jakościowa: liczy się obecność czynnika, nie procent.
     ========================================================= */

  const RISK_FACTORS = {
    smoking: {
      label: "Palenie tytoniu",
      short: "palenie tytoniu",
      head: "Największy czynnik, który możesz zmienić.",
      note: "Palenie to jeden z najsilniejszych czynników ryzyka nowotworów (m.in. płuca, jamy ustnej, pęcherza) oraz zawału i udaru.",
    },
    alcohol: {
      label: "Alkohol",
      short: "alkohol",
      head: "Nie ma dawki, która nie podnosi ryzyka.",
      note: "Każda dawka alkoholu zwiększa ryzyko nowotworów, m.in. jamy ustnej, przełyku, wątroby, jelita grubego i piersi. Bezpieczny poziom nie został ustalony. Przy zawale i udarze znaczenie ma ilość i tryb picia.",
      noteMale: "Każda dawka alkoholu zwiększa ryzyko nowotworów, m.in. jamy ustnej, przełyku, wątroby i jelita grubego. Bezpieczny poziom nie został ustalony. Przy zawale i udarze znaczenie ma ilość i tryb picia.",
    },
    overweight: {
      label: "Nadwaga lub otyłość",
      short: "nadwaga",
      head: "Nadmiar tłuszczu zwiększa ryzyko kilkunastu nowotworów.",
      note: "Nadmiar tkanki tłuszczowej zwiększa ryzyko m.in. raka jelita grubego, piersi po menopauzie i nerki, a także zawału i udaru.",
      noteMale: "Nadmiar tkanki tłuszczowej zwiększa ryzyko m.in. raka jelita grubego i nerki, a także zawału i udaru.",
    },
    processed: {
      label: "Wysoko przetworzone jedzenie",
      short: "przetworzone jedzenie",
      head: "Liczba dodatków mówi więcej niż sam produkt.",
      note: "Wysoko przetworzone jedzenie, czyli gotowe dania, chipsy i wędliny z azotynami, ma związek z rakiem jelita grubego. Znaczenie mają dodatki, przede wszystkim azotyn sodu (E250): mogą z niego powstawać związki, które IARC uznaje za prawdopodobnie rakotwórcze. Wędlina bez azotynów albo garść solonych pestek dyni nie należą do tej grupy. Im rzadziej sięgasz po gotowe dania i chipsy, tym mniej tego narażenia.",
    },
    sweets: {
      label: "Słodycze i słodzone napoje",
      short: "słodycze i słodzone napoje",
      head: "Cukier działa głównie przez nadwagę.",
      note: "Cola, energetyki i słodycze same nie są potwierdzonymi czynnikami rakotwórczymi. Sprzyjają nadwadze, a otyłość zwiększa ryzyko kilkunastu nowotworów i chorób serca.",
    },
    frying: {
      label: "Smażenie na wielokrotnie używanym oleju",
      short: "smażenie i frytura",
      head: "Stary olej zmienia skład tłuszczu.",
      note: "Dowody są ograniczone i zależą od sposobu smażenia. Olej wielokrotnie podgrzewany tworzy tłuszcze trans, które podnoszą zły cholesterol i ryzyko zawału. Z przegrzanego tłuszczu uwalnia się akroleina, drażniąca drogi oddechowe. W frytkach i chipsach powstaje akrylamid, który IARC uznaje za prawdopodobnie rakotwórczy u ludzi. Świeży olej i niższa temperatura zmniejszają ten problem.",
    },
    inactivity: {
      label: "Mało ruchu",
      short: "mało ruchu",
      head: "Ruch działa na wszystkie trzy obszary.",
      note: "Brak regularnej aktywności zwiększa ryzyko raka jelita grubego i piersi oraz zawału i udaru.",
      noteMale: "Brak regularnej aktywności zwiększa ryzyko raka jelita grubego oraz zawału i udaru.",
    },
    shortSleep: {
      label: "Krótki sen",
      short: "krótki sen",
      head: "Sen poniżej 7 godzin podnosi ciśnienie.",
      note: "Sen krótszy niż 7 godzin wiąże się z wyższym ryzykiem nadciśnienia, zawału i udaru.",
    },
    stress: {
      label: "Przewlekły stres",
      short: "przewlekły stres",
      head: "Przewlekły stres psuje sen i podnosi ciśnienie.",
      note: "Przewlekły stres wiąże się z wyższym ryzykiem chorób sercowo-naczyniowych, częściowo przez ciśnienie krwi, sen i nawyki.",
    },
    nightShift: {
      label: "Praca zmianowa w nocy",
      short: "praca nocna",
      head: "Noc zaburza sen i gospodarkę hormonalną.",
      note: "IARC klasyfikuje pracę nocną jako prawdopodobnie rakotwórczą (grupa 2A). Dowody u ludzi są ograniczone i dotyczą głównie raka piersi i prostaty. Praca nocna wpływa też na sen i ciśnienie.",
      noteFemale: "IARC klasyfikuje pracę nocną jako prawdopodobnie rakotwórczą (grupa 2A). Dowody u ludzi są ograniczone i dotyczą głównie raka piersi. Praca nocna wpływa też na sen i ciśnienie.",
      noteMale: "IARC klasyfikuje pracę nocną jako prawdopodobnie rakotwórczą (grupa 2A). Dowody u ludzi są ograniczone i dotyczą głównie raka prostaty. Praca nocna wpływa też na sen i ciśnienie.",
    },
    pesticides: {
      label: "Pestycydy, herbicydy, opryski",
      short: "pestycydy",
      head: "Dotyczy wybranych substancji, nie każdego oprysku.",
      note: "Dla wybranych substancji, między innymi glifosatu i malationu, IARC wskazuje prawdopodobny związek z chłoniakiem nieziarniczym. To nie dotyczy każdego preparatu.",
    },
    airRadon: {
      label: "Smog, spaliny lub radon w domu",
      short: "powietrze i radon",
      head: "Radon w domu nie ma zapachu.",
      note: "Zanieczyszczenie powietrza i radon to potwierdzone przyczyny raka płuca (IARC grupa 1). Radon i palenie działają łącznie, dając efekt większy niż osobno.",
    },
    workDust: {
      label: "Azbest, pył krzemionkowy, spaliny diesla",
      short: "pyły i azbest",
      head: "Pyły z pracy zostają w płucach na lata.",
      note: "To potwierdzone przyczyny raka płuca (IARC grupa 1). Azbest dodatkowo powoduje międzybłoniaka. Znaczenie ma stałe narażenie w pracy.",
    },
    familyCancer: {
      label: "Nowotwór w rodzinie przed 50. rokiem życia",
      short: "nowotwór w rodzinie",
      head: "Rodzinna historia to nie wyrok, ale warto ją znać.",
      note: "Nowotwór u rodzica, rodzeństwa lub dziecka przed 50. rokiem życia zwiększa ryzyko zachorowania. Część takich przypadków wiąże się z dziedziczonymi mutacjami, na przykład BRCA1, BRCA2 albo zespołem Lyncha. Wiedza o nich pozwala wcześniej zacząć badania kontrolne.",
    },
    familyHeart: {
      label: "Zawał lub udar u rodzica albo rodzeństwa w młodym wieku",
      short: "choroby serca w rodzinie",
      head: "Wczesny zawał w rodzinie zmienia punkt startu.",
      note: "Zawał lub udar u rodzica albo rodzeństwa przed 55. rokiem życia (mężczyźni) lub 65. (kobiety) to uznany czynnik ryzyka chorób sercowo-naczyniowych. Część rodzin obciąża wysoki cholesterol dziedziczony, czyli hipercholesterolemia rodzinna.",
    },
    familyDiabetes: {
      label: "Cukrzyca typu 2 w rodzinie",
      short: "cukrzyca w rodzinie",
      head: "Cukrzyca w rodzinie podnosi ryzyko serca i udaru.",
      note: "Cukrzyca typu 2 u rodzica lub rodzeństwa zwiększa ryzyko zachorowania. Nieleczona cukrzyca uszkadza naczynia krwionośne i podnosi ryzyko zawału oraz udaru.",
    },
    geneMutation: {
      label: "Potwierdzona mutacja genetyczna",
      short: "potwierdzona mutacja",
      head: "Wynik badania genetycznego zmienia plan badań.",
      note: "Potwierdzona mutacja w genach BRCA1 lub BRCA2 zwiększa ryzyko raka piersi, jajnika i prostaty. Zespół Lyncha zwiększa ryzyko raka jelita grubego i endometrium. Hipercholesterolemia rodzinna podnosi ryzyko zawału. To rozpoznania potwierdzane badaniem genetycznym, a nie samym wywiadem rodzinnym.",
      noteFemale: "Potwierdzona mutacja w genach BRCA1 lub BRCA2 zwiększa ryzyko raka piersi i jajnika. Zespół Lyncha zwiększa ryzyko raka jelita grubego i endometrium. Hipercholesterolemia rodzinna podnosi ryzyko zawału. To rozpoznania potwierdzane badaniem genetycznym, a nie samym wywiadem rodzinnym.",
      noteMale: "Potwierdzona mutacja w genach BRCA1 lub BRCA2 zwiększa ryzyko raka prostaty. Zespół Lyncha zwiększa ryzyko raka jelita grubego. Hipercholesterolemia rodzinna podnosi ryzyko zawału. To rozpoznania potwierdzane badaniem genetycznym, a nie samym wywiadem rodzinnym.",
    },
  };

  const RISK_GROUPS = [
    {
      key: "cancer",
      name: "Nowotwór",
      factors: ["smoking", "alcohol", "overweight", "processed", "sweets", "frying", "inactivity", "nightShift", "pesticides", "airRadon", "workDust", "familyCancer", "geneMutation"],
    },
    {
      key: "heart",
      name: "Zawał serca",
      factors: ["smoking", "alcohol", "overweight", "processed", "sweets", "frying", "inactivity", "shortSleep", "stress", "nightShift", "airRadon", "familyHeart", "familyDiabetes", "geneMutation"],
    },
    {
      key: "stroke",
      name: "Udar mózgu",
      factors: ["smoking", "alcohol", "overweight", "processed", "sweets", "frying", "inactivity", "shortSleep", "stress", "nightShift", "airRadon", "familyHeart", "familyDiabetes"],
    },
  ];

  /* Na liście jest 16 pozycji. BMI liczymy osobno, bo wynika z danych, a nie
     z zaznaczenia. Dzięki temu licznik w kroku 1 i wynik mówią to samo. */
  const RISK_TOTAL = Object.keys(RISK_FACTORS).filter((key) => key !== "overweight").length;

  const RISK_EVIDENCE = {
    strong: { label: "mocne dowody", cls: "ev-strong" },
    moderate: { label: "umiarkowane dowody", cls: "ev-moderate" },
    limited: { label: "ograniczone dowody", cls: "ev-limited" },
  };

  const RISK_STRENGTH = {
    smoking: "strong",
    alcohol: "strong",
    overweight: "strong",
    processed: "strong",
    inactivity: "strong",
    airRadon: "strong",
    workDust: "strong",
    sweets: "moderate",
    shortSleep: "moderate",
    nightShift: "moderate",
    frying: "limited",
    stress: "limited",
    pesticides: "limited",
    familyCancer: "strong",
    familyHeart: "strong",
    geneMutation: "strong",
    familyDiabetes: "moderate",
  };

  const CANCER_LINKS = [
    { name: "Rak płuca", factors: ["smoking", "airRadon", "workDust", "frying"], note: "Palenie odpowiada za większość przypadków. Radon, smog i pyły zawodowe działają dodatkowo, a palenie z radonem daje efekt większy niż suma obu. Opary z wysokotemperaturowego smażenia IARC uznaje za prawdopodobnie rakotwórcze, ale dowody u ludzi są tu ograniczone." },
    { name: "Rak jelita grubego", factors: ["processed", "alcohol", "overweight", "inactivity", "sweets", "familyCancer", "geneMutation"], note: "Mięso przetworzone i alkohol to potwierdzone czynniki. Nadwaga i brak ruchu zwiększają ryzyko. Rodzinna historia oraz zespół Lyncha podnoszą je wyraźnie." },
    { name: "Rak piersi", sex: "female", factors: ["alcohol", "overweight", "nightShift", "inactivity", "familyCancer", "geneMutation"], note: "Alkohol i nadwaga po menopauzie to potwierdzone czynniki. Praca nocna ma dowody ograniczone. Nowotwór piersi w rodzinie przed 50. rokiem życia i mutacje BRCA1 lub BRCA2 zwiększają ryzyko znacznie." },
    { name: "Rak jajnika", sex: "female", factors: ["geneMutation", "familyCancer"], note: "Najsilniejszy związek dotyczy mutacji BRCA1 i BRCA2 oraz nowotworów jajnika i piersi w rodzinie." },
    { name: "Rak prostaty", sex: "male", factors: ["nightShift", "pesticides"], note: "Związki opisywane w badaniach, ale dowody u ludzi są ograniczone." },
    { name: "Rak pęcherza", factors: ["smoking", "airRadon"], note: "Palenie jest najsilniejszym czynnikiem. Zanieczyszczenie powietrza ma dowody ograniczone." },
    { name: "Rak jamy ustnej, przełyku i wątroby", factors: ["smoking", "alcohol"], note: "Alkohol i palenie działają łącznie, szczególnie w jamie ustnej i przełyku." },
    { name: "Rak nerki", factors: ["overweight", "smoking"], note: "Nadwaga i palenie to potwierdzone czynniki ryzyka." },
    { name: "Rak trzustki", factors: ["overweight"], note: "Nadmiar tkanki tłuszczowej jest potwierdzonym czynnikiem ryzyka." },
    { name: "Rak endometrium", sex: "female", factors: ["overweight"], note: "Nadmiar tkanki tłuszczowej jest potwierdzonym czynnikiem ryzyka. Nowotwór dotyczy kobiet." },
    { name: "Chłoniak nieziarniczy", factors: ["pesticides"], note: "Dotyczy wybranych pestycydów, nie wszystkich preparatów." },
  ];

  /* Status nie ocenia nasilenia: mówi tylko, czy dany czynnik z listy występuje.
     Liczba wypitych kieliszków czy papierosów nie zmienia etykiety, bo nie o to tu chodzi. */
  const RISK_STATUS = {
    none: { label: "Brak czynników z listy", cls: "lvl-neutral" },
    elevated: { label: "Czynniki obecne", cls: "lvl-neutral" },
    high: { label: "Czynniki obecne", cls: "lvl-neutral" },
  };

  const riskStatus = (count) => (count === 0 ? "none" : count < 3 ? "elevated" : "high");

  function riskBmi(height, weight) {
    return weight / Math.pow(height / 100, 2);
  }

  /* Propozycje „jednej zmiany”: jeden konkret do każdego czynnika z listy.
     Kolejność mówi, od czego warto zacząć, a wynik pokazuje trzy pierwsze. */
  const RISK_NEXT_STEP_ORDER = [
    "smoking", "inactivity", "alcohol", "overweight", "processed", "nightShift",
    "shortSleep", "stress", "sweets", "frying", "airRadon", "workDust",
    "pesticides", "familyCancer", "familyHeart", "familyDiabetes", "geneMutation",
  ];

  const RISK_NEXT_STEPS = {
    smoking: ["Rok bez papierosa", "wyraźnie obniża ryzyko zawału i udaru. Po dziesięciu latach ryzyko raka płuca jest około o połowę niższe niż u osoby, która nadal pali."],
    inactivity: ["30 minut ruchu dziennie", "w postaci spaceru, roweru albo basenu obniża ciśnienie i ryzyko raka jelita grubego. Nie musi to być trening, wystarczy ruch, który polubisz."],
    alcohol: ["Kilka dni bez alkoholu w tygodniu", "zmniejsza narażenie na nowotwory i odciąża wątrobę. Warto zacząć od dni, w których alkoholu po prostu nie ma."],
    overweight: ["Powrót do BMI w normie", "zmniejsza ryzyko nowotworów związanych z nadmiarem tkanki tłuszczowej i odciąża serce. Już 5 do 10 procent mniej masy ciała zmienia wyniki badań."],
    processed: ["Mniej gotowych dań i chipsów", "a więcej ryb, roślin strączkowych i drobiu kilka razy w tygodniu zmniejsza narażenie na azotyny."],
    nightShift: ["Stały rytm po nocnej zmianie", "czyli ciemna sypialnia i stałe godziny snu, pomaga organizmowi wrócić do równowagi po pracy w nocy."],
    shortSleep: ["Sen 7 do 8 godzin", "o stałych porach i bez ekranu przed snem poprawia ciśnienie i pracę serca."],
    stress: ["Codzienna chwila na oddech", "krótki spacer, rozciąganie albo kilka minut spokojnego oddychania obniżają ciśnienie i poprawiają sen."],
    sweets: ["Słodycze rzadziej, nie codziennie", "pomagają utrzymać wagę, bo cukier działa głównie przez nadwagę. Wystarczy zamienić je na wodę i owoce w dni powszednie."],
    frying: ["Świeży olej i niższa temperatura", "zmniejszają ilość tłuszczów trans i akrylamidu, które powstają przy wielokrotnym podgrzewaniu tłuszczu."],
    airRadon: ["Pomiar radonu w domu", "pokazuje, czy potrzebna jest lepsza wentylacja. Radon i palenie działają razem, więc warto zacząć od sprawdzenia domu."],
    workDust: ["Ochrona dróg oddechowych w pracy", "czyli maska i odciągi przy azbeście, pyle krzemionkowym i spalinach, zmniejsza ilość pyłu, który zostaje w płucach."],
    pesticides: ["Ochrona przy opryskach", "rękawice, maska i praca z wiatrem od pleców ograniczają kontakt pestycydów ze skórą i drogami oddechowymi."],
    familyCancer: ["Wcześniejsze badania kontrolne", "przy nowotworze w rodzinie przed 50. rokiem życia warto omówić z lekarzem. Rodzinna historia to wskazówka, a nie wyrok."],
    familyHeart: ["Ciśnienie i cholesterol pod kontrolą", "przy wczesnym zawale w rodzinie warto znać swoje wyniki. Regularny pomiar to pierwszy krok."],
    familyDiabetes: ["Cukier we krwi raz na jakiś czas", "przy cukrzycy w rodzinie pozwala wychwycić zmiany wcześnie, zanim pojawią się objawy."],
    geneMutation: ["Konsultacja genetyczna", "porządkuje plan badań kontrolnych przy potwierdzonej mutacji. To rozmowa, nie zobowiązanie."],
  };

  /* Notatka czynnika dopasowana do płci: mężczyźnie nie pokazujemy raka
     piersi, a kobiecie raka prostaty, nawet gdy czynnik działa na oba. */
  function riskNote(factor, gender) {
    if (gender === "m" && factor.noteMale) return factor.noteMale;
    if (gender === "f" && factor.noteFemale) return factor.noteFemale;
    return factor.note;
  }

  function bmiLabel(bmi) {
    if (bmi < 18.5) return "niedowaga";
    if (bmi < 25) return "w normie";
    if (bmi < 30) return "nadwaga";
    return "otyłość";
  }

  function initRisk() {
    const form = $("#risk-form");
    if (!form) return;

    const heightEl = $("#height");
    const weightEl = $("#weight");
    const bmiOut = $("#bmi-out");
    /* Imię i płeć przychodzą z ekranu startowego. Moduł 1 nie pyta o nie
       od nowa: pola są uzupełnione i podświetlone, a klient tylko zatwierdza
       je albo zmienia. Bez zatwierdzenia nie przechodzi dalej. */
    const nameEl = $("#first-name");
    const savedGender = store.data.gender;
    const radioFor = (code) =>
      form.querySelector(`input[name="gender"][value="${code === "f" ? "female" : "male"}"]`);
    if (nameEl && store.data.name) nameEl.value = store.data.name;
    /* Kolejność modułów jest dowolna. Gdy klient zaczął od modułu 4 i wpisał
       tam wzrost i wagę, tutaj są już uzupełnione. */
    const savedRiskBody = store.data.risk;
    const savedBody = savedRiskBody && savedRiskBody.height && savedRiskBody.weight
      ? savedRiskBody
      : store.data.body;
    if (savedBody && savedBody.height && savedBody.weight) {
      if (heightEl && !heightEl.value) {
        heightEl.value = savedBody.height;
        heightEl.classList.add("prefilled");
      }
      if (weightEl && !weightEl.value) {
        weightEl.value = savedBody.weight;
        weightEl.classList.add("prefilled");
      }
    }
    if (savedGender) {
      const radio = radioFor(savedGender);
      if (radio) radio.checked = true;
    } else if (nameEl && nameEl.value.trim()) {
      const radio = radioFor(clientGender());
      if (radio) radio.checked = true;
    }
    $$('input[name="gender"]', form).forEach((radio) => {
      radio.addEventListener("change", () => paintGender());
    });

    const muscleEl = $("#muscular");

    /* Trzy krótkie serie pytań zamiast jednej długiej listy: po każdej widać metę. */
    const steps = $$(".risk-step", form);
    const stepCount = $("#risk-step-count");
    const stepFill = $("#risk-step-fill");
    const stepNote = $("#risk-step-note");
    const resultEl = $("#risk-result");
    const riskEdit = $("#risk-edit");

    function paintStepProgress() {
      const boxes = $$('input[name="factors"]', form);
      const checked = boxes.filter((box) => box.checked).length;
      if (stepNote) stepNote.textContent = `Zaznaczono ${checked} z ${boxes.length} czynników`;
      if (stepFill) stepFill.style.width = (boxes.length ? (checked / boxes.length) * 100 : 0) + "%";
    }

    /* Nagłówek jest przyklejony do góry ekranu, więc zwykłe scrollIntoView
       chowało pasek „Krok 2 z 3” pod nim. Przewijamy kartę tak, żeby jej góra
       zatrzymała się tuż pod nagłówkiem: w każdym kroku i w obie strony. */
    function scrollToForm() {
      const bar = $(".topbar");
      const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 14;
      const top = Math.round(window.scrollY + form.getBoundingClientRect().top - offset);
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }

    function showStep(n) {
      const next = clamp(n, 1, steps.length);
      steps.forEach((step) => { step.hidden = +step.dataset.step !== next; });
      if (stepCount) stepCount.textContent = `Krok ${next} z ${steps.length}`;
      const stepBar = $(".step-track", form);
      if (stepBar) stepBar.setAttribute("aria-valuenow", String(next));
      scrollToForm();
    }

    /* Wszystkie czynniki naraz tworzyły długą listę. Pokazujemy je po jednym:
       karta, licznik „Tryb życia, 3 z 8” i przycisk Wstecz. Pola zostają
       w formularzu, więc zapis i wynik działają bez zmian. Każdy krok ma
       własną talię kart. */
    function initFactorCards(stepEl, groupNames) {
      if (!stepEl) return;

      /* Krótkie nazwy grup w liczniku. Pełne nagłówki zostają w krokach. */
      const GROUP_NAMES = groupNames || [];
      const items = [];
      const groups = [];
      $$(".calc-section", stepEl).forEach((section) => {
        const labels = $$(".check-grid .check", section);
        if (!labels.length) return;
        const heading = $(".section-label h2", section);
        const groupIndex = groups.length;
        const name = GROUP_NAMES[groupIndex] || (heading ? heading.textContent.trim() : "Czynniki");
        groups.push({ name, count: labels.length });
        labels.forEach((label) => items.push({ label, group: groupIndex }));
        section.hidden = true;
      });
      if (!items.length) return;

      const player = document.createElement("div");
      player.className = "factor-player";
      player.innerHTML =
        '<div class="factor-head">' +
          '<span class="factor-count"></span>' +
          '<div class="factor-track" role="progressbar" aria-label="Postęp listy czynników" aria-valuemin="1" aria-valuemax="' + items.length + '" aria-valuenow="1"><i class="factor-fill"></i></div>' +
        '</div>' +
        '<div class="factor-card">' +
          '<img class="illus illus-factor" alt="" aria-hidden="true">' +
          '<b class="factor-title" tabindex="-1"></b>' +
          '<p class="factor-desc"></p>' +
          '<div class="factor-btns">' +
            '<button class="btn accent" type="button" data-factor="yes">Tak, to mnie dotyczy</button>' +
            '<button class="btn ghost" type="button" data-factor="no">Nie</button>' +
          '</div>' +
        '</div>' +
        '<div class="factor-nav">' +
          '<button class="btn ghost" type="button" data-factor-back>← Wstecz</button>' +
          '<span class="factor-left"></span>' +
        '</div>';

      const stepNav = $(".step-nav", stepEl);
      if (stepNav) stepEl.insertBefore(player, stepNav); else stepEl.appendChild(player);
      /* Karta ma własne „Wstecz”, więc przycisk kroku byłby drugim takim
         samym przyciskiem pod nią. Chowa się tylko ten jeden. */
      const stepBack = stepNav ? $("[data-step-back]", stepNav) : null;
      if (stepBack) stepBack.hidden = true;

      const cardEl = $(".factor-card", player);
              const FACTOR_ART = { smoking: 1, alcohol: 1, processed: 1, sweets: 1, frying: 1, inactivity: 1, shortSleep: 1, stress: 1, nightShift: 1, pesticides: 1, airRadon: 1, workDust: 1, familyCancer: 1, familyHeart: 1, familyDiabetes: 1, geneMutation: 1 };
        const countEl = $(".factor-count", player);
        const titleEl = $(".factor-title", player);
      const descEl = $(".factor-desc", player);
      const leftEl = $(".factor-left", player);
      const fillEl = $(".factor-fill", player);
      const trackEl = $(".factor-track", player);
      const backBtn = $("[data-factor-back]", player);
      const yesBtn = $('[data-factor="yes"]', player);
      const noBtn = $('[data-factor="no"]', player);

      let at = 0;
      const answered = new Set();

      const describe = (label) => {
        const bold = $("b", label);
        const span = $("span", label);
        let text = "";
        if (span) {
          const copy = span.cloneNode(true);
          const copyBold = $("b", copy);
          if (copyBold) copyBold.remove();
          text = copy.textContent.replace(/\s+/g, " ").trim();
        }
        return { title: bold ? bold.textContent.trim() : "", text };
      };

      function paint(withFocus) {
        const item = items[at];
        const info = describe(item.label);
        const group = groups[item.group];
        let position = 0;
        for (let i = 0; i <= at; i += 1) if (items[i].group === item.group) position += 1;

        countEl.textContent = group.name + ", " + position + " z " + group.count;
        titleEl.textContent = info.title;
        descEl.textContent = info.text;

        const box = $('input[type="checkbox"]', item.label);
        /* Każdy czynnik ma swoją grafikę: papieros, kieliszek, księżyc,
           serce i tak dalej. Nieznany czynnik dostaje ikonę stresu. */
        const art = $(".illus-factor", cardEl);
        if (art) {
          const key = box ? box.value : "";
          art.src = "assets/factors/factor-" + (FACTOR_ART[key] ? key : "stress") + ".svg?v=3";
        }
        const chosen = answered.has(at) && !!box;
        yesBtn.setAttribute("aria-pressed", chosen && box.checked ? "true" : "false");
        noBtn.setAttribute("aria-pressed", chosen && !box.checked ? "true" : "false");
        yesBtn.classList.toggle("is-chosen", chosen && box.checked);
        noBtn.classList.toggle("is-chosen", chosen && !box.checked);

        fillEl.style.width = ((at + 1) / items.length) * 100 + "%";
        trackEl.setAttribute("aria-valuenow", String(at + 1));
        const left = items.length - at - 1;
        leftEl.textContent = left > 0
          ? "Zostało " + left + " " + plural(left, "pytanie", "pytania", "pytań")
          : "Wszystkie czynniki sprawdzone.";
        if (withFocus) {
          if (cardEl) {
            cardEl.classList.remove("is-swap");
            void cardEl.offsetWidth;
            cardEl.classList.add("is-swap");
          }
          titleEl.focus({ preventScroll: true });
        }
      }

      player.addEventListener("click", (event) => {
        const back = event.target.closest("[data-factor-back]");
        if (back) {
          if (at > 0) {
            at -= 1;
            paint(true);
            return;
          }
          /* Na pierwszej karcie „Wstecz” wraca do poprzedniego kroku. */
          const stepNumber = +stepEl.dataset.step;
          if (stepNumber > 1) showStep(stepNumber - 1);
          return;
        }
        const pick = event.target.closest("[data-factor]");
        if (!pick) return;
        const box = $('input[type="checkbox"]', items[at].label);
        answered.add(at);
        if (box) {
          box.checked = pick.dataset.factor === "yes";
          box.dispatchEvent(new Event("change", { bubbles: true }));
        }
        if (at < items.length - 1) {
          at += 1;
          paint(true);
        } else {
          paint(false);
        }
      });

      paint(false);
    }
    initFactorCards(steps[1], ["Tryb życia", "Praca i środowisko"]);
    initFactorCards(steps[2], ["Genetyka i rodzina"]);

    /* Po wyniku ankieta schodzi z ekranu: pod paskiem priorytetów zostaje
       „Twoja lista czynników” i wszystko, co pod nią. „Zmień odpowiedzi”
       przywraca krok 3 z zapisanymi odpowiedziami. */
    function setRiskResult(on) {
      document.body.classList.toggle("risk-result", on);
      form.hidden = on;
      if (resultEl) resultEl.hidden = !on;
    }

    if (riskEdit) {
      riskEdit.addEventListener("click", () => {
        setRiskResult(false);
        showStep(3);
      });
    }

    /* Krok 1 wymaga imienia i płci. Wzrost i waga nie są wymagane: bez nich
       BMI liczy się z wartości domyślnych, a puste pola mają tylko cień liczby.
       Zamiast zdania pod przyciskiem brakujące rubryki dostają czerwoną ramkę. */
    const stepOne = $('.risk-step[data-step="1"]', form);
    const genderRadio = $('input[name="gender"]', form);
    const genderField = genderRadio ? genderRadio.closest(".field") : null;

    function clearStepOneMissing() {
      $$(".field.is-missing", stepOne).forEach((field) => field.classList.remove("is-missing"));
    }

    function validateStepOne() {
      clearStepOneMissing();
      const missing = [];
      if (nameEl && !nameEl.value.trim()) missing.push(nameEl.closest(".field"));
      if (!$('input[name="gender"]:checked', form)) missing.push(genderField);
      const fields = missing.filter(Boolean);
      if (!fields.length) return true;

      fields.forEach((field) => field.classList.add("is-missing"));
      const first = fields[0];
      const bar = $(".topbar");
      const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 14;
      window.scrollTo({
        top: Math.max(0, Math.round(window.scrollY + first.getBoundingClientRect().top - offset - 8)),
        behavior: "smooth",
      });
      const input = first.querySelector("input");
      if (input) input.focus({ preventScroll: true });
      return false;
    }

    /* Zatwierdzenie imienia i płci. Dwa przyciski: „Zatwierdź” przyjmuje
       uzupełnione dane, „Zmień” pozwala je poprawić. Pasek mówi krótko,
       co zrobić, więc klient nie szuka przyczyny zablokowanego przycisku. */
    const confirmBar = $("#name-confirm");
    const confirmYes = $("#name-confirm-yes");
    const confirmChange = $("#name-change");
    const confirmTitle = $("#name-confirm-title");
    const confirmNote = $("#name-confirm-note");
    const nameFields = $("#name-fields");
    const nextBtn = $('[data-step-next="2"]', form);
    let nameConfirmed = false;
    const hadPrefill = !!(nameEl && nameEl.value.trim());

    function paintConfirm() {
      if (!confirmBar) return;
      confirmBar.classList.toggle("is-on", nameConfirmed);
      confirmBar.classList.remove("is-nudge");
      if (nameFields) {
        nameFields.classList.toggle("is-prefilled", !nameConfirmed);
        nameFields.classList.toggle("is-confirmed", nameConfirmed);
      }
      if (confirmChange) confirmChange.hidden = !hadPrefill && !nameConfirmed;
      if (confirmTitle) {
        confirmTitle.textContent = nameConfirmed
          ? "Dane zatwierdzone"
          : hadPrefill
            ? "Sprawdź dane z ekranu startowego"
            : "Uzupełnij imię i płeć";
      }
      if (confirmNote) {
        confirmNote.textContent = nameConfirmed
          ? "Dziękuję. Możesz iść dalej albo kliknąć „Zmień”, jeśli coś się nie zgadza."
          : hadPrefill
            ? "Imię i płeć są już uzupełnione. Kliknij „Zatwierdź”, żeby przejść dalej, albo „Zmień”, jeśli coś się nie zgadza."
            : "Wpisz imię, wybierz płeć i kliknij „Zatwierdź”. Dzięki temu plan zwróci się do Ciebie właściwie.";
      }
      if (confirmYes) confirmYes.hidden = nameConfirmed;
      if (nextBtn) {
        nextBtn.disabled = !nameConfirmed;
        nextBtn.title = nameConfirmed ? "" : "Najpierw zatwierdź imię i płeć.";
      }
    }

    function readNameForm() {
      const picked = $('input[name="gender"]:checked', form);
      return {
        name: nameEl ? nameEl.value.trim() : "",
        gender: picked ? (picked.value === "female" ? "f" : "m") : "",
      };
    }

    function nudgeConfirm() {
      if (!confirmBar) return;
      confirmBar.classList.add("is-nudge");
      const bar = $(".topbar");
      const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 14;
      window.scrollTo({
        top: Math.max(0, Math.round(window.scrollY + confirmBar.getBoundingClientRect().top - offset - 8)),
        behavior: "smooth",
      });
      if (confirmYes) confirmYes.focus({ preventScroll: true });
    }

    if (confirmYes) {
      confirmYes.addEventListener("click", () => {
        if (!validateStepOne()) return;
        const values = readNameForm();
        nameConfirmed = true;
        saveData({ name: values.name, gender: values.gender });
        paintGender();
        paintConfirm();
        if (nextBtn) nextBtn.focus({ preventScroll: true });
      });
    }

    if (confirmChange) {
      confirmChange.addEventListener("click", () => {
        nameConfirmed = false;
        paintConfirm();
        if (confirmNote) confirmNote.textContent = "Popraw imię lub płeć i kliknij Zatwierdź.";
        if (nameEl) nameEl.focus({ preventScroll: true });
      });
    }

    if (stepOne) {
      stepOne.addEventListener("input", (event) => {
        const field = event.target.closest(".field");
        if (field) field.classList.remove("is-missing");
        if (nameConfirmed) { nameConfirmed = false; paintConfirm(); }
      });
      stepOne.addEventListener("change", (event) => {
        const field = event.target.closest(".field");
        if (field) field.classList.remove("is-missing");
        if (nameConfirmed) { nameConfirmed = false; paintConfirm(); }
      });
    }

    paintConfirm();

    $$("[data-step-next]", form).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (+btn.dataset.stepNext === 2) {
          if (!validateStepOne()) return;
          if (!nameConfirmed) { nudgeConfirm(); return; }
        }
        showStep(+btn.dataset.stepNext);
      });
    });
    $$("[data-step-back]", form).forEach((btn) => {
      btn.addEventListener("click", () => showStep(+btn.dataset.stepBack));
    });
    form.addEventListener("change", paintStepProgress);
    form.addEventListener("change", paintRiskMicro);
    paintStepProgress();

    /* Pole nad sekcjami tylko podlicza zaznaczone ryzyka: bez komentarza. */
    function paintRiskMicro() {
      const micro = $("#risk-micro");
      if (!micro) return;
      const boxes = $$('input[name="factors"]', form);
      const checked = boxes.filter((box) => box.checked).length;
      if (!checked) {
        micro.hidden = true;
        micro.textContent = "";
        return;
      }
      micro.hidden = false;
      micro.textContent = `Masz ${checked} ${plural(checked, "czynnik", "czynniki", "czynników")}.`;
    }

    function paintBmi() {
      const height = clamp(+heightEl.value || 175, 120, 220);
      const weight = clamp(+weightEl.value || 70, 35, 250);
      const bmi = riskBmi(height, weight);
      const value = bmi.toFixed(1).replace(".", ",");
      const muscular = !!(muscleEl && muscleEl.checked);
      /* Kolor mówi to samo co słowo: zielony w normie, żółty nadwaga,
         pomarańczowy otyłość. Przy sylwetce atletycznej BMI nie liczy się
         jako czynnik ryzyka, więc dopisujemy to krótko. */
      bmiOut.textContent = `${value} · ${bmiLabel(bmi)}` +
        (muscular && bmi >= 25 ? " (nie liczymy)" : "");
      bmiOut.classList.toggle("is-normal", bmi >= 18.5 && bmi < 25);
      bmiOut.classList.toggle("is-over", bmi >= 25 && bmi < 30);
      bmiOut.classList.toggle("is-obese", bmi >= 30);
    }

    /* Pola są puste: cień liczby w środku to tylko podpowiedź, a BMI liczy się
       z wartości domyślnych, dopóki klient nie wpisze swoich. */
    [heightEl, weightEl].forEach((el) => {
      el.addEventListener("input", () => {
        paintBmi();
        saveBody(heightEl.value, weightEl.value);
      });
    });
    if (muscleEl) muscleEl.addEventListener("change", paintBmi);
    paintBmi();

    form.addEventListener("submit", (e) => {
      e.preventDefault();

      const data = new FormData(form);
      const height = clamp(+data.get("height") || 175, 120, 220);
      const weight = clamp(+data.get("weight") || 70, 35, 250);
      const bmi = riskBmi(height, weight);
      const selected = data.getAll("factors").filter((key) => RISK_FACTORS[key]);
      const muscular = !!(muscleEl && muscleEl.checked);
      const gender = String(data.get("gender") || savedGender || "");
      const genderCode = gender === "female" ? "f" : gender === "male" ? "m" : (store.data.gender || "");

      const result = computeRisk({ bmi, factors: selected, muscular, gender: genderCode });
      renderRisk(result);
      setRiskResult(true);

      saveData({
        name: String(data.get("firstName") || "").trim(),
        gender: genderCode,
        risk: {
          bmi: Math.round(bmi * 10) / 10,
          height: Math.round(height),
          weight: Math.round(weight * 10) / 10,
          muscular,
          of: RISK_TOTAL,
          totalFactors: result.totalUnique,
          factors: result.present,
          groups: result.groups.map((group) => ({
            key: group.key,
            name: group.name,
            status: group.status,
            count: group.count,
          })),
        },
      });

      complete(1);
      $("#risk-next").hidden = false;
      /* Lista czynników ma zatrzymać się tuż pod przyklejonym paskiem,
         a nie pod jego krawędzią. */
      const bar = $(".topbar");
      const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 18;
      const target = $("#risk-result");
      const top = Math.round(window.scrollY + target.getBoundingClientRect().top - offset);
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    });

    /* Powrót do ukończonego modułu 1 od razu pokazuje podsumowanie, a nie
       ekran z imieniem. Pola zostają uzupełnione z zapisu, więc „Zmień
       odpowiedzi” wraca do kroku 3 z tymi samymi odpowiedziami. */
    const savedRisk = store.data.risk;
    if (savedRisk && isDone(1) && Array.isArray(savedRisk.factors)) {
      const savedFactors = new Set(savedRisk.factors);
      $$('input[name="factors"]', form).forEach((box) => {
        box.checked = savedFactors.has(box.value);
      });
      const savedMuscle = $("#muscular");
      if (savedMuscle) savedMuscle.checked = !!savedRisk.muscular;
      paintStepProgress();
      paintBmi();
      const savedHeight = Number(savedRisk.height) || Number(heightEl && heightEl.value) || 175;
      const savedWeight = Number(savedRisk.weight) || Number(weightEl && weightEl.value) || 70;
      const restored = computeRisk({
        bmi: Number(savedRisk.bmi) || riskBmi(savedHeight, savedWeight),
        factors: [...savedFactors],
        muscular: !!savedRisk.muscular,
        gender: savedRisk.gender || savedGender || clientGender(),
      });
      renderRisk(restored);
      setRiskResult(true);
      const nextRisk = $("#risk-next");
      if (nextRisk) nextRisk.hidden = false;
    }
  }

  function computeRisk(d) {
    /* Lista ma 16 pozycji. BMI nie dopisujemy do niej, bo jest liczone z danych,
       a nie zaznaczone. Wchodzi jednak do obszarów i nowotworów, bo tam działa. */
    const present = [...new Set(d.factors)].filter((key) => RISK_FACTORS[key] && key !== "overweight");
    const bmiCounts = d.bmi >= 25 && !d.muscular;
    const has = (key) => present.includes(key) || (key === "overweight" && bmiCounts);

    const gender = d.gender || clientGender();
    const groups = RISK_GROUPS.map((group) => {
      const keys = group.factors.filter(has);
      return {
        key: group.key,
        name: group.name,
        max: group.factors.length,
        count: keys.length,
        status: riskStatus(keys.length),
        factors: keys.map((key) => ({ key, ...RISK_FACTORS[key], note: riskNote(RISK_FACTORS[key], gender) })),
      };
    });

    // Nowotwory dopasowujemy do płci: prostata tylko u mężczyzn, pierś i jajnik u kobiet.
    const cancers = CANCER_LINKS
      .filter((link) => !link.sex || !gender || (link.sex === "female" ? "f" : "m") === gender)
      .map((link) => ({
        name: link.name,
        note: link.note,
        factors: link.factors.filter(has),
      })).filter((link) => link.factors.length);

    return {
      bmi: Math.round(d.bmi * 10) / 10,
      muscular: !!d.muscular,
      bmiCounts,
      present,
      totalUnique: present.length,
      groups,
      cancers,
    };
  }

  function renderRisk(data) {
    const result = $("#risk-result");
    result.hidden = false;

    $("#risk-title").textContent = "Twoja lista czynników";
    let lead = data.totalUnique
      ? "Poniżej trzy obszary i krótkie wyjaśnienia. Szczegóły rozwiniesz, jeśli chcesz."
      : "Nie zaznaczono żadnego czynnika. Poniżej wyjaśniamy, co to oznacza dla każdej z trzech chorób.";
    if (!data.bmiCounts && data.muscular && data.bmi >= 25) {
      lead += " BMI pominęliśmy, bo przy sylwetce atletycznej bywa zawyżone.";
    }
    $("#risk-lead").textContent = lead;

    countUp($("#risk-big"), data.totalUnique, (value) => `${Math.round(value)} z ${RISK_TOTAL}`, 700);
    const riskBigSub = $("#risk-big-sub");
    if (riskBigSub) {
      riskBigSub.textContent = data.totalUnique
        ? "czynników z listy, które dotyczą właśnie Ciebie"
        : "czynników z listy. Dziś nic się nie zapaliło";
    }

    /* Chmurkę o czynnikach pokazujemy tylko przy pustej liście i prawidłowym BMI. */
    const riskBanner = document.querySelector(".risk-banner");
    if (riskBanner) {
      riskBanner.hidden = !(data.totalUnique === 0 && !data.bmiCounts && data.bmi >= 18.5);
    }

    /* BMI pokazujemy osobno, żeby licznik 16 i wynik nie mówiły dwóch rzeczy. */
    const bmiNote = $("#risk-bmi-note");
    if (bmiNote) {
      const bmiTxt = Number(data.bmi).toFixed(1).replace(".", ",");
      if (data.bmiCounts) {
        bmiNote.hidden = false;
        bmiNote.textContent = `BMI ${bmiTxt} doliczamy osobno: nie ma go na liście 16 czynników, bo wynika z Twoich danych, a nie z zaznaczenia.`;
      } else if (data.bmi < 18.5) {
        bmiNote.hidden = false;
        bmiNote.textContent = `BMI ${bmiTxt} (niedowaga). Nie liczymy go jako czynnika z listy, ale warto sprawdzić przyczynę.`;
      } else {
        bmiNote.hidden = true;
        bmiNote.textContent = "";
      }
    }

    /* Jedna zmiana, którą można wprowadzić od zaraz. Maksymalnie trzy
       propozycje, dopasowane do czynników zaznaczonych w ankiecie. */
    const whatIf = $("#risk-what-if");
    if (whatIf) {
      const steps = [];
      RISK_NEXT_STEP_ORDER.forEach((key) => {
        const active = key === "overweight" ? data.bmiCounts : data.present.includes(key);
        if (active && RISK_NEXT_STEPS[key]) steps.push(key);
      });
      const chosen = steps.slice(0, 3);
      whatIf.hidden = chosen.length === 0;
      whatIf.innerHTML = chosen.length
        ? `<p class="what-if-flag">Ważne</p><h3>Co jeśli jedna rzecz się zmieni?</h3>` +
          chosen.map((key) => {
            const [head, text] = RISK_NEXT_STEPS[key];
            return `<p><b>${head}</b> ${text}</p>`;
          }).join("")
        : "";
    }

    $("#risk-domains").innerHTML = data.groups.map((group) => {
      const status = RISK_STATUS[group.status];

      // Na wierzchu krótkie hasła, pełne opisy dopiero po rozwinięciu.
      /* Na wierzchu same hasła: wyjaśnienia siedzą w „Pokaż szczegóły”,
         żeby wynik nie zalewał ekranu treścią. */
      const hits = group.factors.length
        ? `<ul class="risk-hits">${group.factors.map((factor) =>
            `<li><b>${factor.label}</b></li>`).join("")}</ul>`
        : `<p class="risk-none">Nic z listy Cię tu nie dotyczy. Ryzyko statystyczne nadal istnieje.</p>`;

      const details = group.factors.length
        ? `<details class="risk-details">
             <summary>Pokaż szczegóły (${group.factors.length})</summary>
             <ul class="factor-list">${group.factors.map((factor) => {
               const ev = RISK_EVIDENCE[RISK_STRENGTH[factor.key]];
               return `<li><b>${factor.label}</b>${ev ? `<em class="ev ${ev.cls}">${ev.label}</em>` : ""}<span>${factor.head}</span><span>${factor.note}</span></li>`;
             }).join("")}</ul>
           </details>`
        : "";

      return `
        <div class="risk-item status-${group.status}">
          <div class="risk-item-top">
            <span class="risk-name">${group.name}</span>
            <span class="risk-level ${status.cls}">${status.label}</span>
          </div>
          <p class="risk-count">${group.count} z ${group.max} czynników z listy</p>
          ${hits}
          ${details}
        </div>`;
    }).join("");

    const cancers = $("#risk-cancers");
    if (cancers) {
      cancers.hidden = !data.cancers.length;
      cancers.innerHTML = data.cancers.length
        ? `<details class="cancer-details">
             <summary>Co to znaczy dla konkretnych nowotworów (${data.cancers.length})</summary>
             <p class="hint">To zestawienie potwierdzonych i prawdopodobnych związków, a nie obliczenie prawdopodobieństwa.</p>
             <ul class="cancer-list">${data.cancers.map((link) =>
               `<li><b>${link.name}</b><span>${link.factors.map((key) => RISK_FACTORS[key].label).join(" · ")}</span><p>${link.note}</p></li>`).join("")}</ul>
           </details>`
        : "";
    }

  }

  /* =========================================================
     MODUŁ 2: wydatki
     ========================================================= */

  const CATEGORY_NAMES = {
    jedzenie: "Jedzenie",
    mieszkanie: "Mieszkanie i rachunki",
    transport: "Transport",
    zdrowie: "Zdrowie",
    ochrona: "Ochrona i składki",
    rodzina: "Dzieci i rodzina",
    rozrywka: "Rozrywka i kultura",
    abonamenty: "Abonamenty",
    przyjemnosci: "Przyjemności",
    zobowiazania: "Zobowiązania",
    firma: "Koszty firmy",
  };

  function initExpenses() {
    const form = $("#expenses-form");
    if (!form) return;

    const cards = $$(".exp-cat", form);
    const result = $("#expenses-result");
    const msg = $("#expenses-msg");
    const eightEl = $("#e-800plus");
    const childrenRow = $("#children-row");
    const childrenEl = $("#e-children");
    const noteEl = $("#e-800plus-note");
    const lumpEl = $("#e-lump");
    const lumpRow = $("#lump-row");
    const lumpTotal = $("#e-lump-total");
    let lumpMode = !!store.data.expensesLump;
    /* Forma pracy jest opcjonalna. Zmienia tylko to, czy doliczamy koszty firmy. */
    let work = store.data.work || "";
    const workBtns = $$("[data-work]", form);
    const firmCard = $("#firm-costs");
    const workLumpNote = $("#work-lump-note");
    /* Udział wydatków po Twojej stronie: suwak 50% do 100% co 5%. */
    const shareRange = $("#share-range");
    const shareOut = $("#share-out");
    const shareAmount = $("#share-amount");
    const sharePresets = $$("[data-share]", form);
    const shareLine = $("#exp-share-line");
    let sharePct = sharePctOf(store.data);

    /* Dwie serie pytań plus wynik: po każdej widać metę, więc lista nie ciągnie się w nieskończoność. */
    const expHead = $(".exp-step-head", form);
    const expSteps = $$(".exp-step", form);
    const expStepCount = $("#exp-step-count");
    const expStepFill = $("#exp-step-fill");
    const expStepNote = $("#exp-step-note");
    const expStepTrack = $("#exp-step-track");
    const EXP_STEP_NOTES = ["Najpierw trzy największe kategorie", "Siedem pozostałych kategorii", "Twój wynik"];
    let expStep = 1;

    const expDone = document.createElement("p");
    expDone.className = "exp-done";
    expDone.hidden = true;
    expDone.textContent = "Odpowiedzi gotowe. Wynik jest poniżej.";
    if (expHead) expHead.after(expDone);

    const expActions = $(".form-actions", form);
    const expEdit = document.createElement("button");
    expEdit.type = "button";
    expEdit.className = "link-btn exp-edit";
    expEdit.textContent = "Zmień odpowiedzi";
    expEdit.hidden = true;
    if (expActions) expActions.appendChild(expEdit);

    function showExpStep(n, scroll) {
      expStep = clamp(n, 1, 3);
      const question = Math.min(expStep, 2);
      expSteps.forEach((el) => {
        el.hidden = expStep === 3 || +el.dataset.expStep !== question;
      });
      if (expDone) expDone.hidden = expStep !== 3;
      if (expStepCount) expStepCount.textContent = `Krok ${expStep} z 3`;
      if (expStepNote) expStepNote.textContent = EXP_STEP_NOTES[expStep - 1];
      if (expStepFill) expStepFill.style.width = (expStep / 3) * 100 + "%";
      if (expStepTrack) expStepTrack.setAttribute("aria-valuenow", String(expStep));
      if (scroll && expHead) expHead.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    $$("[data-exp-next]", form).forEach((btn) => {
      btn.addEventListener("click", () => showExpStep(+btn.dataset.expNext, true));
    });
    $$("[data-exp-back]", form).forEach((btn) => {
      btn.addEventListener("click", () => showExpStep(+btn.dataset.expBack, true));
    });
    expEdit.addEventListener("click", () => {
      result.hidden = true;
      expEdit.hidden = true;
      showExpStep(1, true);
    });

    /* Każda kategoria ma dwa tryby: wpisana suma albo rozliczone szczegóły.
       W trybie szczegółów suma kategorii liczy się z pozycji. */
    const modes = {};
    let total = 0;
    let byCategory = {};
    let lastFamilyGross = 0;
    let lastBenefit = 0;
    let lastExcess = 0;

    /* Suwak i podpisy pokazują udział oraz kwotę, która z niego wynika.
       Ta sama kwota idzie potem do modułu 3, planu i podsumowania. */
    function paintShare() {
      if (shareRange) shareRange.value = String(sharePct);
      if (shareOut) shareOut.textContent = sharePct + "%";
      sharePresets.forEach((btn) => {
        const on = Number(btn.dataset.share) === sharePct;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-pressed", String(on));
      });
      const part = Math.round((total * sharePct) / 100);
      if (shareAmount) {
        shareAmount.textContent = total > 0
          ? `${sharePct}% z ${money(total)} to ${money(part)} miesięcznie.`
          : "Kwota pojawi się, gdy wpiszesz wydatki.";
      }
      const shareBar = $("#share-bar");
      if (shareBar) {
        const on = total > 0;
        shareBar.hidden = !on;
        const you = $("i", shareBar);
        const them = $("span", shareBar);
        if (you) you.style.width = (on ? sharePct : 0) + "%";
        if (them) them.style.width = (on ? 100 - sharePct : 0) + "%";
      }
      const shareLegend = $("#share-bar-legend");
      if (shareLegend) {
        shareLegend.hidden = !(total > 0 && sharePct < 100);
        if (total > 0 && sharePct < 100) {
          const youEl = $("#share-bar-you");
          const themEl = $("#share-bar-them");
          if (youEl) youEl.textContent = money(part) + " miesięcznie";
          if (themEl) themEl.textContent = money(total - part) + " miesięcznie";
        }
      }
      if (shareLine) {
        shareLine.hidden = !(total > 0);
        shareLine.innerHTML = total > 0
          ? sentenceLines(
              `Do zabezpieczenia bierzemy ${sharePct}% wydatków, czyli ${money(part)} miesięcznie.` +
              (sharePct < 100 ? ` Pozostałe ${money(total - part)} zostaje po stronie drugiej osoby.` : "")
            )
          : "";
      }
    }

    function setShare(value) {
      sharePct = clamp(Math.round(Number(value) / 5) * 5, 50, 100);
      saveData({ sharePct });
      paintShare();
    }

    if (shareRange) {
      shareRange.addEventListener("input", () => setShare(shareRange.value));
      shareRange.addEventListener("change", () => setShare(shareRange.value));
    }
    sharePresets.forEach((btn) => {
      btn.addEventListener("click", () => setShare(btn.dataset.share));
    });

    const detailInputs = (card) => $$("input[data-exp]", card);
    const totalInput = (card) => $("input[data-cat-total]", card);
    const cardFor = (cat) => cards.find((card) => card.dataset.cat === cat);
    /* Koszty firmy nie są kategorią do wypełnienia: liczą się w sumie, ale
       nie blokują wyniku i nie wchodzą do licznika dziesięciu kategorii. */
    const visibleCards = () => cards.filter((card) => !card.hidden);
    const trackedCards = () => cards.filter((card) => !card.hidden && card.dataset.cat !== "firma");

    function catSum(card) {
      if (modes[card.dataset.cat] === "details") {
        return detailInputs(card).reduce((sum, input) => sum + num(input.value), 0);
      }
      const field = totalInput(card);
      return field ? num(field.value) : 0;
    }

    function isFilled(card) {
      if (modes[card.dataset.cat] === "details") {
        return detailInputs(card).some((input) => input.value.trim() !== "");
      }
      const field = totalInput(card);
      return !!field && field.value.trim() !== "";
    }

    function setMode(cat, mode) {
      const card = cardFor(cat);
      if (!card) return;
      modes[cat] = mode;
      const isDetails = mode === "details";
      const rows = $(".exp-rows", card);
      const toggle = $("[data-toggle]", card);
      const field = totalInput(card);

      if (rows) rows.hidden = !isDetails;
      if (field) {
        field.readOnly = isDetails;
        field.classList.toggle("is-sum", isDetails);
      }
      if (toggle) {
        toggle.textContent = isDetails ? "Wpisz sumę kategorii" : "Rozwiń szczegóły";
        toggle.setAttribute("aria-expanded", String(isDetails));
      }
    }

    function switchMode(cat) {
      const card = cardFor(cat);
      if (!card) return;
      const toDetails = modes[cat] !== "details";

      if (toDetails) {
        totalInput(card).value = "";
        detailInputs(card).forEach((input) => { input.value = ""; });
      } else {
        /* Powrót do jednej kwoty: przepisujemy sumę szczegółów. */
        totalInput(card).value = inputMoney(catSum(card));
        detailInputs(card).forEach((input) => { input.value = ""; });
      }

      setMode(cat, toDetails ? "details" : "sum");
      result.hidden = true;
      refresh();
      scheduleSave();
    }

    function refresh() {
      total = 0;
      byCategory = {};

      cards.forEach((card) => {
        const cat = card.dataset.cat;
        if (card.hidden) { byCategory[cat] = 0; return; }
        const amount = catSum(card);
        byCategory[cat] = (byCategory[cat] || 0) + amount;
        total += amount;

        const out = $("[data-subtotal]", card);
        if (out) out.textContent = money(amount);

        const field = totalInput(card);
        if (field && modes[cat] === "details") field.value = inputMoney(amount);

        card.classList.toggle("is-filled", isFilled(card));
      });

      // Odliczenie świadczenia 800+ od wydatków na dzieci
      const familyGross = byCategory.rodzina || 0;
      const use800 = !!(eightEl && eightEl.checked);
      const children = childrenEl ? (parseInt(childrenEl.value, 10) || 0) : 0;
      lastFamilyGross = familyGross;
      lastBenefit = use800 && children > 0 ? 800 * children : 0;
      lastExcess = lastBenefit > familyGross ? lastBenefit - familyGross : 0;
      let deduction = 0;
      if (use800 && children > 0 && familyGross > 0) {
        deduction = Math.min(familyGross, 800 * children);
        byCategory.rodzina = familyGross - deduction;
        total -= deduction;
      }
      if (noteEl) {
        if (use800 && children > 0 && familyGross > 0) {
          noteEl.hidden = false;
          noteEl.textContent = lastExcess > 0
            ? `Odliczono całość wydatków na dzieci (${money(deduction)}). Świadczenie 800 zł × ${children} daje ${money(lastBenefit)}, więc ${money(lastExcess)} zostaje w budżecie.`
            : `Odliczono ${money(deduction)} (800 zł × ${children} ${children === 1 ? "dziecko" : "dzieci"}). Do analizy zostaje ${money(byCategory.rodzina)}.`;
        } else if (use800) {
          noteEl.hidden = false;
          noteEl.textContent = "Zaznacz liczbę dzieci, aby odliczyć świadczenie.";
        } else {
          noteEl.hidden = true;
          noteEl.textContent = "";
        }
      }

      /* Tryb jednej kwoty: klient zna sumę i nie rozbija jej na kategorie. */
      if (lumpMode) {
        total = num(lumpTotal ? lumpTotal.value : "");
        byCategory = {};
      }

      const totalEl = $("#exp-total");
      if (totalEl) {
        totalEl.innerHTML = Math.round(total).toLocaleString("pl-PL") + ' <span>zł</span>';
      }
      const yearEl = $("#exp-year");
      if (yearEl) yearEl.textContent = money(total * 12);

      const sideHint = $("#exp-side-hint");
      if (sideHint) {
        sideHint.innerHTML = lumpMode
          ? `<b>Jedna kwota.</b> ${g("Wpisałeś", "Wpisałaś")} sumę miesięczną. Kategorie wrócą, gdy odznaczysz pole powyżej.`
          : "<b>Zero to też odpowiedź.</b> Uzupełnij każdą kategorię albo wpisz 0, jeśli w danej kategorii nic nie wydajesz.";
      }

      const counter = $("#exp-counter");
      if (counter) {
        if (lumpMode) {
          counter.textContent = total > 0
            ? "Kwota łączna wpisana."
            : "Wpisz kwotę łączną wydatków.";
        } else {
          const all = trackedCards().length;
          const filled = trackedCards().filter((card) => isFilled(card)).length;
          counter.textContent = `Uzupełniono ${filled} z ${all} kategorii.` +
            (filled === all ? " Wszystko gotowe." : "");
        }
      }
    }

    cards.forEach((card) => {
      const toggle = $("[data-toggle]", card);
      if (toggle) toggle.addEventListener("click", () => switchMode(card.dataset.cat));
    });

    /* Wybór formy pracy. Jeden przycisk włączony, drugi klik wyłącza.
       Przy JDG pod pytaniem pojawia się karta kosztów firmy. */
    function paintWork() {
      workBtns.forEach((btn) => {
        const on = btn.dataset.work === work;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-pressed", String(on));
      });
      const jdg = work === "jdg";
      if (firmCard) {
        firmCard.hidden = !jdg;
        if (!jdg) firmCard.classList.remove("is-missing");
      }
      if (workLumpNote) workLumpNote.hidden = !(jdg && lumpMode);
      refresh();
      scheduleSave();
    }

    workBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        work = work === btn.dataset.work ? "" : btn.dataset.work;
        saveData({ work });
        result.hidden = true;
        expEdit.hidden = true;
        paintWork();
      });
    });

    if (lumpEl) {
      lumpEl.addEventListener("change", () => {
        lumpMode = !!lumpEl.checked;
        form.classList.toggle("is-lump", lumpMode);
        if (lumpRow) lumpRow.hidden = !lumpMode;
        if (lumpMode) showExpStep(1, false);
        result.hidden = true;
        expEdit.hidden = true;
        refresh();
        scheduleSave();
        if (workLumpNote) workLumpNote.hidden = !(work === "jdg" && lumpMode);
        if (lumpMode && lumpTotal) lumpTotal.focus();
      });
    }

    const splitBtn = $("#exp-split");
    if (splitBtn) {
      splitBtn.addEventListener("click", () => {
        if (!lumpEl) return;
        lumpEl.checked = false;
        lumpEl.dispatchEvent(new Event("change"));
        showExpStep(1, true);
        const first = totalInput(cards[0]);
        if (first) setTimeout(() => first.focus(), 400);
      });
    }

    /* Tryb jednej sumy: po pokazaniu kwoty wynik jest pierwszy na ekranie,
       a nagłówek modułu, formularz i panel z sumą schodzą. Wracają dopiero po
       „Rozbij kwotę na kategorie”. */
    function applyResultMode() {
      document.body.classList.toggle("exp-result", lumpMode && !result.hidden);
    }
    new MutationObserver(applyResultMode).observe(result, { attributes: true, attributeFilter: ["hidden"] });
    applyResultMode();

    form.addEventListener("input", (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;

      result.hidden = true;
      refresh();
      scheduleSave();

      const card = input.closest(".exp-cat");
      if (card) card.classList.remove("is-missing");

      const over = $$("input[data-exp], input[data-cat-total]", form).some((el) => num(el.value) > 1000000);
      if (over) {
        msg.hidden = false;
        msg.textContent = "Kwota powyżej 1 000 000 zł wygląda na pomyłkę. Sprawdź przecinek albo dodatkowe zero.";
      } else {
        msg.hidden = true;
        msg.textContent = "";
      }
    });

    if (eightEl) {
      eightEl.addEventListener("change", () => {
        if (childrenRow) childrenRow.hidden = !eightEl.checked;
        refresh();
        scheduleSave();
      });
    }

    function saveInputs() {
      const values = {};
      $$("input[data-exp]", form).forEach((input) => {
        const card = input.closest(".exp-cat");
        if (card && card.hidden) return;
        if (input.value.trim() !== "") values[input.id] = input.value;
      });
      const totals = {};
      cards.forEach((card) => {
        const cat = card.dataset.cat;
        const field = totalInput(card);
        if (field && modes[cat] !== "details" && field.value.trim() !== "") {
          totals[cat] = field.value;
        }
      });
      saveData({
        expensesInputs: values,
        expensesCategoryTotals: totals,
        expensesModes: Object.assign({}, modes),
        expensesUse800: !!(eightEl && eightEl.checked),
        expensesChildren: childrenEl ? childrenEl.value : "",
        expensesLump: lumpMode,
        expensesLumpTotal: lumpTotal ? lumpTotal.value : "",
      });
    }

    // Wpisane kwoty zapisujemy od razu, żeby powrót do modułu nie czyścił formularza.
    let saveTimer = null;
    function scheduleSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveInputs, 250);
    }

    /* Pytanie po ręcznym policzeniu wydatków: klient sam nazywa swoją reakcję,
       a odpowiedź prowadzi go do modułu 3. */
    const surpriseBox = $("#exp-surprise");
    const SURPRISE_LABELS = {
      lower: () => `${g("Myślałem", "Myślałam")}, że będzie niższa`,
      same: () => `${g("Spodziewałem się", "Spodziewałam się")} podobnej kwoty`,
      higher: () => `${g("Spodziewałem się", "Spodziewałam się")} wyższej kwoty`,
    };
    const SURPRISE_ANSWERS = {
      lower: () =>
        `Większość osób zaniża swoje wydatki, więc nie jesteś w tym ${g("sam", "sama")}. Skoro rzeczywista suma jest wyższa, sprawdź, czy suma w Twojej polisie nie jest też za niska. W module 3 zobaczysz, ile z tej kwoty jest już zabezpieczone.`,
      same: () =>
        "Brawo, panujesz nad swoimi wydatkami. Osoba, która zna swoje liczby, trafniej dobiera sumę ochrony. Sprawdź teraz, czy Twoja ochrona jest równie dobrze policzona.",
      higher: () =>
        `Ciekawe. Kwota wyszła niższa, niż ${g("czułeś", "czułaś")}. Wyobraźnia często pokazuje większe potrzeby niż liczby. Dla budżetu to dobra wiadomość. Suma w polisie ma pasować do liczb, nie do wyobrażeń. Zajrzyj do modułu 3 i sprawdź swoją sumę.`,
    };
    let surpriseChoice = store.data.expensesSurprise || "";

    function renderSurprise() {
      if (!surpriseBox) return;
      $$("[data-surprise]", surpriseBox).forEach((btn) => {
        const key = btn.dataset.surprise;
        btn.textContent = SURPRISE_LABELS[key]();
        const on = key === surpriseChoice;
        btn.classList.toggle("is-on", on);
        btn.setAttribute("aria-pressed", String(on));
      });
      const answer = $("#exp-surprise-answer");
      if (answer) {
        answer.hidden = !surpriseChoice;
        answer.innerHTML = surpriseChoice ? sentenceLines(SURPRISE_ANSWERS[surpriseChoice]()) : "";
      }
    }

    if (surpriseBox) {
      surpriseBox.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-surprise]");
        if (!btn) return;
        const key = btn.dataset.surprise;
        surpriseChoice = surpriseChoice === key ? "" : key;
        saveData({ expensesSurprise: surpriseChoice });
        renderSurprise();
      });
    }

    /* Tytuł wyniku ma zatrzymać się tuż pod przyklejonym nagłówkiem, a nie
       pod jego krawędzią ani pod linią cięcia ekranu. */
    function scrollToExpResult() {
      const bar = $(".topbar");
      const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 18;
      const top = Math.round(window.scrollY + result.getBoundingClientRect().top - offset);
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }

    function showResult(scroll) {
      refresh();
      if (total <= 0 && lastFamilyGross <= 0) return false;

      const entries = Object.entries(byCategory)
        .filter(([, value]) => value > 0)
        .sort((a, b) => b[1] - a[1]);

      const biggest = entries[0];
      const biggestPct = biggest && total > 0 ? Math.round((biggest[1] / total) * 100) : 0;

      const obvious = new Set(["mieszkanie", "jedzenie", "transport", "zobowiazania", "firma"]);
      const surprise = entries.find(([cat, value]) =>
        !obvious.has(cat) && total > 0 && value / total >= 0.1);
      let leadText = total > 0
        ? entries.length && biggest
          ? `Twoje miesięczne potrzeby to ${money(total)}. Największą część zajmuje ` +
            `${CATEGORY_NAMES[biggest[0]] || biggest[0]}: ${biggestPct}% całości. ` +
            "Tę kwotę przeniesiemy do analizy ochrony."
          : `Twoje miesięczne potrzeby to ${money(total)}. ${g("Kwotę wpisałeś", "Kwotę wpisałaś")} łącznie, ` +
            "bez dzielenia na kategorie. Tę kwotę przeniesiemy do analizy ochrony."
        : `Świadczenie 800+ pokrywa całe wydatki na dzieci (${money(lastFamilyGross)}), więc do zabezpieczenia nie zostaje nic z tej kategorii. ${money(lastExcess)} zostaje w budżecie.`;

      if (surprise && !lumpMode) {
        leadText += ` Największa niespodzianka: ${CATEGORY_NAMES[surprise[0]] || surprise[0]} zajmuje ${Math.round((surprise[1] / total) * 100)}% całości, czyli ${money(surprise[1])} miesięcznie.`;
      }
      $("#exp-lead").innerHTML = sentenceLines(leadText);

      const allCats = trackedCards().length;
      const filledCats = trackedCards().filter((card) => isFilled(card)).length;
      const fillNote = $("#exp-fill-note");
      if (fillNote) {
        fillNote.hidden = lumpMode;
        fillNote.textContent = lumpMode
          ? `${g("Wpisałeś", "Wpisałaś")} jedną kwotę miesięczną, bez rozbijania na kategorie.`
          : filledCats === allCats
            ? `${g("Uzupełniłeś", "Uzupełniłaś")} wszystkie ${allCats} kategorii.`
            : `${g("Uzupełniłeś", "Uzupełniłaś")} ${filledCats} z ${allCats} kategorii.`;
      }

      const daily = total / 30;
      const categoriesUsed = entries.filter(([cat]) => cat !== "firma").length;
      countUp($("#exp-big"), total, money, 950);
      const expBigSub = $("#exp-big-sub");
      if (expBigSub) expBigSub.innerHTML = sentenceLines(`W skali roku: ${money(total * 12)}. Tę kwotę przeniesiemy do kroku 3.`);
      $("#exp-stats").innerHTML = [
        lumpMode
          ? ["Tygodniowo", money((total * 12) / 52)]
          : ["W skali roku", money(total * 12)],
        ["Średnio na dzień", money(daily)],
        lumpMode
          ? ["Sposób wpisania", "jedna kwota łączna"]
          : ["Kategorie z wydatkami", String(categoriesUsed) + " z " + trackedCards().length],
      ].map(([label, value]) => `
        <div class="stat">
          <div class="stat-label">${label}</div>
          <div class="stat-value">${value}</div>
        </div>`).join("");

      /* Imię z modułu 1 trafia do tytułu karty, żeby wynik brzmiał jak rozmowa. */
      const resultTitle = $("#exp-result-title");
      if (resultTitle) {
        const firstName = String((store.data.name || "")).trim().split(/\s+/)[0];
        const lead = lumpMode ? "to Twoja kwota miesięczna" : "to Twoja struktura wydatków";
        resultTitle.textContent = firstName ? `${firstName}, ${lead}` : `${lead.charAt(0).toUpperCase()}${lead.slice(1)}`;
      }
      const lumpNext = $("#exp-lump-next");
      if (lumpNext) lumpNext.hidden = !lumpMode;

      /* Pytanie o reakcję ma sens tylko przy ręcznym liczeniu wydatków. */
      if (surpriseBox) surpriseBox.hidden = lumpMode || total <= 0;
      renderSurprise();

      const actionsEl = $("#exp-actions");
      if (actionsEl) {
        const actions = total > 0
          ? entries.slice(0, 4).map(([cat, value], index) => {
              const share = Math.round((value / total) * 100);
              const note = index === 0 ? ", największa pozycja w Twoim budżecie." : "";
              return `<li><strong>${CATEGORY_NAMES[cat] || cat}:</strong> ${money(value)} (${share}% całości)${note}</li>`;
            })
          : [];
        actionsEl.innerHTML = actions.join("");
      }
      const harmful = byCategory.przyjemnosci || 0;

      const harmfulPct = total > 0 ? Math.round((harmful / total) * 100) : 0;
      const twist = $("#exp-twist");
      if (twist) {
        /* Blok mówi o pieniądzach na przyjemności, więc przy zerze nie ma
           czego pokazywać: chowamy go razem z kwotą 0 zł. */
        twist.hidden = total <= 0 || harmful <= 0;
        const amtEl = $("#exp-twist-amount");
        if (amtEl) amtEl.textContent = money(harmful);
        const pctEl = $("#exp-twist-pct");
        if (pctEl) pctEl.textContent = harmfulPct > 0 ? `(${harmfulPct}% całości)` : "";
        const textEl = $("#exp-twist-text");
        if (textEl) {
          textEl.textContent =
            "Część tych kwot to przyjemności, które w nadmiarze mogą niekorzystnie wpływać na zdrowie. Dobra wiadomość jest taka, że te pieniądze już są w Twoim budżecie. Możesz zostawić je tam, gdzie są, albo część z nich przeznaczyć na ochronę, która zabezpiecza to, co dla Ciebie najważniejsze.";
        }
      }

      // Gdy 800+ przewyższa wydatki na dzieci, nadwyżka zostaje w budżecie.
      const excessBox = $("#exp-excess");
      if (excessBox) {
        excessBox.hidden = !(lastExcess > 0);
        if (lastExcess > 0) {
          const amtEl = $("#exp-excess-amount");
          if (amtEl) amtEl.textContent = money(lastExcess);
          const textEl = $("#exp-excess-text");
          if (textEl) {
            textEl.textContent =
              `Wydatki na dzieci to ${money(lastFamilyGross)}, a świadczenie 800+ daje ${money(lastBenefit)}. ` +
              `${money(lastExcess)} nie jest wydatkiem, tylko kwotą, która zostaje w budżecie. ` +
              "Jeśli jest wolna, możesz przeznaczyć ją na ochronę bez rezygnacji z czegokolwiek dla dzieci. " +
              "Warto tylko sprawdzić, czy kwota na dzieci nie jest zaniżona.";
          }
        }
      }

      saveData({
        expensesTotal: Math.round(total),
        expensesByCategory: byCategory,
        expensesHarmful: Math.round(harmful),
        expensesExcess: Math.round(lastExcess),
        sharePct,
      });
      saveInputs();
      paintShare();

      result.hidden = false;
      /* Przy jednej sumie formularz schodzi z ekranu. Musi to stać się od razu:
         inaczej przewijanie liczy pozycję w starej, wysokiej stronie i tytuł
         wyniku wyjeżdża poza ekran. */
      applyResultMode();
      complete(2);
      expEdit.hidden = false;
      showExpStep(3, false);
      $("#expenses-next").hidden = false;
      if (scroll) requestAnimationFrame(() => requestAnimationFrame(scrollToExpResult));
      return true;
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      refresh();

      const allFields = $$("input[data-exp], input[data-cat-total]", form);
      if (allFields.some((el) => num(el.value) > 1000000)) {
        msg.hidden = false;
        msg.textContent = "Jedna z kwot jest bardzo duża. Sprawdź, czy nie wpisano dodatkowego zera.";
        return;
      }

      if (lumpMode) {
        if (num(lumpTotal.value) <= 0) {
          msg.hidden = false;
          msg.textContent = "Policzymy od razu, gdy wpiszesz jedną kwotę miesięcznych wydatków.";
          if (lumpTotal) lumpTotal.focus();
          return;
        }
        msg.hidden = true;
        showResult(true);
        return;
      }

      const missing = trackedCards().filter((card) => !isFilled(card));
      trackedCards().forEach((card) => card.classList.toggle("is-missing", !isFilled(card)));

      if (missing.length) {
        msg.hidden = false;
        msg.textContent =
          "Uzupełnij każdą kategorię, żeby zakończyć ten krok. Brakuje: " +
          missing.map((card) => CATEGORY_NAMES[card.dataset.cat]).join(", ") +
          ". Wpisz kwotę albo 0, jeśli w tej kategorii nic nie wydajesz.";
        const first = missing[0];
        showExpStep(+(first.closest(".exp-step")?.dataset.expStep || 1), false);
        first.scrollIntoView({ behavior: "smooth", block: "center" });
        const field = totalInput(first);
        const focusEl = field && !field.readOnly ? field : detailInputs(first)[0];
        if (focusEl) setTimeout(() => focusEl.focus(), 350);
        return;
      }

      if (total <= 0 && lastFamilyGross <= 0) {
        msg.hidden = false;
        msg.textContent = "Wszystkie kategorie są zerowe. Sprawdź, czy któraś z nich nie powinna mieć kwoty.";
        return;
      }

      msg.hidden = true;
      cards.forEach((card) => card.classList.remove("is-missing"));
      showResult(true);
    });

    // Po powrocie do modułu odtwarzamy tryby, sumy kategorii i szczegóły.
    const savedModes = store.data.expensesModes || {};
    const savedTotals = store.data.expensesCategoryTotals || {};
    const savedInputs = store.data.expensesInputs || {};

    cards.forEach((card) => {
      const cat = card.dataset.cat;
      const hasDetails = detailInputs(card).some((input) => savedInputs[input.id] != null);
      /* Koszty firmy mają tylko pozycje, bez sumy kategorii, więc zawsze szczegóły. */
      const fallback = cat === "firma" ? "details" : (hasDetails ? "details" : "sum");
      setMode(cat, savedModes[cat] || fallback);
      if (cat !== "firma" && savedModes[cat] !== "details" && savedTotals[cat] != null) {
        const field = totalInput(card);
        if (field) field.value = savedTotals[cat];
      }
    });

    $$("input[data-exp]", form).forEach((input) => {
      if (savedInputs[input.id] != null) input.value = savedInputs[input.id];
    });

    if (eightEl && store.data.expensesUse800) eightEl.checked = true;
    if (childrenEl && store.data.expensesChildren) childrenEl.value = store.data.expensesChildren;
    if (childrenRow) childrenRow.hidden = !(eightEl && eightEl.checked);

    if (lumpEl) lumpEl.checked = lumpMode;
    if (lumpRow) lumpRow.hidden = !lumpMode;
    if (lumpTotal && store.data.expensesLumpTotal != null) lumpTotal.value = store.data.expensesLumpTotal;
    form.classList.toggle("is-lump", lumpMode);

    paintWork();
    paintShare();
    showExpStep(1, false);
    // Wynik pokazujemy po powrocie tylko wtedy, gdy wszystkie kategorie są uzupełnione.
    if (store.data.expensesTotal && total > 0 && (lumpMode || trackedCards().every((card) => isFilled(card)))) {
      msg.hidden = true;
      showResult(false);
    }
    /* Link „Zmień” z modułu 3 prowadzi prosto do suwaka udziału. */
    if (location.hash === "#udzial" && !result.hidden) {
      expEdit.click();
      const shareAsk = $("#share-ask");
      if (shareAsk) shareAsk.scrollIntoView({ behavior: "smooth", block: "center" });
      if (shareRange) setTimeout(() => shareRange.focus({ preventScroll: true }), 250);
    }
  }

  /* =========================================================
     MODUŁ 3: poziom ochrony
     ========================================================= */

  function initGap() {
    const exp = $("#exp");
    if (!exp) return;

    /* Osoba prowadząca firmę dostaje jedno zdanie o ZUS: bez dobrowolnego
       chorobowego zasiłku nie ma, więc luka to całe wydatki. */
    const workNote = $("#work-note");
    if (workNote) {
      const jdg = store.data.work === "jdg";
      workNote.hidden = !jdg;
      if (jdg) {
        workNote.textContent = "Prowadzisz firmę. Koszty firmy są już w Twoich wydatkach. Bez dobrowolnego ubezpieczenia chorobowego ZUS nie wypłaca zasiłku, więc przy chorobie luka to całe wydatki. Z chorobowym dostajesz 80 procent podstawy po 90 dniach.";
      }
    }

    const sav = $("#sav");
    const loan = $("#loan");
    const scopeInputs = $$("[name=\"gap-scope\"]");
    const scenarios = $$(".scenario");
    const button = $("#calc-gap");
    const msg = $("#gap-msg");
    const summary = $("#gap-summary");
    const loanField = $("#loan-field");
    const gapCard = $(".gap-card");
    const variantBar = $("#variant-bar");
    const variantTabs = $("#variant-tabs");
    const variantAdd = $("#variant-add");
    const variantHint = $("#variant-hint");
    const scenarioTabs = $$(".scenario-tab");
    let activeScenarioTab = "ill";
    /* Do trzech wariantów okresu: bazowy i dwa dodatkowe. */
    const MAX_VARIANTS = 3;

    let shown = false;
    let last = {};
    /* Odpowiedzi na pytanie o spokój, osobno dla każdej sytuacji. */
    let calm = Object.assign({}, (store.data.gap && store.data.gap.calm) || {});

    /* Klient może policzyć równolegle kilka zestawów lat. Karty scenariuszy
       zawsze pokazują aktywny wariant, więc edycja i podgląd idą razem. */
    /* Lata trzymamy tak, jak je wpisano, razem z pustym polem: nowy
       scenariusz nie dostaje żadnych domyślnych okresów. */
    const variantYears = () => ({
      ill: String($("#y-ill").value || "").trim(),
      inv: String($("#y-inv").value || "").trim(),
      death: String($("#y-death").value || "").trim(),
    });
    let variants = [{ years: variantYears(), scope: "self" }];
    let activeVariant = 0;

    /* Zakres jest cechą scenariusza, nie całej strony: pierwszy scenariusz
       może być tylko dla siebie, a drugi obejmować też bliskich. Śmierć
       liczy się wyłącznie w scenariuszu, który obejmuje bliskich. */
    const currentScope = () => (variants[activeVariant] && variants[activeVariant].scope === "family" ? "family" : "self");

    function applyVariantScope(scope) {
      const value = scope === "family" ? "family" : "self";
      scopeInputs.forEach((input) => { input.checked = input.value === value; });
    }

    scopeInputs.forEach((input) => {
      input.addEventListener("change", () => {
        if (!variants[activeVariant]) return;
        saveActiveYears();
        variants[activeVariant].scope = input.value === "family" ? "family" : "self";
        setLock();
        renderVariantTabs();
      });
    });

    function applyVariantYears(years) {
      ["ill", "inv", "death"].forEach((id) => {
        const input = $("#y-" + id);
        if (input) input.value = years[id] == null ? "" : years[id];
      });
    }

    function saveActiveYears() {
      if (variants[activeVariant]) variants[activeVariant].years = variantYears();
    }

    function renderVariantTabs() {
      if (!variantBar || !variantTabs) return;
      variantBar.hidden = false;
      variantTabs.textContent = "";
      variants.forEach((variant, index) => {
        const y = variant.years;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "variant-tab" + (index === activeVariant ? " is-active" : "");
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(index === activeVariant));
        const family = variant.scope === "family";
        /* Zamiast trzech cyfr „2 / 5 / brak” każdy scenariusz mówi wprost,
           czego dotyczy i na ile lat. Wiersze idą jeden pod drugim. */
        const yearsPhrase = (value) => `na ${value} ${latLabel(+value)}`;
        const illLine = y.ill && y.ill !== "0"
          ? `Ochrona dochodu na wypadek zachorowania ${yearsPhrase(y.ill)}`
          : "Ochrona dochodu na wypadek zachorowania: uzupełnij lata";
        const invLine = y.inv && y.inv !== "0"
          ? `Ochrona dochodu na wypadek inwalidztwa ${yearsPhrase(y.inv)}`
          : "Ochrona dochodu na wypadek inwalidztwa: uzupełnij lata";
        /* Śmierć: „brak ochrony”, gdy scenariusz jej nie obejmuje albo gdy
           wpisano 0 lat. Puste lata to jeszcze nie decyzja, więc prosimy o wpis. */
        const deathLine = !family || y.death === "0"
          ? "Ochrona bliskich na wypadek śmierci: brak ochrony"
          : y.death && y.death !== ""
            ? `Ochrona bliskich na wypadek śmierci ${yearsPhrase(y.death)}`
            : "Ochrona bliskich na wypadek śmierci: uzupełnij lata";
        btn.innerHTML = `<b>Scenariusz ${index + 1}</b>` +
          [illLine, invLine, deathLine].map((line) => `<span>${line}</span>`).join("");
        btn.addEventListener("click", () => switchVariant(index));

        /* Scenariusze dodane przez klienta dostają krzyżyk. Pierwszego nie
           usuwamy nigdy, więc przynajmniej jeden scenariusz zostaje. */
        const wrap = document.createElement("div");
        wrap.className = "variant-tab-wrap" + (index > 0 ? " has-remove" : "");
        wrap.appendChild(btn);
        if (index > 0) {
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "variant-remove";
          remove.setAttribute("aria-label", `Usuń scenariusz ${index + 1}`);
          remove.title = `Usuń scenariusz ${index + 1}`;
          remove.textContent = "×";
          remove.addEventListener("click", (event) => {
            event.stopPropagation();
            removeVariant(index);
          });
          wrap.appendChild(remove);
        }
        variantTabs.appendChild(wrap);
      });
      /* Dodanie kolejnego zestawu lat ma sens także po policzeniu wyniku:
         klient porównuje krótszą ochronę z dłuższą, nie tracąc wyniku. */
      if (variantAdd) variantAdd.hidden = variants.length >= MAX_VARIANTS;
      if (variantHint) {
        const anyEmpty = variants.some((variant) => [variant.years.ill, variant.years.inv]
          .concat(variant.scope === "family" ? [variant.years.death] : [])
          .some((v) => v === "" || v == null));
        variantHint.textContent = anyEmpty
          ? "Nowy scenariusz startuje z pustymi latami. Wpisz je sam, a zapiszą się w zakładce. Kolejność lat: zachorowanie, inwalidztwo, śmierć."
          : variants.length > 1
            ? "Każdy scenariusz ma własny zakres i własne lata. Przełączaj je, żeby porównać plan tylko dla siebie z planem obejmującym bliskich."
            : "Dodaj drugi scenariusz, żeby porównać plan tylko dla siebie z planem, który obejmuje też bliskich.";
      }
    }

    /* Usuwamy tylko scenariusze dodane przez klienta. Numeracja idzie od 1,
       więc indeks 0 zostaje na zawsze jako scenariusz bazowy. */
    function removeVariant(index) {
      if (index <= 0 || index >= variants.length) return;
      saveActiveYears();
      variants.splice(index, 1);
      if (activeVariant > index) activeVariant -= 1;
      else if (activeVariant === index) activeVariant = Math.max(0, index - 1);
      if (activeVariant >= variants.length) activeVariant = variants.length - 1;
      applyVariantYears(variants[activeVariant].years);
      applyVariantScope(variants[activeVariant].scope);
      renderVariantTabs();
      setLock();
      if (shown) {
        scenarios.forEach((sc) => sc.classList.toggle("is-calc", isOn(sc.dataset.scenario)));
        syncResultView();
      }
      const tabs = variantTabs && variantTabs.querySelectorAll(".variant-tab");
      if (tabs && tabs[activeVariant]) tabs[activeVariant].focus({ preventScroll: true });
    }

    function switchVariant(index) {
      if (index === activeVariant) return;
      saveActiveYears();
      activeVariant = index;
      applyVariantYears(variants[index].years);
      applyVariantScope(variants[index].scope);
      renderVariantTabs();
      /* Zakres zmienia się razem ze scenariuszem, więc blokady pól
         muszą pójść za nim. */
      setLock();
      /* Po sprawdzeniu przełączanie scenariuszy pokazuje tylko wyniki:
         karty zostają bez pól do wpisywania. */
      if (shown) {
        scenarios.forEach((sc) => sc.classList.toggle("is-calc", isOn(sc.dataset.scenario)));
        syncResultView();
      }
    }

    if (variantAdd) {
      variantAdd.addEventListener("click", () => {
        if (variants.length >= MAX_VARIANTS) return;
        saveActiveYears();
        /* Nowy scenariusz jest pusty: lata wpisuje klient, nic nie jest
           zgadywane za niego. */
        variants.push({ years: { ill: "", inv: "", death: "" }, scope: currentScope() });
        activeVariant = variants.length - 1;
        applyVariantYears(variants[activeVariant].years);
        applyVariantScope(variants[activeVariant].scope);
        renderVariantTabs();
        /* Pola lat muszą być widoczne, skoro trzeba je wypełnić. */
        scenarios.forEach((sc) => { if (isOn(sc.dataset.scenario)) sc.classList.remove("is-calc"); });
        if (button) button.hidden = false;
        syncResultView();
        if (shown) calc();
        const firstYear = $("#y-ill");
        if (firstYear && !firstYear.disabled) firstYear.focus({ preventScroll: true });
      });
    }

    ["ill", "inv", "death"].forEach((id) => {
      const input = $("#y-" + id);
      if (input) {
        input.addEventListener("input", () => {
          saveActiveYears();
          renderVariantTabs();
        });
      }
    });

    /* Choroba i inwalidztwo dotyczą zawsze Ciebie. Śmierć wchodzi do planu
       tylko wtedy, gdy aktywny scenariusz obejmuje bliskich. */
    const isOn = (id) => (id === "death" ? currentScope() === "family" : true);

    /* Kwota wydatków pochodzi wyłącznie z modułu 2. Ekran startowy daje tylko
       szacunek, który nie zastępuje pełnej listy wydatków, więc bez wyniku
       modułu 2 pole czeka zablokowane, z linkiem do uzupełnienia. */
    const expensesReady = (store.data.expensesTotal || 0) > 0;
    const expSource = $("#exp-source");
    const expShareNote = $("#exp-share-note");
    if (expensesReady) {
      /* Kwota do zabezpieczenia to udział z modułu 2, a nie całe wydatki.
         Pole jest tylko podglądem: udział zmienia się suwakiem w module 2. */
      const full = Math.round(Number(store.data.expensesTotal) || 0);
      const part = protectedExpenses(store.data);
      const sharePct = sharePctOf(store.data);
      exp.value = inputMoney(part);
      exp.disabled = true;
      if (expSource) {
        expSource.textContent = "Wspólne dla wszystkich sytuacji. Kwotę przenieśliśmy z modułu 2.";
      }
      if (expShareNote) {
        expShareNote.hidden = false;
        expShareNote.innerHTML = sharePct < 100
          ? `Zabezpieczamy ${sharePct}% wydatków: ${money(part)} z ${money(full)} miesięcznie. <a href="modul-2-wydatki.html#udzial">Zmień</a>`
          : `Zabezpieczamy całość wydatków: ${money(full)} miesięcznie. <a href="modul-2-wydatki.html#udzial">Zmień</a>`;
      }
    } else {
      exp.value = "";
      exp.disabled = true;
      if (expShareNote) expShareNote.hidden = true;
      if (expSource) {
        expSource.innerHTML = 'Kwoty jeszcze nie ma. <a href="modul-2-wydatki.html">Uzupełnij moduł 2: wydatki</a>, a wrócimy tu z gotową kwotą.';
      }
    }

    /* Z szybkiego wyniku przenosimy oszczędności i ochronę: to dane klienta,
       nie szacunek wydatków. Kwota wydatków zostaje z modułu 2. */
    const quick = store.data.quick;
    if (quick) {
      if (quick.savings && !sav.value) sav.value = inputMoney(quick.savings);
      const illCover = $("#c-ill");
      if (quick.coverage && illCover && !illCover.value) illCover.value = inputMoney(quick.coverage);
    }

    /* Wynik wraca tylko wtedy, gdy jest na czym go oprzeć: bez wydatków
       z modułu 2 nie ma czego pokazywać. */
    const savedGap = store.data.gap;
    if (savedGap && expensesReady) {
      if (savedGap.savings != null) sav.value = inputMoney(savedGap.savings);
      if (savedGap.loan != null) loan.value = inputMoney(savedGap.loan);
      /* Starsze zapisy nie mają zakresu w scenariuszu, więc bierzemy go
         z dawnego pola „Bliskich” albo z obecności sytuacji „Śmierć”. */
      const legacyFamily = savedGap.others ?? (Array.isArray(savedGap.scenarios) && savedGap.scenarios.some((s) => s.name === "Śmierć"));

      if (Array.isArray(savedGap.scenarios)) {
        savedGap.scenarios.forEach((s) => {
          const sc = scenarios.find((x) => x.dataset.name === s.name);
          if (!sc) return;
          const id = sc.dataset.scenario;
          const yEl = $("#y-" + id);
          const cEl = $("#c-" + id);
          if (yEl && s.years) yEl.value = s.years;
          if (cEl && s.coverage != null) cEl.value = inputMoney(s.coverage);
          const useEl = $("[data-usesav]", sc);
          if (useEl && s.useSavings != null) useEl.checked = !!s.useSavings;
        });
      }

      if (Array.isArray(savedGap.variants) && savedGap.variants.length) {
        variants = savedGap.variants.slice(0, MAX_VARIANTS).map((variant) => ({
          years: Object.assign({}, variant.years),
          scope: variant.scope === "family" ? "family" : variant.scope === "self" ? "self" : (legacyFamily ? "family" : "self"),
        }));
        activeVariant = Math.min(savedGap.active || 0, variants.length - 1);
        applyVariantYears(variants[activeVariant].years);
      } else {
        variants[0].scope = legacyFamily ? "family" : "self";
      }
      applyVariantScope(variants[activeVariant].scope);

      setLock();
      shown = true;
      calc();
      markCalculated();
    }

    function setLock() {
      scenarios.forEach((sc) => {
        const on = isOn(sc.dataset.scenario);
        sc.classList.toggle("locked", !on);
        $$("input", sc).forEach((input) => { input.disabled = !on; });
      });
      loan.disabled = currentScope() !== "family";
      if (loanField) loanField.style.opacity = currentScope() === "family" ? "1" : ".55";
      calc();
      syncResultView();
    }

    /* Gdy wszystkie zaznaczone sytuacje mają wynik, nagłówki pól znikają
       z karty i strona zaczyna się od pól „Tyle brakuje do spokoju”.
       „Popraw dane” przywraca pola razem z nagłówkami. */
    function syncResultView() {
      if (!gapCard) return;
      const active = scenarios.filter((sc) => isOn(sc.dataset.scenario));
      const allDone = active.length > 0 && active.every((sc) => sc.classList.contains("is-calc"));
      gapCard.classList.toggle("is-result", allDone);
      alignHeads();
    }

    /* Po policzeniu karta chowa pola, zostawia wynik i link do poprawy danych. */
    function markCalculated() {
      scenarios.forEach((sc) => {
        sc.classList.toggle("is-calc", isOn(sc.dataset.scenario));
      });
      /* Wynik jest na ekranie, więc przycisk nie ma czego jeszcze policzyć.
         Pasek przejścia do modułu 4 pokazuje syncCalmGate, gdy odpowiedzi
         na pytania po wyniku są kompletne. */
      button.hidden = true;
      syncResultView();
    }

    /* „Na ile lat…” musi stać na jednej wysokości we wszystkich kolumnach,
       dlatego nagłówki kart wyrównujemy do najwyższego. Po sprawdzeniu
       nagłówki zostają tylko z tytułem, więc wyrównanie znika. */
    let alignTimer = 0;
    function alignHeads() {
      if (!gapCard) return;
      const heads = scenarios.map((sc) => $("header", sc)).filter(Boolean);
      heads.forEach((head) => { head.style.minHeight = ""; });
      if (gapCard.classList.contains("is-result")) return;
      const visible = heads.filter((head) => head.offsetParent !== null);
      const tallest = visible.reduce((max, head) => Math.max(max, head.offsetHeight), 0);
      if (tallest > 0) visible.forEach((head) => { head.style.minHeight = tallest + "px"; });
    }
    $$(".scenario-stats").forEach((details) => details.addEventListener("toggle", alignHeads));
    window.addEventListener("resize", () => {
      clearTimeout(alignTimer);
      alignTimer = setTimeout(alignHeads, 120);
    });

    /* Trzy sytuacje stoją pod zakładkami: na ekranie jest jedna karta naraz,
       więc strona nie przytłacza. Stan zakładki pokazuje, czy luka jest już
       policzona. Klawiatura działa strzałkami w lewo i w prawo. */
    function showScenarioTab(id, focus) {
      if (!["ill", "inv", "death"].includes(id)) id = "ill";
      activeScenarioTab = id;
      scenarios.forEach((sc) => { sc.hidden = sc.dataset.scenario !== id; });
      scenarioTabs.forEach((tab) => {
        const on = tab.dataset.scenarioTab === id;
        tab.classList.toggle("is-active", on);
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
      });
      alignHeads();
      if (focus) {
        const active = scenarioTabs.find((tab) => tab.dataset.scenarioTab === id);
        if (active) active.focus({ preventScroll: true });
      }
    }

    function syncScenarioTabs() {
      scenarioTabs.forEach((tab) => {
        const id = tab.dataset.scenarioTab;
        const r = shown ? last[id] : null;
        const gap = !!(r && r.gap > 0);
        const ok = !!(r && r.gap <= 0);
        tab.classList.toggle("has-gap", gap);
        tab.classList.toggle("has-ok", ok);
        const dot = tab.querySelector(".scenario-tab-dot");
        if (dot) dot.textContent = gap ? "!" : ok ? "✓" : "";
      });
    }

    scenarioTabs.forEach((tab, index) => {
      tab.addEventListener("click", () => showScenarioTab(tab.dataset.scenarioTab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const step = event.key === "ArrowRight" ? 1 : -1;
        const next = (index + step + scenarioTabs.length) % scenarioTabs.length;
        showScenarioTab(scenarioTabs[next].dataset.scenarioTab, true);
      });
    });

    function resetScenario(sc) {
      sc.classList.remove("is-calc");
      $("[data-gap]", sc).textContent = "do policzenia";
      $("[data-msg]", sc).textContent = sc.dataset.scenario === "death"
        ? "Wybierz „Dla siebie i bliskich”, aby odblokować."
        : "Aktywna po wybraniu zakresu powyżej.";
      $("[data-bar]", sc).style.width = "0";
      $("[data-cov]", sc).textContent = "";
      $(".gap-box", sc).classList.remove("small", "ok");
    }

    function calc() {
      const expenses = num(exp.value);
      const savings = num(sav.value);

      scenarios.forEach((sc) => {
        const id = sc.dataset.scenario;
        const on = isOn(id);
        const years = num($("#y-" + id).value);
        const coverage = num($("#c-" + id).value);
        const useSavings = $("[data-usesav]", sc).checked;
        /* Liczba miesięcy zostaje w obliczeniach, ale nie pokazujemy jej na ekranie. */
        const months = Math.round(years * 12);

        if (!on) {
          delete last[id];
          resetScenario(sc);
          return;
        }

        if (!shown) {
          delete last[id];
          $("[data-gap]", sc).textContent = "do policzenia";
          $("[data-msg]", sc).textContent = "Kliknij „Sprawdź moją ochronę”, aby zobaczyć wynik.";
          $("[data-bar]", sc).style.width = "0";
          $("[data-cov]", sc).textContent = "";
          $(".gap-box", sc).classList.remove("small", "ok");
          return;
        }

        /* 0 lat przy śmierci to świadoma rezygnacja z ochrony na życie:
           sytuacja zostaje w planie, ale nie wchodzi do wyniku. */
        const rawYears = String($("#y-" + id).value || "").trim();
        if (id === "death" && rawYears !== "" && !years) {
          delete last[id];
          $("[data-gap]", sc).textContent = money(0);
          $("[data-msg]", sc).textContent = "Świadomie bez ochrony na życie. Wpisz więcej niż 0 lat, jeśli chcesz policzyć bliskich.";
          $("[data-bar]", sc).style.width = "0";
          $("[data-cov]", sc).textContent = "";
          $(".gap-box", sc).classList.remove("small");
          $(".gap-box", sc).classList.add("ok");
          return;
        }

        if (!years || !expenses) {
          delete last[id];
          $("[data-gap]", sc).textContent = "do policzenia";
          $("[data-msg]", sc).textContent = "Dwie liczby wystarczą, żeby zobaczyć wynik: wydatki i okres.";
          $("[data-bar]", sc).style.width = "0";
          $("[data-cov]", sc).textContent = "";
          $(".gap-box", sc).classList.remove("small", "ok");
          return;
        }

        const loanAmount = id === "death" ? num(loan.value) : 0;
        const gross = expenses * months + loanAmount;
        const deducted = useSavings ? Math.min(savings, gross) : 0;
        const need = gross - deducted;
        const gap = need - coverage;
        const coverPct = need > 0 ? Math.min(100, Math.round((coverage / need) * 100)) : 0;

        $("[data-bar]", sc).style.width = coverPct + "%";
        $("[data-cov]", sc).textContent = need > 0 ? `Ochrona pokrywa ${coverPct}% potrzeby` : "";

        const box = $(".gap-box", sc);
        const gapEl = $("[data-gap]", sc);
        const msgEl = $("[data-msg]", sc);

        box.classList.toggle("small", gap > 0);
        box.classList.toggle("ok", gap <= 0);
        gapEl.textContent = gap > 0 ? money(gap) : money(0);
        msgEl.textContent = gap > 0
          ? coverage > 0
            ? `Masz już ${money(coverage)}. To dobry początek, brakuje jeszcze ${money(gap)}.`
            : "Dziś nie masz tej ochrony. Możesz to zmienić."
          : "Masz spokój w tej sytuacji." + (gap < 0 ? ` Zostaje zapas ${money(-gap)}.` : "");

        last[id] = {
          id,
          name: sc.dataset.name,
          months,
          years,
          need,
          coverage,
          gap,
          useSavings,
        };
      });

      updateSummary();
      syncScenarioTabs();
    }

    /* Liczby dla dowolnego wariantu, bez ruszania ekranu: potrzebne do
       zapisu i do wydruku z dodatkowymi scenariuszami. */
    function rowsForVariant(variant) {
      const years = variant.years || {};
      const expenses = num(exp.value);
      const savings = num(sav.value);
      return ["ill", "inv", "death"].map((id) => {
        if (id === "death" && variant.scope !== "family") return null;
        const y = years[id];
        if (!y || !expenses || num(y) <= 0) return null;
        const sc = scenarios.find((item) => item.dataset.scenario === id);
        if (!sc) return null;
        const coverage = num($("#c-" + id).value);
        const useSavings = $("[data-usesav]", sc).checked;
        const months = Math.round(y * 12);
        const loanAmount = id === "death" ? num(loan.value) : 0;
        const gross = expenses * months + loanAmount;
        const need = gross - (useSavings ? Math.min(savings, gross) : 0);
        return {
          id,
          name: sc.dataset.name,
          years: y,
          need: Math.round(need),
          coverage: Math.round(coverage),
          gap: Math.round(need - coverage),
        };
      }).filter(Boolean);
    }

    /* Po wyniku klient sam mówi, czy taka suma daje mu spokój. „Tak” domyka
       korzyść, „Nie” prowadzi do wyższej sumy i rozmowy z doradcą. */
    function yearsLabel(years) {
      return `${years} ${plural(years, "rok", "lata", "lat")}`;
    }

    function calmQuestion(r) {
      const period = yearsLabel(r.years);
      const amount = r.gap > 0
        ? `z sumą ${money(r.gap)} w polisie`
        : "z ochroną, którą już masz";
      if (r.id === "death") {
        return `Czy ${amount} masz spokój, że Twoi bliscy przez ${period} po Twojej śmierci pokryją swoje wydatki?`;
      }
      if (r.id === "inv") {
        return `Czy ${amount} ${g("miałbyś", "miałabyś")} spokój, że przez ${period} po wypadku pokryjesz swoje wydatki?`;
      }
      return `Czy ${amount} ${g("miałbyś", "miałabyś")} spokój, że przez ${period} leczenia pokryjesz swoje wydatki?`;
    }

    function calmAnswer(r, period, key) {
      if (key === "yes") {
        return r.id === "death"
          ? `Dokładnie o to chodzi. Twoi bliscy wiedzą, z czego pokryją wydatki przez ${period}, bez liczenia na pomoc innych. Ta suma to spokój, który można pokazać na papierze.`
          : `Dokładnie o to chodzi. Ta suma zamienia niepewność w konkret: wiesz, z czego pokryjesz wydatki przez ${period}, bez liczenia na ZUS. Spokój z głowy jest teraz zapisany w liczbie.`;
      }
      /* Krótka podpowiedź dla wszystkich trzech sytuacji: bez powtarzania
         instrukcji, którą klient ma w karcie tuż nad pytaniem. */
      return "Rozważ wyższą kwotę ochrony.";
    }

    /* Pytania pojawiają się po jednym: odpowiedziane zostaje z odpowiedzią,
       a pod nim odsłania się następne. Wszystkie odpowiedzi są potrzebne,
       żeby zakończyć moduł. */
    function renderCalm(rows) {
      const list = $("#gap-calm-list");
      if (!list) return;
      const firstOpen = rows.findIndex((r) => !calm[r.id]);
      const visible = firstOpen === -1 ? rows : rows.slice(0, firstOpen + 1);
      list.innerHTML = visible.map((r) => {
        const period = yearsLabel(r.years);
        const chosen = calm[r.id] || "";
        return `<div class="calm-item${chosen ? " is-answered" : ""}" data-calm="${r.id}">
          <h4>${r.name}</h4>
          <p class="calm-question">${calmQuestion(r)}</p>
          <div class="ask-options">
            <button class="ask-btn${chosen === "yes" ? " is-on" : ""}" type="button" data-calm-answer="yes" aria-pressed="${chosen === "yes"}">Tak</button>
            <button class="ask-btn${chosen === "no" ? " is-on" : ""}" type="button" data-calm-answer="no" aria-pressed="${chosen === "no"}">Nie</button>
          </div>
          <p class="ask-answer"${chosen ? "" : " hidden"}>${chosen ? sentenceLines(calmAnswer(r, period, chosen)) : ""}</p>
        </div>`;
      }).join("");
      const answered = rows.filter((r) => calm[r.id]).length;
      const progress = $("#gap-calm-progress");
      if (progress) {
        progress.hidden = !rows.length;
        progress.textContent = answered >= rows.length
          ? `Odpowiedziano na wszystkie ${rows.length} ${plural(rows.length, "pytanie", "pytania", "pytań")}.`
          : `Pytanie ${answered + 1} z ${rows.length}`;
      }
    }

    /* Moduł kończy się dopiero po odpowiedzi na każde pytanie. Pasek
       przejścia do modułu 4 i przycisk składki czekają na komplet. */
    function syncCalmGate(rows) {
      const all = rows.length === 0 || rows.every((r) => calm[r.id]);
      const nextBar = $("#gap-next");
      if (nextBar) nextBar.hidden = !all;
      const done = $("#gap-calm-done");
      if (done) done.hidden = !all;
      const premiumAsk = $("#premium-ask");
      if (premiumAsk) premiumAsk.hidden = !all;
      if (all && shown && !store.progress[3]) complete(3);
    }

    function updateSummary() {
      const rows = ["ill", "inv", "death"].map((id) => last[id]).filter((r) => r && r.need > 0);
      if (!shown || !rows.length) {
        summary.hidden = true;
        return;
      }

      const avg = rows.reduce((sum, r) => sum + Math.min(1, r.coverage / r.need), 0) / rows.length;
      const pct = Math.round(avg * 100);
      const name = String(store.data.name || "").trim();

      summary.hidden = false;
      /* Jedna średnia nie może udawać trzech scenariuszy. Mówimy wprost, co to za liczba. */
      const ile = rows.length === 1 ? "jednej potrzeby" : rows.length === 2 ? "dwóch potrzeb" : "trzech potrzeb";
      $("#sumh").textContent = pct >= 100
        ? (name ? name + ", Twoja ochrona pokrywa" : "Twoja ochrona pokrywa") + " całą potrzebę w wybranych sytuacjach."
        : (name ? name + ", Twoja ochrona pokrywa" : "Twoja ochrona pokrywa") + (rows.length > 1 ? ` średnio ${pct}% ${ile}.` : ` ${pct}% ${ile}.`);
      $("#sumsub").textContent = pct >= 100
        ? "Dobra robota. Pilnuj tylko, by ochrona rosła razem z Twoimi wydatkami."
        : rows.length > 1
          ? "To średnia z niezależnych sytuacji, a nie suma. Najważniejsza jest największa luka, którą widzisz poniżej."
          : "Poniżej widzisz, jaką część tej potrzeby pokrywa Twoja ochrona.";

      const biggest = [...rows].sort((a, b) => b.gap - a.gap)[0];
      const biggestGap = Math.max(0, ...rows.map((r) => r.gap));

      countUp($("#gap-big"), biggestGap, money, 950);
      animateRing($("#gap-ring"), pct);
      const gapBigSub = $("#gap-big-sub");
      if (gapBigSub) {
        gapBigSub.textContent = biggestGap > 0 && biggest
          ? `w sytuacji „${biggest.name}”`
          : "w wybranych sytuacjach. Ochrona pokrywa całą potrzebę";
      }

      /* Jeden pasek na sytuację: pokazuje, jaką część potrzeby pokrywa ochrona. */
      const chart = $("#cover-chart");
      if (chart) {
        chart.innerHTML = rows.map((r) => {
          const cover = Math.min(100, Math.round((r.coverage / r.need) * 100));
          return `<div class="cover-chart-row">
            <span class="cover-chart-label">${r.name}</span>
            <span class="cover-chart-bar"><i style="width:${cover}%"></i></span>
            <b>${cover}%</b>
          </div>`;
        }).join("");
      }

      const actions = [];
      if (biggest && biggest.gap > 0) {
        actions.push(`Największa luka w ochronie: <strong>${money(biggest.gap)}</strong> w sytuacji „${biggest.name}”.`);
      } else {
        actions.push("W wybranych sytuacjach Twoja ochrona pokrywa całą potrzebę. Warto co roku sprawdzać, czy nadąża za wydatkami.");
      }
      actions.push(`Średnie pokrycie trzech sytuacji to <strong>${pct}%</strong>. Resztę domkniesz ochroną dopasowaną do budżetu.`);
      $("#gap-actions").innerHTML = actions.map((a) => `<li>${sentenceBreak(a)}</li>`).join("");
      renderCalm(rows);
      syncCalmGate(rows);

      /* Pasek priorytetów ożywa razem z wynikiem: tylko przy policzonych
         sytuacjach, inaczej zostaje neutralny. */
      highlightPriorities(shown ? Object.keys(last) : []);

      saveData({
        gap: {
          coveragePct: pct,
          capitalGap: Math.round(Math.max(...rows.map((r) => r.gap), 0)),
          scenarios: rows.map((r) => ({ name: r.name, need: Math.round(r.need), gap: Math.round(r.gap), years: r.years, coverage: Math.round(r.coverage), useSavings: !!r.useSavings })),
          variants: variants.map((variant) => ({ years: variant.years, scope: variant.scope, rows: rowsForVariant(variant) })),
          active: activeVariant,
          calm: Object.assign({}, calm),
          expenses: num(exp.value),
          savings: num(sav.value),
          loan: num(loan.value),
        },
      });
    }

    scenarios.forEach((sc) => {
      $$("input", sc).forEach((input) => input.addEventListener("input", calc));
      $$("input", sc).forEach((input) => input.addEventListener("change", calc));
    });
    [exp, sav, loan].forEach((el) => {
      el.addEventListener("input", () => {
        formatMoneyTyping(el);
        calc();
      });
    });

    summary.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-calm-answer]");
      if (!btn) return;
      const item = btn.closest("[data-calm]");
      if (!item) return;
      calm[item.dataset.calm] = btn.dataset.calmAnswer;
      calc();
      /* Nowe pytanie odsłania się pod odpowiedzią. Jeśli wypada poza ekran,
         przewijamy do niego, żeby nie trzeba było szukać. */
      const items = $$(".calm-item", summary);
      const lastItem = items[items.length - 1];
      if (lastItem) {
        const rect = lastItem.getBoundingClientRect();
        if (rect.bottom > window.innerHeight - 8) {
          lastItem.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    });

    button.addEventListener("click", () => {
      if (!expensesReady) {
        msg.hidden = false;
        msg.textContent = "Najpierw uzupełnij moduł 2: wydatki. Bez tej kwoty nie policzymy ochrony.";
        return;
      }
      if (num(exp.value) <= 0) {
        msg.hidden = false;
        msg.textContent = "Policzymy ochronę, gdy wpiszesz miesięczne wydatki. To jedyna liczba, której potrzebujemy.";
        exp.focus();
        return;
      }
      const active = scenarios.filter((sc) => isOn(sc.dataset.scenario));
      const hasPeriod = active.some((sc) => num($("#y-" + sc.dataset.scenario).value) > 0);
      if (!hasPeriod) {
        msg.hidden = false;
        msg.textContent = "Wystarczy jeden okres ochrony, żeby zobaczyć wynik.";
        return;
      }
      if ([exp, sav, loan].some((el) => num(el.value) > 10000000)) {
        msg.hidden = false;
        msg.textContent = "Jedna z kwot jest bardzo duża. Sprawdź, czy nie wpisano dodatkowego zera.";
        return;
      }
      msg.hidden = true;
      shown = true;
      saveActiveYears();
      calc();
      markCalculated();
      showCallBar();
      trackResult(3);
      renderVariantTabs();
      /* complete(3) wywołuje syncCalmGate, gdy wszystkie pytania mają odpowiedź. */
      /* Przewijamy do kart scenariuszy, a nie do podsumowania: tuż pod paskami
         pokrycia widać czerwone pola „Tyle brakuje do spokoju”. */
      const anchor = $(".scenario-grid") || summary;
      const topbar = $(".topbar");
      const offset = (topbar ? topbar.offsetHeight : 0) + 16;
      window.scrollTo({
        top: anchor.getBoundingClientRect().top + window.scrollY - offset,
        behavior: "smooth",
      });
    });

    /* Składki nie liczymy: przycisk nie podaje kwoty, tylko pokazuje kontakt
       do doradcy, który policzy ją dla widocznej luki. */
    const premiumBtn = $("#premium-btn");
    const premiumContact = $("#premium-contact");
    if (premiumBtn && premiumContact) {
      premiumBtn.addEventListener("click", () => {
        /* Po kliknięciu zostaje sam komunikat: składka po ukończeniu planu
           i przejście do modułu 4. Żadnych danych kontaktowych na tym etapie. */
        premiumContact.hidden = false;
        premiumBtn.hidden = true;
        premiumContact.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }

    applyVariantScope(variants[activeVariant].scope);
    setLock();
    renderVariantTabs();
    showScenarioTab(activeScenarioTab);
    syncScenarioTabs();
    alignHeads();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(alignHeads);
  }

  /* =========================================================
     MODUŁ 4: dostęp do ochrony
     ========================================================= */

  /* Pytania 4a do 4g z klasycznej ankiety: każde dotyczy jednej grupy schorzeń,
     o które pyta ankieta przy wniosku. */
  const HISTORY_ITEMS = [
    { key: "histCardio", points: 3, short: "Choroby serca i krążenia", label: "Choroby serca i krążenia, nadciśnienie, cukrzyca lub choroby oddechowe z dusznością" },
    { key: "histCancer", points: 4, short: "Nowotwór lub zmiany nowotworowe", label: "Nowotwór, guz, polipy, zmiany skórne lub węzłów chłonnych" },
    { key: "histDigestive", points: 2, short: "Przewód pokarmowy, wątroba, tarczyca", label: "Choroby przewodu pokarmowego, wątroby, trzustki, tarczycy, nadnerczy lub choroby zakaźne (WZW B i C, HIV)" },
    { key: "histKidney", points: 2, short: "Nerki i układ moczowy", label: "Choroby nerek lub układu moczowo-płciowego" },
    { key: "histNeuro", points: 3, short: "Neurologia i psychiatria", label: "Stwardnienie rozsiane, padaczka, zaburzenia psychiczne, uzależnienie od alkoholu lub narkotyków" },
    { key: "histJoints", points: 1, short: "Kości i stawy", label: "Choroby kości i stawów, rwa kulszowa, dyskopatia" },
    { key: "histSenses", points: 1, short: "Wzrok i słuch", label: "Wady wzroku powyżej 8 dioptrii, jaskra, zaćma lub wady słuchu" },
  ];

  const CAPACITY_QUESTIONS = ["prevDecision", "smoking", "sickLeave", "pending", "family", "riskySport", "riskyWork"]
    .concat(HISTORY_ITEMS.map((item) => item.key));

  const NEXT_STEPS = {
    docs: "Przygotuję ostatnie wyniki badań i listę leków",
    call: "Zadzwonię do doradcy i omówię wynik",
    send: "Wyślę wynik do doradcy",
  };

  /* Imiona w dopełniaczu, do tytułu wydruku („Plan spokoju dla Grzegorza”).
     Najczęstsze imiona mają własne formy, pozostałe odmieniamy regułami. */
  const NAME_GENITIVE = {
    adam: "Adama", adrian: "Adriana", albert: "Alberta", aleksander: "Aleksandra",
    andrzej: "Andrzeja", antoni: "Antoniego", arkadiusz: "Arkadiusza", artur: "Artura",
    bartosz: "Bartosza", bartłomiej: "Bartłomieja", bogdan: "Bogdana", bolesław: "Bolesława",
    cezary: "Cezarego", czesław: "Czesława", damian: "Damiana", daniel: "Daniela",
    dariusz: "Dariusza", dawid: "Dawida", dominik: "Dominika", edward: "Edwarda",
    emil: "Emila", eryk: "Eryka", filip: "Filipa", franciszek: "Franciszka",
    grzegorz: "Grzegorza", henryk: "Henryka", hubert: "Huberta", igor: "Igora",
    ireneusz: "Ireneusza", jacek: "Jacka", jakub: "Jakuba", jan: "Jana",
    janusz: "Janusza", jarosław: "Jarosława", jerzy: "Jerzego", józef: "Józefa",
    kacper: "Kacpra", kamil: "Kamila", karol: "Karola", krzysztof: "Krzysztofa",
    kuba: "Kuby", leszek: "Leszka", łukasz: "Łukasza", maciej: "Macieja",
    marcin: "Marcina", marek: "Marka", mariusz: "Mariusza", mateusz: "Mateusza",
    michał: "Michała", mikołaj: "Mikołaja", miłosz: "Miłosza", norbert: "Norberta",
    oskar: "Oskara", patryk: "Patryka", paweł: "Pawła", piotr: "Piotra",
    przemysław: "Przemysława", rafał: "Rafała", radosław: "Radosława", robert: "Roberta",
    roman: "Romana", sebastian: "Sebastiana", stanisław: "Stanisława", szymon: "Szymona",
    tadeusz: "Tadeusza", tomasz: "Tomasza", wiktor: "Wiktora", władysław: "Władysława",
    wojciech: "Wojciecha", zbigniew: "Zbigniewa", zygmunt: "Zygmunta",
    agata: "Agaty", agnieszka: "Agnieszki", aleksandra: "Aleksandry", alicja: "Alicji",
    amelia: "Amelii", anna: "Anny", ania: "Ani", barbara: "Barbary", basia: "Basi",
    beata: "Beaty", bożena: "Bożeny", dagmara: "Dagmary", danuta: "Danuty",
    dorota: "Doroty", edyta: "Edyty", elżbieta: "Elżbiety", ewa: "Ewy",
    ewelina: "Eweliny", gabriela: "Gabrieli", gosia: "Gosi", grażyna: "Grażyny",
    halina: "Haliny", hanna: "Hanny", helena: "Heleny", iga: "Igi", ilona: "Ilony",
    irena: "Ireny", iwona: "Iwony", izabela: "Izabeli", jadwiga: "Jadwigi",
    janina: "Janiny", joanna: "Joanny", jolanta: "Jolanty", julia: "Julii",
    justyna: "Justyny", kamila: "Kamili", karolina: "Karoliny", kasia: "Kasi",
    katarzyna: "Katarzyny", kinga: "Kingi", klaudia: "Klaudii", krystyna: "Krystyny",
    laura: "Laury", lena: "Leny", lidia: "Lidii", lucyna: "Lucyny",
    magdalena: "Magdaleny", maja: "Mai", małgorzata: "Małgorzaty", maria: "Marii",
    marta: "Marty", martyna: "Martyny", monika: "Moniki", natalia: "Natalii",
    nina: "Niny", ola: "Oli", olga: "Olgi", oliwia: "Oliwii",
    patrycja: "Patrycji", paulina: "Pauliny", renata: "Renaty", roksana: "Roksany",
    sandra: "Sandry", sylwia: "Sylwii", teresa: "Teresy", urszula: "Urszuli",
    weronika: "Weroniki", wiktoria: "Wiktorii", zofia: "Zofii", zosia: "Zosi",
    zuzanna: "Zuzanny", łucja: "Łucji",
  };

  function capitalWord(word) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }

  function genitiveName(raw) {
    const first = String(raw || "").trim().split(/\s+/)[0];
    if (!first) return "";
    const lower = first.toLowerCase();
    if (NAME_GENITIVE[lower]) return capitalWord(NAME_GENITIVE[lower]);

    if (/a$/.test(lower)) {
      // Zdrobnienia: Ania, Kasia, Basia, Ola, Zosia.
      if (/(nia|sia|cia|zia|lia|rza|sza|cza)$/.test(lower)) return capitalWord(lower.slice(0, -1) + "i");
      // Maria, Julia, Natalia, Zofia.
      if (/(ia|ja)$/.test(lower)) return capitalWord(lower.slice(0, -1) + "i");
      return capitalWord(lower.slice(0, -1) + "y");
    }
    if (/y$/.test(lower)) return capitalWord(lower.slice(0, -1) + "ego");
    if (/ek$/.test(lower)) return capitalWord(lower.slice(0, -2) + "ka");
    if (/ec$/.test(lower)) return capitalWord(lower.slice(0, -2) + "ca");
    return capitalWord(lower + "a");
  }

  const CAPACITY_META = {
    standard: {
      label: "Standard",
      title: "Warunki standardowe",
      badge: "badge badge-green",
      lead: "Dobre wiadomości: w Twoich odpowiedziach nie ma nic, co zwykle zmienia ocenę. Ochrona powinna być dostępna na warunkach standardowych.",
      actions: [
        "Wniosek zwykle bez dodatkowych badań, wystarczy krótka ankieta.",
        "Pamiętaj: pełna ankieta przy wniosku jest szersza niż to narzędzie, ale inna ocena zdarza się tylko wtedy, gdy na któreś z pytań odpowiesz „tak”.",
      ],
    },
    elevated: {
      label: "Możliwa wyższa składka",
      title: "Możliwa wyższa składka",
      badge: "badge badge-warn",
      lead: "Jedna lub dwie odpowiedzi „tak” to jeszcze nie powód do zmartwienia. Taka odpowiedź zwykle kończy się krótkim wyjaśnieniem lub wyższą składką, a nie brakiem ochrony.",
      actions: [
        "Przygotuj ostatnie wyniki badań i listę przyjmowanych leków.",
      ],
    },
    individual: {
      label: "Indywidualna ocena ryzyka",
      title: "Indywidualna ocena ryzyka",
      badge: "badge badge-warn",
      lead: "Kilka odpowiedzi „tak” sprawia, że wniosek trafi do indywidualnej oceny. To zwykła ścieżka i nie musi być powodem do zmartwienia: wynik zależy od pełnej ankiety, a nie od jednego zaznaczenia.",
      actions: [
        "Uzupełnij ankietę dokładnie: wiek, palenie i wymiary ciała mają znaczenie.",
        "Licz się z dodatkowymi badaniami albo podwyższoną składką.",
      ],
    },
    consult: {
      label: "Wymaga konsultacji",
      title: "Najpierw rozmowa z doradcą",
      badge: "badge badge-red",
      lead: "Co najmniej jedna odpowiedź wymaga rozmowy przed złożeniem wniosku. To nie odmowa i nie musi być powodem do zmartwienia: doradca sprawdzi dokumentację i podpowie, czy składać teraz, czy poczekać.",
      actions: [
        "Nie składaj wniosku bez konsultacji, bo odrzucenie zostaje w historii i utrudnia kolejne próby.",
        "Przygotuj pełną dokumentację leczenia i aktualne wyniki.",
        "Doradca sprawdzi, czy w Twoim stanie warto składać wniosek teraz, czy poczekać.",
      ],
    },
  };

  let lastCapacity = null;

  function initCapacity() {
    const form = $("#capacity-form");
    if (!form) return;

    const msg = $("#cap-msg");
    const capResult = $("#capacity-result");
    const capEdit = $("#cap-edit");

    /* Po wyniku pytania schodzą z ekranu: zostaje ocena i plan. „Popraw
       odpowiedzi” przywraca ankietę z poprzednimi odpowiedziami. */
    function hideQuestions() {
      form.hidden = true;
      if (capResult) capResult.hidden = false;
    }

    if (capEdit) {
      capEdit.addEventListener("click", () => {
        form.hidden = false;
        if (capResult) capResult.hidden = true;
        form.scrollIntoView({ behavior: "smooth", block: "start" });
        const first = form.querySelector("input");
        if (first) first.focus({ preventScroll: true });
      });
    }

    // Wzrost i wagę przenosimy z modułu 1, żeby nie wpisywać ich drugi raz.
    const savedBody = store.data.risk && store.data.risk.height && store.data.risk.weight
      ? store.data.risk
      : store.data.body;
    if (savedBody && savedBody.height && savedBody.weight) {
      const capHeight = $("#cap-height");
      const capWeight = $("#cap-weight");
      if (capHeight) {
        capHeight.value = savedBody.height;
        capHeight.classList.add("prefilled");
      }
      if (capWeight) {
        capWeight.value = savedBody.weight;
        capWeight.classList.add("prefilled");
      }
      /* Notka mówi tylko o przeniesieniu z modułu 1. Własny zapis modułu 4
         nie jest przeniesieniem, więc wtedy jej nie pokazujemy. */
      const note = $("#cap-body-note");
      if (note) note.hidden = savedBody !== store.data.risk;
    }

    /* Ten sam rytm co w module 1: zdrowie, rodzina i praca, na końcu wniosek.
       Czternaście pytań na jednym ekranie było najcięższym fragmentem strony. */
    const qIntro = $(".q-intro", form);
    const qBlocks = $$(".q-block", form);
    const qActions = $(".form-actions", form);
    const qGroups = [[1, 2, 3, 4], [5, 6, 7], [0]];
    const Q_STEP_NOTES = ["Zdrowie i leczenie", "Rodzina, sport i praca", "Historia i wynik"];
    let qStep = 1;

    const qHead = document.createElement("div");
    qHead.className = "step-head q-steps-head";
    qHead.innerHTML = '<span class="step-count" id="cap-step-count">Krok 1 z 3</span>' +
      '<div class="step-track" id="cap-step-track" role="progressbar" aria-label="Postęp oceny wniosku" aria-valuemin="1" aria-valuemax="3" aria-valuenow="1"><i id="cap-step-fill"></i></div>' +
      '<span class="step-note" id="cap-step-note">Zdrowie i leczenie</span>';
    if (qIntro) qIntro.before(qHead);

    const qHolders = qGroups.map((group, index) => {
      const holder = document.createElement("div");
      holder.className = "q-step";
      holder.dataset.qStep = String(index + 1);
      holder.hidden = index !== 0;
      group.forEach((blockIndex) => { if (qBlocks[blockIndex]) holder.appendChild(qBlocks[blockIndex]); });
      const nav = document.createElement("div");
      nav.className = "step-nav";
      if (index > 0) nav.insertAdjacentHTML("beforeend", `<button class="btn ghost" type="button" data-q-back="${index}">← Wstecz</button>`);
      if (index < 2) nav.insertAdjacentHTML("beforeend", `<button class="btn accent" type="button" data-q-next="${index + 2}">${index === 0 ? "Dalej: rodzina i praca →" : "Dalej: wynik →"}</button>`);
      holder.appendChild(nav);
      if (qActions) form.insertBefore(holder, qActions);
      return holder;
    });

    function showQStep(n, scroll) {
      qStep = clamp(n, 1, 3);
      qHolders.forEach((holder, index) => { holder.hidden = index !== qStep - 1; });
      form.classList.toggle("q-last", qStep === 3);
      const count = $("#cap-step-count");
      if (count) count.textContent = `Krok ${qStep} z 3`;
      const note = $("#cap-step-note");
      if (note) note.textContent = Q_STEP_NOTES[qStep - 1];
      const fill = $("#cap-step-fill");
      if (fill) fill.style.width = (qStep / 3) * 100 + "%";
      const track = $("#cap-step-track");
      if (track) track.setAttribute("aria-valuenow", String(qStep));
      /* Przyklejony pasek zasłaniał początek kroku, więc przewijamy z zapasem
         na jego wysokość, tak samo jak przy komunikacie o brakujących pytaniach. */
      if (scroll && qHead) {
        const topbar = $(".topbar");
        const offset = (topbar ? topbar.offsetHeight : 0) + 12;
        window.scrollTo({
          top: qHead.getBoundingClientRect().top + window.scrollY - offset,
          behavior: "smooth",
        });
      }
    }

    /* Krok puszcza dalej dopiero po odpowiedzi na wszystko, co na nim widać.
       Wcześniej brakujące pytanie wychodziło dopiero przy wyniku i trzeba było
       wracać przez dwa ekrany. */
    function stepMissing(holder) {
      const names = [];
      $$('input[type="radio"]', holder).forEach((input) => {
        if (!names.includes(input.name)) names.push(input.name);
      });
      const missingNames = names.filter((name) => !holder.querySelector(`input[name="${name}"]:checked`));
      const missingFields = $$('input[type="number"]', holder).filter((input) => !input.value.trim());
      return { missingNames, missingFields };
    }

    form.addEventListener("click", (event) => {
      const next = event.target.closest("[data-q-next]");
      const back = event.target.closest("[data-q-back]");
      if (back) {
        showQStep(+back.dataset.qBack, true);
        return;
      }
      if (!next) return;

      const holder = next.closest(".q-step");
      const { missingNames, missingFields } = stepMissing(holder);
      if (missingNames.length || missingFields.length) {
        clearMissing();
        markMissing(missingNames);
        missingFields.forEach((input) => {
          const field = input.closest(".field");
          if (field) field.classList.add("is-missing");
        });
        const text = missingNames.length && missingFields.length
          ? "Uzupełnij brakujące odpowiedzi na tym ekranie, w tym wagę i wzrost."
          : missingFields.length
            ? "Uzupełnij wagę i wzrost, bez nich nie policzymy BMI."
            : missingNames.length === 1
              ? "Zostało jedno pytanie bez odpowiedzi na tym ekranie. Zaznacz „Tak” albo „Nie”, także tam, gdzie odpowiedzią jest „Nie”"
              : `Brakuje ${missingNames.length} z ${CAPACITY_QUESTIONS.length} pytań. Zaznacz „Tak” albo „Nie” w każdym z nich na tym ekranie.`;
        /* Komunikat staje na górze bieżącego kroku, żeby był widoczny razem
           z czerwonymi ramkami, a nie na samym dole formularza. */
        if (msg.parentElement !== holder) holder.insertBefore(msg, holder.firstChild);
        msg.hidden = false;
        msg.textContent = text;
        const topbar = $(".topbar");
        const offset = (topbar ? topbar.offsetHeight : 0) + 12;
        window.scrollTo({
          top: holder.getBoundingClientRect().top + window.scrollY - offset,
          behavior: "smooth",
        });
        return;
      }

      msg.hidden = true;
      showQStep(+next.dataset.qNext, true);
    });

    function warn(text, target) {
      msg.hidden = false;
      msg.textContent = text;
      if (target) target.closest(".q-block").scrollIntoView({ behavior: "smooth", block: "center" });
    }

    const capCounter = $("#cap-counter");
    function paintCapCounter() {
      if (!capCounter) return;
      const answered = CAPACITY_QUESTIONS.filter((name) => form.querySelector(`input[name="${name}"]:checked`)).length;
      capCounter.textContent = `Odpowiedziano ${answered} z ${CAPACITY_QUESTIONS.length} pytań.` +
        (answered === CAPACITY_QUESTIONS.length ? " Wszystko gotowe." : "");
    }
    form.addEventListener("change", paintCapCounter);
    paintCapCounter();

    let lastParsed = null;

    /* Powrót do modułu: wypełniamy formularz zapisanymi odpowiedziami i od razu
       pokazujemy wynik, żeby klient nie zaczynał od pustej ankiety. */
    const savedCap = store.data.capacity;
    if (savedCap && savedCap.answers && savedCap.answers.weight && savedCap.answers.height) {
      const answers = savedCap.answers;
      const capWeight = $("#cap-weight");
      const capHeight = $("#cap-height");
      if (capWeight) capWeight.value = answers.weight;
      if (capHeight) capHeight.value = answers.height;
      CAPACITY_QUESTIONS.forEach((name) => {
        if (!answers[name]) return;
        const input = form.querySelector(`input[name="${name}"][value="${answers[name]}"]`);
        if (input) input.checked = true;
      });
      paintCapCounter();

      const restored = { weight: +answers.weight, height: +answers.height };
      CAPACITY_QUESTIONS.forEach((name) => { restored[name] = answers[name] || "no"; });
      lastParsed = restored;
      lastCapacity = computeCapacity(restored);
      renderCapacity(lastCapacity);
      hideQuestions();
      $("#capacity-next").hidden = false;
      const savedTeaser = $("#plan-teaser");
      if (savedTeaser) {
        savedTeaser.hidden = false;
        const savedKicker = $("#plan-teaser-kicker");
        if (savedKicker) {
          savedKicker.textContent = missingSteps().length
            ? "Plan po wszystkich czterech krokach"
            : "Wszystkie cztery kroki gotowe";
        }
      }
    }

    function clearMissing() {
      $$(".q-block.is-missing", form).forEach((block) => block.classList.remove("is-missing"));
      $$(".field.is-missing", form).forEach((field) => field.classList.remove("is-missing"));
    }

    function markMissing(names) {
      names.forEach((name) => {
        const input = form.querySelector(`input[name="${name}"]`);
        const block = input && input.closest(".q-block");
        if (block) block.classList.add("is-missing");
      });
    }

    // Czerwona ramka znika, gdy tylko pojawi się odpowiedź.
    form.addEventListener("change", (e) => {
      const block = e.target.closest(".q-block");
      if (block) block.classList.remove("is-missing");
    });

    /* Po odpowiedzi „Tak” albo „Nie” ekran idzie do następnego pytania lub
       podpunktu, ale tylko wtedy, gdy to następne pytanie jest poza ekranem.
       Przy poprawianiu wcześniejszej odpowiedzi nic się nie przewija. */
    const answeredBefore = new Set();
    $$('input[type="radio"]', form).forEach((input) => {
      if (input.checked) answeredBefore.add(input.name);
    });

    function nextOpenQuestion(from) {
      const holder = from.closest(".q-step");
      if (!holder) return null;
      const inputs = $$('input[type="radio"]', holder);
      const index = inputs.indexOf(from);
      for (let i = index + 1; i < inputs.length; i += 1) {
        const input = inputs[i];
        if (input.name === from.name) continue;
        const first = holder.querySelector(`input[name="${input.name}"]`);
        if (!first || first.checked) continue;
        return input.closest(".q-item") || input.closest(".q-block");
      }
      return null;
    }

    form.addEventListener("change", (e) => {
      const input = e.target;
      if (!input || input.type !== "radio") return;
      const repeat = answeredBefore.has(input.name);
      answeredBefore.add(input.name);
      if (repeat) return;

      const target = nextOpenQuestion(input);
      if (!target || target.hidden) return;

      const topbar = $(".topbar");
      const offset = (topbar ? topbar.offsetHeight : 0) + 12;
      const rect = target.getBoundingClientRect();
      const onScreen = rect.top >= offset && rect.bottom <= window.innerHeight - 4;
      if (onScreen) return;

      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({
        top: Math.max(0, rect.top + window.scrollY - offset),
        behavior: reduce ? "auto" : "smooth",
      });
    });
    $$("#cap-height, #cap-weight", form).forEach((el) => el.addEventListener("input", () => {
      const field = el.closest(".field");
      if (field) field.classList.remove("is-missing");
      /* Ten sam zapis co w module 1: druga strona bierze wartości stąd. */
      const capHeight = $("#cap-height");
      const capWeight = $("#cap-weight");
      saveBody(capHeight ? capHeight.value : "", capWeight ? capWeight.value : "");
    }));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      clearMissing();
      const data = new FormData(form);

      /* Komunikat trzyma się bieżącego kroku, także po przejściu dalej. */
      const currentStep = qHolders[qStep - 1];
      if (currentStep && msg.parentElement !== currentStep) currentStep.insertBefore(msg, currentStep.firstChild);

      const weight = +data.get("weight");
      const height = +data.get("height");
      if (!(weight >= 35) || !(height >= 120)) {
        msg.hidden = false;
        msg.textContent = "Uzupełnij wagę i wzrost, bez nich nie policzymy BMI.";
        const target = weight >= 35 ? $("#cap-height") : $("#cap-weight");
        const field = target.closest(".field");
        if (field) field.classList.add("is-missing");
        target.focus();
        return;
      }

      const missing = CAPACITY_QUESTIONS.filter((name) => !data.get(name));
      if (missing.length) {
        markMissing(missing);
        const firstBlock = form.querySelector(`input[name="${missing[0]}"]`);
        const holder = firstBlock && firstBlock.closest(".q-step");
        if (holder) showQStep(+holder.dataset.qStep, false);
        warn(
          missing.length === 1
            ? "Zostało jedno pytanie bez odpowiedzi. Zaznacz „Tak” albo „Nie”, także tam, gdzie odpowiedzią jest „Nie”"
            : `Brakuje odpowiedzi na ${missing.length} z ${CAPACITY_QUESTIONS.length} pytań. Zaznacz „Tak” albo „Nie” w każdym z nich.`,
          form.querySelector(`input[name="${missing[0]}"]`)
        );
        return;
      }

      const parsed = { weight, height };
      CAPACITY_QUESTIONS.forEach((name) => { parsed[name] = data.get(name); });

      const result = computeCapacity(parsed);
      lastCapacity = result;
      lastParsed = Object.assign({}, parsed);
      renderCapacity(result);
      hideQuestions();
      showCallBar();
      msg.hidden = true;

      saveData({
        capacity: {
          level: result.level,
          label: CAPACITY_META[result.level].label,
          points: result.points,
          bmi: result.bmi,
          /* Odpowiedzi zapisujemy razem z wynikiem: bez tego powrót do
             modułu oznaczał wypełnianie czternastu pytań od nowa. */
          answers: parsed,
        },
      });

      complete(4);
      $("#capacity-next").hidden = false;
      buildHandoff();
      /* Karta planu stoi od razu pod wynikiem: nie ma już drugiej części
         wyniku, więc nic jej nie zasłania. */
      const teaser = $("#plan-teaser");
      if (teaser) {
        teaser.hidden = false;
        /* Nagłówek nie może obiecywać czterech gotowych kroków, gdy część
           wyników jeszcze nie istnieje. */
        const kicker = $("#plan-teaser-kicker");
        if (kicker) {
          kicker.textContent = missingSteps().length
            ? "Plan po wszystkich czterech krokach"
            : "Wszystkie cztery kroki gotowe";
        }
      }
      $("#capacity-result").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const showPlan = $("#show-plan");
    if (showPlan) {
      showPlan.addEventListener("click", () => {
        const blocked = planBlockedMessage();
        const msg = $("#plan-teaser-msg");
        if (blocked) {
          if (msg) {
            msg.hidden = false;
            msg.textContent = blocked;
          }
          track("plan_blocked");
          return;
        }
        if (msg) msg.hidden = true;
        openPlanModal();
        /* Zamknięcie całego narzędzia idzie na sam koniec, po planie. */
        revealClosing();
        track("plan_open", { from: "teaser" });
      });
    }

    /* Plan otwiera się w dużym oknie na środku ekranu, tak jak dossier doradcy.
       Treść zostaje ta sama, tylko przenosimy ją do okna. */
    let planHome = null;
    function openPlanModal() {
      if (missingSteps().length) return;
      const modal = $("#plan-modal");
      const body = $("#plan-modal-body");
      const handoff = $("#handoff");
      if (!modal || !body || !handoff) return;
      const teaser = $("#plan-teaser");
      if (teaser) teaser.hidden = true;
      /* Plan ma już własne wezwanie do rozmowy: dolny pasek z tym samym
         przyciskiem tylko powtarzałby treść. */
      const nextBar = $("#capacity-next");
      if (nextBar) nextBar.hidden = true;
      /* Plan składamy z zapisu także wtedy, gdy strona była przeładowana
         i wynik przyszedł z przeglądarki, a nie z bieżącego wysłania. */
      buildHandoff();
      if (!planHome) planHome = { parent: handoff.parentNode, next: handoff.nextSibling };
      handoff.hidden = false;
      body.appendChild(handoff);
      modal.hidden = false;
      document.body.classList.add("plan-open");
      const close = $("#plan-modal-close");
      if (close) close.focus();
    }

    function closePlanModal() {
      const modal = $("#plan-modal");
      const handoff = $("#handoff");
      if (!modal) return;
      if (handoff) {
        handoff.hidden = true;
        if (planHome && planHome.parent) planHome.parent.insertBefore(handoff, planHome.next);
      }
      modal.hidden = true;
      document.body.classList.remove("plan-open");
    }

    const planModal = $("#plan-modal");
    if (planModal) {
      planModal.addEventListener("click", (event) => {
        if (event.target === planModal || event.target.closest("#plan-modal-close")) closePlanModal();
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !planModal.hidden) closePlanModal();
      });
    }

    /* Podziękowanie mówi do klienta po imieniu. Imię staje na początku, więc
       zdanie zaczyna się małą literą, żeby czytało się naturalnie. */
    function revealClosing() {
      const closing = $("#closing");
      if (!closing) return;
      const nameEl = $("#closing-name");
      const thanks = $("#closing-thanks");
      const name = String((store.data && store.data.name) || "").trim();
      if (nameEl && name) {
        nameEl.textContent = name + ", ";
        nameEl.hidden = false;
        if (thanks) thanks.textContent = "dziękujemy";
      }
      closing.hidden = false;
    }

    /* Ten sam plan, tylko wejście z górnego paska, z dowolnej strony.
       Link prowadzi do modułu 4 z #plan; tam plan otwiera się od razu. */
    function revealPlan(source) {
      if (!$("#handoff") || missingSteps().length) return;
      openPlanModal();
      revealClosing();
      track("plan_open", { from: source || "topbar" });
    }

    const topbarPlan = $("#topbar-plan");
    if (topbarPlan) {
      topbarPlan.addEventListener("click", (event) => {
        if (missingSteps().length) return;
        /* Na module 4 samo przejście do #plan nie odświeży strony,
           więc plan otwieramy od razu. */
        event.preventDefault();
        revealPlan("topbar");
        try { history.replaceState(null, "", "#plan"); } catch (error) {}
      });
    }

    /* Mocny przycisk „Plan gotowy” w pasku postępu. Na module 4 otwiera okno,
       z innych stron przechodzi do modułu 4 i tam otwiera to samo okno. */
    const planBtn = $("#progress-plan");
    if (planBtn) {
      planBtn.addEventListener("click", () => {
        if (missingSteps().length) return;
        if ($("#handoff")) {
          revealPlan("progress");
          try { history.replaceState(null, "", "#plan"); } catch (error) {}
        } else {
          window.location.href = "modul-4-zdolnosc.html#plan";
        }
      });
    }
    if (location.hash === "#plan" && !missingSteps().length) revealPlan("link");

    const startAgain = $("#start-again");
    if (startAgain) {
      startAgain.addEventListener("click", (event) => {
        event.preventDefault();
        const ok = confirm("Zacząć od początku? Zapisane odpowiedzi i wyniki znikną z tej przeglądarki.");
        if (!ok) return;
        try { localStorage.removeItem("planSpokoju.v2"); } catch (error) {}
        /* Koniec planu i powrót do początku to powrót do pytań o priorytety,
           a nie do cytatu i szybkiego wyniku. */
        window.location.href = "index.html#priorytety";
      });
    }

    const shareSite = $("#share-site");
    if (shareSite) {
      shareSite.addEventListener("click", async () => {
        const out = $("#share-site-msg");
        const url = "https://planspokoju.pl";
        /* Najpierw schowek: działa wszędzie i daje widoczne potwierdzenie.
           Systemowe okno udostępniania zostaje na wypadek, gdy schowek odmówi. */
        try {
          await navigator.clipboard.writeText(url);
          if (out) out.textContent = "Link skopiowany. Wklej go tam, gdzie chcesz go pokazać.";
          return;
        } catch (error) { /* brak dostępu do schowka */ }
        if (navigator.share) {
          try {
            await navigator.share({ title: "Plan spokoju", text: "Cztery kroki do spokoju finansowego.", url });
            return;
          } catch (error) { /* użytkownik anulował */ }
        }
        if (out) out.textContent = url;
      });
    }

    const copy = $("#copy-plan");
    if (copy) {
      copy.addEventListener("click", async () => {
        const text = handoffText();
        try {
          await navigator.clipboard.writeText(text);
          $("#copy-msg").textContent = "Skopiowano. Możesz wkleić podsumowanie w wiadomości do doradcy.";
        } catch {
          const area = document.createElement("textarea");
          area.value = text;
          document.body.appendChild(area);
          area.select();
          try { document.execCommand("copy"); } catch { /* brak schowka */ }
          area.remove();
          $("#copy-msg").textContent = "Podsumowanie zaznaczone. Skopiuj je ręcznie, jeśli schowek jest zablokowany.";
        }
      });
    }

    const printBtn = $("#print-plan");
    if (printBtn) {
      printBtn.addEventListener("click", () => {
        buildPrintSheet();
        const original = document.title;
        const who = genitiveName(store.data.name);
        if (who) {
          // Tytuł dokumentu trafia do nazwy pliku PDF przy „Zapisz jako PDF”.
          document.title = `Plan spokoju dla ${who}`;
          window.addEventListener("afterprint", () => { document.title = original; }, { once: true });
          setTimeout(() => { document.title = original; }, 5000);
        }
        window.print();
      });
    }

    // Zobowiązanie: drobne "tak" zamiast decyzji tak albo nie.
    const commitInputs = $$("#commit-block input[name='nextStep']");
    if (commitInputs.length) {
      const saved = store.data.nextSteps || [];
      commitInputs.forEach((input) => { input.checked = saved.includes(input.value); });
      commitInputs.forEach((input) => input.addEventListener("change", () => {
        saveData({ nextSteps: commitInputs.filter((i) => i.checked).map((i) => i.value) });
        buildPrintSheet();
      }));
    }

    const share = $("#share-plan");
    if (share) {
      share.addEventListener("click", async () => {
        const text = handoffText();
        if (navigator.share) {
          try { await navigator.share({ title: "Plan spokoju", text }); return; } catch { /* anulowano */ }
        }
        try {
          await navigator.clipboard.writeText(text);
          $("#copy-msg").textContent = "Skopiowano. Możesz wysłać podsumowanie bliskiej osobie.";
        } catch {
          $("#copy-msg").textContent = "Nie udało się skopiować. Zaznacz podsumowanie i skopiuj ręcznie.";
        }
      });
    }

    /* Link z liczbami w adresie: klient wysyła go doradcy zamiast dyktować
       kwoty z ekranu. */
    const shareLink = $("#share-link");
    if (shareLink) {
      shareLink.addEventListener("click", async () => {
        const msg = $("#copy-msg");
        const code = resultCode();
        if (!code) {
          if (msg) msg.textContent = "Najpierw policz wynik, żeby powstał link.";
          return;
        }
        const url = location.origin + location.pathname + "#w=" + code;
        try {
          await navigator.clipboard.writeText(url);
          if (msg) msg.textContent = "Link skopiowany. Otworzy te same liczby u doradcy, bez imienia i danych kontaktowych.";
        } catch (error) {
          if (msg) msg.textContent = url;
        }
      });
    }
  }

  function computeCapacity(d) {
    const bmi = d.weight / Math.pow(d.height / 100, 2);
    const bmiTxt = bmi.toFixed(1).replace(".", ",");
    const yes = (name) => d[name] === "yes";
    const factors = [];
    let points = 0;

    // Krótkie hasło na wierzchu, wyjaśnienie schowane pod „Pokaż szczegóły”.
    if (yes("prevDecision")) {
      points += 4;
      factors.push({ title: "Poprzedni wniosek bez standardowych warunków", detail: "Odroczenie, odmowa albo przyjęcie na innych warunkach. Potrzebna będzie historia decyzji." });
    }

    if (yes("smoking")) {
      points += 2;
      factors.push({ title: "Palenie tytoniu", detail: "Zwykle wyższa składka albo dodatkowe pytania." });
    }

    if (bmi > 0 && bmi < 18.5) {
      points += 1;
      factors.push({ title: `BMI ${bmiTxt} (niedowaga)`, detail: "Ankieta zapyta o przyczynę spadku wagi. Potrzebne będzie wyjaśnienie, nie tylko liczba." });
    }
    else if (bmi >= 35) { points += 3; factors.push({ title: `BMI ${bmiTxt} (otyłość znacznego stopnia)`, detail: "Wymaga indywidualnej oceny." }); }
    else if (bmi >= 30) { points += 2; factors.push({ title: `BMI ${bmiTxt} (otyłość)`, detail: "Możliwa podwyższona składka." }); }
    else if (bmi >= 25) { points += 1; factors.push({ title: `BMI ${bmiTxt} (nadwaga)`, detail: "Zwykle bez większych konsekwencji." }); }

    if (yes("sickLeave")) {
      points += 4;
      factors.push({ title: "Zwolnienie lub niezdolność do pracy", detail: "Oceniana jest przyczyna i aktualny stan zdrowia." });
    }

    HISTORY_ITEMS.forEach((item) => {
      if (!yes(item.key)) return;
      points += item.points;
      factors.push({ title: item.short, detail: "Potrzebne będzie rozpoznanie, data leczenia i aktualne wyniki." });
    });

    if (yes("pending")) {
      points += 3;
      factors.push({ title: "Trwająca diagnostyka lub leczenie", detail: "Decyzja może zostać odłożona do czasu wyników." });
    }

    if (yes("family")) {
      points += 1;
      factors.push({ title: "Choroby w rodzinie przed 60. rokiem życia", detail: "Zapytają o stopień pokrewieństwa i wiek zachorowania." });
    }

    if (yes("riskySport")) {
      points += 2;
      factors.push({ title: "Sporty wysokiego ryzyka", detail: "Możliwe dodatkowe pytania, wyłączenie albo wyższa składka." });
    }

    if (yes("riskyWork")) {
      points += 2;
      factors.push({ title: "Praca w trudnych warunkach", detail: "Możliwe dodatkowe pytania, wyłączenie albo wyższa składka." });
    }

    // Każda odpowiedź „tak” albo BMI poza normą wyklucza ścieżkę standardową.
    const bmiOff = bmi > 0 && (bmi < 18.5 || bmi >= 25);
    const individualNeeded = CAPACITY_QUESTIONS.some(yes) || bmiOff;

    let level;
    if (points >= 9) level = "consult";
    else if (points >= 5) level = "individual";
    else if (points >= 2) level = "elevated";
    else level = "standard";

    // Każde „tak” albo BMI poza normą oznacza co najmniej indywidualną ocenę.
    // Wyżej zostaje tylko pełna konsultacja przy dużej liczbie punktów.
    if (level === "standard" || level === "elevated") {
      if (individualNeeded || yes("prevDecision") || yes("sickLeave")) level = "individual";
    }

    if (!factors.length) factors.push({ title: "Brak czynników podwyższających ryzyko", detail: "Profil standardowy. Pełna ankieta przy wniosku jest szersza niż to narzędzie, ale inna ocena zdarza się tylko wtedy, gdy na któreś z pytań odpowiesz „tak”." });

    return {
      level,
      points,
      bmi: Math.round(bmi * 10) / 10,
      factors,
      yesCount: CAPACITY_QUESTIONS.filter(yes).length,
      individual: individualNeeded,
    };
  }

  function renderCapacity(d) {
    trackResult(4);
    const meta = CAPACITY_META[d.level];
    $("#capacity-result").hidden = false;
    $("#cap-title").textContent = meta.title;
    $("#cap-badge").textContent = meta.label;
    $("#cap-badge").className = meta.badge;
    $("#cap-lead").textContent = meta.lead;

    /* Wynik startuje od pierwszej części: powód oceny i jedno zdanie
       wyjaśnienia. Reszta czeka pod przyciskiem, jak w modułach 1–3. */
    $$(".cap-step").forEach((step) => { step.hidden = step.dataset.capStep !== "1"; });
    const planTeaser = $("#plan-teaser");
    if (planTeaser) planTeaser.hidden = false;

    const pathNote = $("#cap-path-note");
    if (pathNote) {
      pathNote.hidden = false;
      pathNote.textContent = d.individual
        ? "Każda odpowiedź „tak” i BMI poza normą (poniżej 18,5 lub od 25) oznaczają indywidualną ocenę ryzyka. To nie odmowa, tylko inny tryb rozpatrzenia wniosku."
        : "Nie zgłosisz żadnego czynnika i BMI jest w normie, więc ścieżka standardowa jest realna.";
    }

    /* Jednym zdaniem mówimy, ile rzeczy zmienia ocenę. Przy czystej ankiecie
       i samym BMI klient od razu wie, że to jedyny powód innej ścieżki. */
    const factorsLead = $("#cap-factors-lead");
    if (factorsLead) {
      const n = d.factors.length;
      factorsLead.textContent = n === 1
        ? "W Twoich odpowiedziach tylko jedna rzecz wpływa na ocenę:"
        : `Na ocenę wpływają ${n} ${n < 5 ? "czynniki" : "czynników"}:`;
    }

    $("#cap-factors").innerHTML = d.factors.map((f) => `
      <li class="factor-item">
        <b>${f.title}</b>
        <details class="factor-more"><summary>Pokaż szczegóły</summary><p>${f.detail}</p></details>
      </li>`).join("");
    const capActions = $("#cap-actions");
    if (capActions) capActions.innerHTML = meta.actions.map((a) => `<li>${a}</li>`).join("");
  }

  function handoffRows() {
    const d = store.data;
    const rows = [];
    if (d.risk?.groups) {
      const statuses = { none: "brak czynników z listy", elevated: "czynniki obecne", high: "czynniki obecne" };
      rows.push([
        "Ryzyko zdrowotne",
        d.risk.groups.map((g) => `${g.name}: ${statuses[g.status] || g.status}`).join("; "),
      ]);
    } else if (d.risk?.overall) {
      rows.push(["Ryzyko zdrowotne", `${d.risk.overall}/100 (${d.risk.level})`]);
    }
    if (d.expensesTotal) {
      const { full, pct, part } = protectedExpensesInfo(d);
      rows.push(["Wydatki miesięczne", pct < 100 ? `${money(part)} (${pct}% z ${money(full)})` : money(part)]);
    }
    if (d.expensesHarmful) {
      rows.push(["Przyjemności", money(d.expensesHarmful)]);
    }
    if (d.gap) {
      rows.push(["Luka w ochronie", money(d.gap.capitalGap)]);
      rows.push(["Poziom zabezpieczenia", d.gap.coveragePct + "%"]);
      rows.push(["Zakres planu", (d.gap.scenarios || []).some((s) => s.name === "Śmierć") ? "Ty i bliscy" : "tylko Ty"]);
      const biggestGap = (d.gap.scenarios || []).reduce((a, b) => (b.gap > (a?.gap || 0) ? b : a), null);
      if (biggestGap && biggestGap.gap > 0) {
        rows.push(["Największa luka w ochronie", `${money(biggestGap.gap)} (${biggestGap.name})`]);
      }
    }
    if (d.capacity) {
      rows.push([
        "Ścieżka ochrony",
        CAPACITY_META[d.capacity.level]?.label || d.capacity.label,
      ]);
    }
    const extra = extraPlanInfo();
    if (extra) {
      rows.push([
        "Koszty leczenia",
        `${extra.scope}: ${extra.people.map((person) => `${person.name} (${person.age} ${latLabel(person.age)})`).join(", ")}`,
      ]);
      rows.push(["Składka za koszty leczenia", `${money(extra.total)} miesięcznie`]);
    }
    if (topPriority()) rows.push(["Twój priorytet", topPriority()]);
    rows.push(["Składka za ochronę", "do obliczenia przez doradcę"]);
    return rows;
  }

  function buildHandoff() {
    const d = store.data;

    /* Ekran wyniku: jedna liczba, jedno zdanie, jedna akcja. Reszta żyje
       w rozwinięciu. */
    const gapValue = d.gap && d.gap.capitalGap != null ? d.gap.capitalGap : 0;
    countUp($("#plan-big"), gapValue, money, 900);
    const biggest = (d.gap && d.gap.scenarios || []).reduce((a, b) => (b.gap > (a?.gap || 0) ? b : a), null);
    const bigSub = $("#plan-big-sub");
    if (bigSub) {
      bigSub.textContent = gapValue > 0 && biggest
        ? `w sytuacji „${biggest.name}”`
        : "w Twoich odpowiedziach";
    }
    const planSentence = $("#plan-sentence");
    if (planSentence) {
      planSentence.innerHTML = sentenceLines(gapValue > 0
        ? "Tyle brakuje Ci do pełnej ochrony. Doradca przeliczy, ile kosztuje domknięcie tej luki w Twoim budżecie."
        : "Twoja ochrona pokrywa policzone potrzeby. Warto sprawdzić, czy nadąża za wydatkami.");
    }

    const grid = $("#final-summary");
    if (grid) {
      const items = [
        ["Czynniki ryzyka", d.risk ? `${d.risk.totalFactors} z ${d.risk.of || RISK_TOTAL}` : "brak danych"],
        ["Wydatki miesięczne", d.expensesTotal ? money(protectedExpenses(d)) : "brak danych"],
        ["Największa luka", d.gap && d.gap.capitalGap != null ? money(d.gap.capitalGap) : "brak danych"],
        ["Ścieżka wniosku", d.capacity ? CAPACITY_META[d.capacity.level].label : "brak danych"],
      ];
      grid.innerHTML = items.map(([label, value]) =>
        `<div class="summary-tile"><small>${label}</small><b>${value}</b></div>`).join("");
    }

    const sentence = $(".summary-sentence");
    if (sentence) {
      const label = topPriority();
      sentence.textContent = label
        ? `${g("Zacząłeś", "Zaczęłaś")} od „${label}”. Te liczby pokazują, gdzie jesteś.`
        : "Cztery liczby, które streszczają Twoją sytuację.";
    }

    const rows = handoffRows();
    $("#handoff-list").innerHTML = rows
      .map(([label, value]) => `<li><span>${label}</span><b>${value}</b></li>`)
      .join("");

    /* Plan kosztów leczenia z modułu dodatkowego: zakres, osoby i składka.
       Karta pokazuje się tylko wtedy, gdy klient kogoś wskazał. */
    const extra = extraPlanInfo();
    const extraBox = $("#plan-extra");
    if (extraBox) {
      extraBox.hidden = !extra;
      if (extra) {
        const scopeEl = $("#plan-extra-scope");
        if (scopeEl) scopeEl.textContent = `Zakres: ${extra.scope}`;
        const listEl = $("#plan-extra-list");
        if (listEl) {
          listEl.innerHTML = extra.people.map((person) => `<li>
            <span>${escHtml(person.name)} <small>${escHtml(extraRoleLabel(person.role))}, ${person.age} ${latLabel(person.age)}</small></span>
            <b>${money(person.premium)}</b>
          </li>`).join("");
        }
        const totalEl = $("#plan-extra-total");
        if (totalEl) totalEl.textContent = money(extra.total);
      }
    }
    buildPrintSheet();
  }

  function handoffText() {
    const lines = ["PLAN SPOKOJU: podsumowanie analizy", "Data: " + new Date().toLocaleDateString("pl-PL"), ""];
    handoffRows().forEach(([label, value]) => lines.push(label + ": " + value));
    lines.push("");
    const steps = (store.data.nextSteps || []).filter((key) => NEXT_STEPS[key]).map((key) => NEXT_STEPS[key]);
    if (steps.length) {
      lines.push("Następny krok: " + steps.join("; ") + ".");
      lines.push("");
    }
    lines.push("Kontakt do doradcy: Krzysztof Gonet, tel. 510 464 331.");
    return lines.join("\n");
  }

  /* ---------- One-pager do druku / PDF ---------- */

  function escHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildPrintSheet() {
    const sheet = $("#print-sheet");
    if (!sheet) return;

    const d = store.data;
    const today = new Date().toLocaleDateString("pl-PL");
    const name = String(d.name || "").trim();
    const who = genitiveName(name);
    const capMeta = d.capacity ? CAPACITY_META[d.capacity.level] : null;
    const statusLabel = (status) => (RISK_STATUS[status] || {}).label || status;
    const expInfo = protectedExpensesInfo(d);

    const blocks = [
      {
        n: "01",
        label: "Ryzyko zdrowotne",
        value: d.risk ? `${d.risk.totalFactors} z ${d.risk.of || RISK_TOTAL} czynników` : "brak danych",
        lines: d.risk?.groups?.length
          ? d.risk.groups.map((g) => `${g.name}: ${String(statusLabel(g.status)).toLowerCase()}`)
          : ["Ankieta ryzyka nie została wypełniona."],
      },
      {
        n: "02",
        label: "Wydatki miesięczne",
        value: d.expensesTotal ? money(expInfo.part) : "brak danych",
        lines: d.expensesTotal
          ? [...(expInfo.pct < 100
              ? [`Zabezpieczamy ${expInfo.pct}% wydatków (${money(expInfo.full)} miesięcznie).`]
              : []),
             `W skali roku: ${money(expInfo.part * 12)}`,
             ...(d.expensesHarmful ? [`Przyjemności: ${money(d.expensesHarmful)} miesięcznie. Część tej kwoty możesz przeznaczyć na ochronę.`] : [])]
          : ["Moduł wydatków nie został wypełniony."],
      },
      {
        n: "03",
        label: "Luka w ochronie",
        value: d.gap ? money(d.gap.capitalGap) : "brak danych",
        lines: d.gap
          ? [`Poziom zabezpieczenia: ${d.gap.coveragePct}%`, `Zakres planu: ${(d.gap.scenarios || []).some((s) => s.name === "Śmierć") ? "Ty i bliscy" : "tylko Ty"}`, `Miesięczne potrzeby: ${money(d.gap.expenses || d.expensesTotal || 0)}`,
             ...((d.gap.scenarios || []).reduce((a, b) => (b.gap > (a?.gap || 0) ? b : a), null)?.gap > 0
               ? [`Największa luka w ochronie: ${money((d.gap.scenarios || []).reduce((a, b) => (b.gap > (a?.gap || 0) ? b : a), null).gap)} w sytuacji „${(d.gap.scenarios || []).reduce((a, b) => (b.gap > (a?.gap || 0) ? b : a), null).name}”.`]
               : [])]
          : ["Moduł ochrony nie został wypełniony."],
      },
      {
        n: "04",
        label: "Ścieżka ochrony",
        value: capMeta ? capMeta.label : "brak danych",
        lines: d.capacity
          ? [`BMI ${String(d.capacity.bmi).replace(".", ",")}`, `Ocena na podstawie ${CAPACITY_QUESTIONS.length} pytań ankiety.`]
          : ["Ankieta nie została wypełniona."],
      },
    ];

    const scenarios = d.gap?.scenarios || [];
    const table = scenarios.length
      ? `<table class="ps-table">
          <thead><tr><th>Scenariusz</th><th class="num">Potrzeba</th><th class="num">Twoja ochrona</th><th class="num">Luka w ochronie</th></tr></thead>
          <tbody>${scenarios.map((s) => `<tr>
            <td>${escHtml(s.name)}</td>
            <td class="num">${money(s.need)}</td>
            <td class="num">${money(Math.max(0, s.need - s.gap))}</td>
            <td class="num">${money(s.gap)}</td>
          </tr>`).join("")}</tbody>
        </table>`
      : "";

    /* Warianty okresu: każdy policzony scenariusz dostaje wiersz, a przy mniej
       niż trzech zostaje puste miejsce na kolejny, do omówienia na wydruku. */
    const gapVariants = (d.gap && Array.isArray(d.gap.variants)) ? d.gap.variants : [];
    const lata = (value) => {
      const n = Number(value) || 0;
      if (n === 1) return "rok";
      const rest = n % 10;
      const tens = n % 100;
      return rest >= 2 && rest <= 4 && !(tens >= 12 && tens <= 14) ? "lata" : "lat";
    };
    let variantTable = "";
    if (gapVariants.length > 1) {
      const rowsHtml = gapVariants.map((variant, index) => {
        const years = variant.years || {};
        const biggest = (variant.rows || []).reduce((a, b) => (b.gap > (a ? a.gap : 0) ? b : a), null);
        const family = variant.scope === "family";
        const deathYears = family ? Number(years.death) || 0 : 0;
        return `<tr>
          <td>Scenariusz ${index + 1} · ${family ? "z bliskimi" : "tylko dla siebie"}</td>
          <td>${years.ill || 0} ${lata(years.ill)}</td>
          <td>${years.inv || 0} ${lata(years.inv)}</td>
          <td>${deathYears > 0 ? `${deathYears} ${lata(deathYears)}` : "brak"}</td>
          <td class="num">${biggest ? money(biggest.gap) : "nie dotyczy"}</td>
        </tr>`;
      }).join("");
      const blanks = Array.from({ length: Math.max(0, 3 - gapVariants.length) })
        .map(() => `<tr class="ps-blank"><td>Scenariusz do omówienia</td><td>___ lat</td><td>___ lat</td><td>___ lat</td><td class="num">___ zł</td></tr>`)
        .join("");
      variantTable = `<h2 class="ps-h2">Warianty okresu ochrony</h2>
        <table class="ps-table">
          <thead><tr><th>Wariant</th><th>Zachorowanie</th><th>Inwalidztwo</th><th>Śmierć</th><th class="num">Największa luka</th></tr></thead>
          <tbody>${rowsHtml}${blanks}</tbody>
        </table>`;
    }

    /* Koszty leczenia z modułu dodatkowego: osobna tabela w one-pagerze,
       żeby zakres dla klienta i bliskich był widoczny na wydruku. */
    const extra = extraPlanInfo();
    let extraSection = "";
    if (extra) {
      extraSection = `<h2 class="ps-h2">Koszty leczenia: ${escHtml(extra.scope)}</h2>
        <table class="ps-table">
          <thead><tr><th>Osoba</th><th>Wiek</th><th class="num">Składka miesięczna</th></tr></thead>
          <tbody>${extra.people.map((person) => `<tr>
            <td>${escHtml(person.name)} <small>${escHtml(extraRoleLabel(person.role))}</small></td>
            <td>${person.age} ${latLabel(person.age)}</td>
            <td class="num">${money(person.premium)}</td>
          </tr>`).join("")}
          <tr><td><b>Razem miesięcznie</b></td><td></td><td class="num"><b>${money(extra.total)}</b></td></tr></tbody>
        </table>`;
    }

    const next = [
      "Składkę policzy doradca na podstawie tego podsumowania.",
      d.capacity && d.capacity.level !== "standard"
        ? g("Jeśli w ankiecie zaznaczyłeś choroby lub diagnostykę, przygotuj dokumentację medyczną przed rozmową.", "Jeśli w ankiecie zaznaczyłaś choroby lub diagnostykę, przygotuj dokumentację medyczną przed rozmową.")
        : "Wróć do analizy, gdy zmienią się wydatki, praca lub stan zdrowia.",
    ];
    const declared = (d.nextSteps || []).filter((key) => NEXT_STEPS[key]).map((key) => NEXT_STEPS[key]);
    if (declared.length) {
      next.push(`Twój następny krok: ${declared.join("; ")}.`);
    }

    sheet.innerHTML = `
      <div class="ps-head">
        <img class="ps-emblem" src="assets/illus-tarcza.svg" alt="" aria-hidden="true">
        <div>
          <p class="ps-brand">Plan spokoju</p>
          <h1 class="ps-title">${who ? `Plan spokoju dla ${escHtml(who)}` : "Podsumowanie analizy ochrony"}</h1>
        </div>
        <div class="ps-meta"><span>Data</span><b>${today}</b></div>
      </div>

      <div class="ps-grid">
        ${blocks.map((b) => `
          <div class="ps-block">
            <p class="ps-num">${b.n}</p>
            <p class="ps-label">${b.label}</p>
            <p class="ps-value">${b.value}</p>
            <ul>${b.lines.map((line) => `<li>${line}</li>`).join("")}</ul>
          </div>`).join("")}
      </div>
      ${table}
      ${variantTable}
      ${extraSection}
      <h2 class="ps-h2">Co dalej</h2>
      <ul class="ps-list">${next.map((item) => `<li>${item}</li>`).join("")}</ul>
      <div class="ps-foot">
        <div class="ps-contact">
          <b>Krzysztof Gonet</b>
          <span>Doradca · tel. 510 464 331</span>
        </div>
        <p class="ps-note">
          Składkę oblicza doradca. To podsumowanie nie jest ofertą ani decyzją o przyznaniu ochrony.
          Zakres ochrony określają warunki umowy. Dane pochodzą z ankiety wypełnionej w przeglądarce
          i nie zastępują pełnej ankiety przy wniosku.
        </p>
      </div>`;
  }

  /* Kafelek na komputerze odsłania treść po najechaniu myszą. Na dotyku,
     gdzie najechania nie ma, pierwsze dotknięcie rozwija treść w miejscu,
     a dopiero drugie wchodzi do modułu. */
  function initTiles() {
    const tiles = $$("[data-tile]");
    if (!tiles.length) return;
    const touch = window.matchMedia("(hover: none), (max-width: 720px)");
    if (!touch.matches) return;

    tiles.forEach((tile) => {
      const body = $(".tile-body", tile);
      if (!body) return;
      if (!body.id) body.id = "tile-body-" + (tile.dataset.tile || "x");
      tile.setAttribute("aria-controls", body.id);
      tile.setAttribute("aria-expanded", "false");

      tile.addEventListener("click", (event) => {
        /* Enter i spacja to klawiatura: tam od razu przechodzimy dalej. */
        if (event.detail === 0) return;
        if (tile.classList.contains("is-open")) return;
        event.preventDefault();
        tiles.forEach((other) => {
          if (other === tile) return;
          other.classList.remove("is-open");
          other.setAttribute("aria-expanded", "false");
        });
        tile.classList.add("is-open");
        tile.setAttribute("aria-expanded", "true");
        tile.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
  }

  /* Pytania otwierające moduł dodatkowy idą jedno po drugim na pełnym ekranie,
     tak jak plansza priorytetów: dopóki klient nie przejdzie wszystkich,
     reszta strony czeka ukryta pod spodem. Po ostatnim pytaniu wraca strona
     modułu, a pytania zostają w niej jako zwykła lista. */
  function initCostQuestions() {
    const section = $(".cost-need");
    const list = $(".cost-need .need-list");
    if (!section || !list) return;
    const items = Array.from(list.children).filter((el) => el.tagName === "LI");
    if (items.length < 2) return;
    /* Pytania wracają przy każdym wejściu do modułu: to wprowadzenie,
       które klient przechodzi po kolei, zanim zobaczy resztę strony. */
    const close = $(".cost-need .need-close");
    const heading = $("h2", section);
    if (heading) heading.id = "cost-intro-title";

    const overlay = document.createElement("div");
    overlay.className = "cost-intro";
    overlay.id = "cost-intro";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "cost-intro-title");
    const inner = document.createElement("div");
    inner.className = "cost-intro-in";
    overlay.appendChild(inner);

    const anchor = section.nextSibling;
    const parent = section.parentNode;
    inner.appendChild(section);
    document.body.appendChild(overlay);
    document.body.classList.add("cost-intro-open");

    const nav = document.createElement("div");
    nav.className = "need-nav";
    nav.innerHTML =
      '<span class="need-progress" aria-live="polite"></span>' +
      '<button class="btn accent" type="button" data-need-next>Następne pytanie →</button>';
    list.insertAdjacentElement("afterend", nav);
    const progress = $(".need-progress", nav);
    const nextBtn = $("[data-need-next]", nav);
    let at = 0;

    if (close) close.hidden = true;

    function paint() {
      items.forEach((item, index) => {
        item.classList.add("is-step");
        item.style.counterReset = "need " + index;
        item.hidden = index !== at;
        const details = $("details", item);
        if (details) details.open = index === at;
      });
      progress.textContent = `Pytanie ${at + 1} z ${items.length}`;
      const last = at === items.length - 1;
      nextBtn.textContent = last ? "Przejdź do modułu →" : "Następne pytanie →";
      if (close) {
        close.hidden = !last;
        if (last) {
          close.classList.remove("is-in");
          void close.offsetWidth;
          close.classList.add("is-in");
        }
      }
    }

    function finish() {
      saveData({ costIntroDone: true });
      items.forEach((item) => {
        item.hidden = false;
        item.classList.remove("is-step");
        item.style.counterReset = "";
        const details = $("details", item);
        if (details) details.open = false;
      });
      nav.remove();
      if (close) {
        close.hidden = false;
        close.classList.remove("is-in");
      }
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(section, anchor);
      else parent.appendChild(section);
      overlay.remove();
      document.body.classList.remove("cost-intro-open");
      window.scrollTo({ top: 0 });
      document.dispatchEvent(new Event("cost-intro-done"));
      track("cost_intro_done");
    }

    nextBtn.addEventListener("click", () => {
      if (at >= items.length - 1) {
        finish();
        return;
      }
      at += 1;
      paint();
      overlay.scrollTo({ top: 0, behavior: "smooth" });
      const sum = $("summary", items[at]);
      if (sum) sum.focus({ preventScroll: true });
    });

    paint();
  }

  /* =========================================================
     Start
     ========================================================= */

  function initDataTools() {
    const exportBtn = $("#export-data");
    const importBtn = $("#import-data");
    const importFile = $("#import-file");
    const msg = $("#data-msg");
    if (!exportBtn && !importBtn) return;

    const say = (text) => { if (msg) { msg.hidden = false; msg.textContent = text; } };

    if (exportBtn) {
      exportBtn.addEventListener("click", () => {
        const payload = { app: "plan-spokoju", version: 2, savedAt: new Date().toISOString(), store };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "plan-spokoju-kopia.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        say("Kopia została pobrana. Trzymaj ją tam, gdzie łatwo ją odnajdziesz.");
      });
    }

    if (importBtn && importFile) {
      importBtn.addEventListener("click", () => importFile.click());
      importFile.addEventListener("change", () => {
        const file = importFile.files && importFile.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            const incoming = parsed.store || parsed;
            if (!incoming || typeof incoming !== "object" || !incoming.progress || !incoming.data) {
              throw new Error("zły plik");
            }
            if (doneCount() > 0 && !confirm("Wczytać kopię i zastąpić obecny postęp?")) return;
            store = { progress: incoming.progress, data: incoming.data };
            persist();
            say("Kopia wczytana. Odświeżamy stronę.");
            setTimeout(() => window.location.reload(), 600);
          } catch {
            say("Ten plik nie wygląda na kopię z Planu spokoju.");
          } finally {
            importFile.value = "";
          }
        };
        reader.readAsText(file);
      });
    }
  }

  /* =========================================================
     MODUŁ DODATKOWY: koszty leczenia
     ========================================================= */

  const COST_BANDS = [
    [0, 18, 62],
    [19, 24, 87],
    [25, 29, 97],
    [30, 34, 107],
    [35, 39, 118],
    [40, 44, 130],
    [45, 49, 148],
    [50, 54, 167],
    [55, 59, 188],
    [60, 64, 211],
    [65, 69, 249],
    [70, 74, 274],
    [75, 79, 294],
    [80, 85, 312],
  ];

  const costPremium = (age) => {
    const band = COST_BANDS.find(([from, to]) => age >= from && age <= to);
    return band ? band[2] : null;
  };

  /* Moduł dodatkowy: cztery zakładki zamiast jednego długiego ciągu.
     Jedna sekcja widoczna naraz, więc strona jest krótka. */
  function initCostTabs() {
    const nav = document.querySelector(".cost-tabs");
    if (!nav) return;
    const tabs = Array.from(nav.querySelectorAll(".cost-tab"));
    const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls"))).filter(Boolean);
    if (!panels.length) return;

    /* Górny pasek jest przyklejony i ma zmienną wysokość, bo siedzi w nim
       pasek priorytetów. Mierzymy go, żeby zakładki nie chowały się pod nim. */
    function headerHeight() {
      const topbar = document.querySelector(".topbar");
      return topbar ? topbar.offsetHeight : 0;
    }
    function syncHeaderHeight() {
      document.documentElement.style.setProperty("--header-h", headerHeight() + "px");
    }
    syncHeaderHeight();
    window.addEventListener("resize", syncHeaderHeight);

    function show(id, scroll) {
      syncHeaderHeight();
      tabs.forEach((tab) => {
        if (tab.getAttribute("aria-controls") === id) tab.setAttribute("aria-current", "true");
        else tab.removeAttribute("aria-current");
      });
      panels.forEach((panel) => { panel.hidden = panel.id !== id; });
      if (scroll) {
        const gap = 14;
        const top = nav.getBoundingClientRect().top;
        if (top < headerHeight() + gap) {
          window.scrollTo({ top: top + window.scrollY - headerHeight() - gap, behavior: "smooth" });
        }
      }
      try { history.replaceState(null, "", "#" + id); } catch (e) { /* plik lokalny */ }
    }

    function panelOf(el) {
      const panel = el && el.closest ? el.closest(".cost-panel") : null;
      return panel ? panel.id : null;
    }

    tabs.forEach((tab) => {
      tab.addEventListener("click", (event) => {
        event.preventDefault();
        show(tab.getAttribute("aria-controls"), true);
      });
    });

    /* Kotwica z innej strony, na przykład #plan-pick, otwiera swoją sekcję. */
    const panelFromHash = () => panelOf(location.hash ? document.getElementById(location.hash.slice(1)) : null);
    show(panelFromHash() || panels[0].id, false);
    window.addEventListener("hashchange", () => {
      const id = panelFromHash();
      if (id) show(id, false);
    });
  }

  function initCost() {
    const ageEl = $("#cost-age");
    if (!ageEl) return;

    const amount = $("#cost-amount");
    const unit = $("#cost-unit");
    const meta = $("#cost-meta");
    const note = $("#cost-note");
    const compare = $("#cost-compare");
    const rows = $$("#prem-table tbody tr");
    const rangeEl = $("#cost-age-range");
    const bandsEl = $("#cost-bands");

    /* Paski wszystkich przedziałów wieku: wysokość rośnie z kwotą składki.
       Kliknięcie paska ustawia wiek z jego przedziału. */
    if (bandsEl) {
      const top = Math.max(...COST_BANDS.map((band) => band[2]));
      bandsEl.innerHTML = COST_BANDS.map(([from, to, premium]) =>
        `<span class="cost-band" data-band-age="${from}" style="--h:${Math.round((premium / top) * 100)}%">` +
        `<i aria-hidden="true"></i><small>${from}</small></span>`).join("");
      bandsEl.addEventListener("click", (event) => {
        const bar = event.target.closest("[data-band-age]");
        if (!bar) return;
        const age = Number(bar.dataset.bandAge);
        if (!isFinite(age)) return;
        ageEl.value = String(age);
        if (rangeEl) rangeEl.value = String(age);
        render();
      });
    }

    function paintBands(age) {
      if (!bandsEl) return;
      $$(".cost-band", bandsEl).forEach((bar, index) => {
        const band = COST_BANDS[index];
        bar.classList.toggle("is-on", !!band && isFinite(age) && age >= band[0] && age <= band[1]);
      });
    }

    function clearActive() {
      rows.forEach((row) => row.classList.remove("is-active"));
    }

    function render() {
      const raw = ageEl.value.trim();
      const age = raw === "" ? NaN : Math.floor(Number(raw));
      clearActive();
      paintBands(age);
      if (rangeEl && isFinite(age)) rangeEl.value = String(clamp(age, 0, 85));

      const aside = $("#cost-set-aside");

      if (!isFinite(age) || age < 0) {
        amount.textContent = "wpisz wiek";
        unit.textContent = "składka miesięczna";
        meta.innerHTML = "<p>Podaj wiek, a pokażemy składkę z tabeli poniżej. Kwoty są miesięczne i dotyczą jednej osoby.</p>";
        note.hidden = true;
        if (compare) compare.hidden = true;
        if (aside) aside.hidden = true;
        return;
      }

      if (age > 85) {
        amount.textContent = "do 85 lat";
        unit.textContent = "górna granica wieku";
        meta.innerHTML = "<p>Ochronę można utrzymać do 85. roku życia. Dla starszych osób ten produkt nie jest dostępny.</p>";
        note.hidden = true;
        if (compare) compare.hidden = true;
        if (aside) aside.hidden = true;
        return;
      }

      const band = COST_BANDS.find(([from, to]) => age >= from && age <= to);
      if (!band) return;
      const [from, to, premium] = band;
      const daily = (premium / 30).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      amount.textContent = `${premium} zł`;
      unit.textContent = "składka miesięczna";
      meta.innerHTML = `<p>Przedział wieku: <b>${from} do ${to} lat</b>.</p>`;

      rows.forEach((row) => {
        if (row.dataset.band === `${from}-${to}`) row.classList.add("is-active");
      });

      const notes = [];
      if (age < 18) {
        notes.push("Dziecko obejmujemy ochroną razem z umową rodzica lub opiekuna.");
      }
      if (age >= 65) {
        notes.push("Nową umowę zawieramy, gdy ubezpieczony nie ukończył 65 lat. Ten przedział dotyczy przedłużenia już zawartej umowy.");
      }
      note.textContent = notes.join(" ");
      note.hidden = notes.length === 0;

      if (aside) {
        const setAside = premium * 3;
        const expenses = store.data.expensesTotal || 0;
        aside.hidden = false;
        aside.innerHTML = `<b>Warto mieć odłożone ${money(setAside)}</b>
          <p>Trzy miesiące składki to czas karencji. Tyle wystarczy, żeby ochrona zdążyła zacząć działać, zanim pojawi się pierwszy rachunek.</p>
          ${expenses ? `<p>Jeśli dołożysz trzy miesiące swoich wydatków z kroku 2, czyli ${money(expenses * 3)}, masz poduszkę także na czas diagnostyki i pierwszych wizyt.</p>` : ""}`;
      }

      if (compare) {
        compare.hidden = false;
        compare.innerHTML = `<b>${premium} zł miesięcznie to ${daily} zł dziennie.</b>
          <p>Za tę składkę masz dostęp do leczenia o wartości do 2 000 000 EUR, z organizacją
          leczenia i podróży po stronie Further. Wniosek podlega ocenie ryzyka, dlatego
          ostateczna decyzja należy do towarzystwa.</p>`;
      }
    }

    ageEl.addEventListener("input", render);
    ageEl.addEventListener("change", render);
    if (rangeEl) {
      rangeEl.addEventListener("input", () => {
        ageEl.value = rangeEl.value;
        render();
      });
    }
    render();
  }

  /* Oś czasu „Ścieżka leczenia”: każdy krok odsłania się po dojechaniu,
     a złota linia rośnie razem z przewijaniem strony. */
  function initCostPath() {
    const track = $("#path-track");
    if (!track) return;
    /* Gdy najpierw trwa pełnoekranowe wprowadzenie z pytaniami, oś czasu
       startuje dopiero po jego zamknięciu. */
    if (document.body.classList.contains("cost-intro-open")) {
      document.addEventListener("cost-intro-done", () => initCostPath(), { once: true });
      return;
    }
    const steps = $$(".path-step", track);
    const fill = $("#path-rail-fill");
    if (!steps.length) return;

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        });
      }, { threshold: 0.22, rootMargin: "0px 0px -6% 0px" });
      steps.forEach((step) => io.observe(step));
    } else {
      steps.forEach((step) => step.classList.add("is-in"));
    }

    let ticking = false;
    function paintRail() {
      ticking = false;
      if (!fill) return;
      const rect = track.getBoundingClientRect();
      const middle = (window.innerHeight || 800) * 0.55;
      const ratio = clamp((middle - rect.top) / Math.max(1, rect.height), 0, 1);
      fill.style.height = (ratio * 100).toFixed(1) + "%";
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paintRail);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    paintRail();
  }

  /* Mapa świadczeń: z tabeli limitów budujemy karty z ikonami, a pełna
     tabela zostaje pod przyciskiem „Pokaż limity jako tabelę”. */
  function initCostLimits() {
    const table = $(".limit-table");
    const wrap = $(".limit-wrap");
    if (!table || !wrap) return;
    const groups = [];
    let current = null;
    $$("tbody tr", table).forEach((tr) => {
      if (tr.classList.contains("limit-group")) {
        current = { title: tr.textContent.trim(), rows: [] };
        groups.push(current);
        return;
      }
      const cells = $$("td", tr);
      if (current && cells.length >= 2) {
        current.rows.push([cells[0].textContent.trim(), cells[cells.length - 1].textContent.trim()]);
      }
    });
    if (!groups.length) return;

    const icons = [
      '<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#E6F0F9"/><circle cx="20" cy="20" r="11" stroke="#005CA9" stroke-width="3"/><path d="M20 14v12M14 20h12" stroke="#F5A623" stroke-width="3.5" stroke-linecap="round"/></svg>',
      '<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#E6F0F9"/><path d="M20 30C10 24 7 18 11 13c3-3 7-2 9 1 2-3 6-4 9-1 4 5 1 11-9 17z" fill="#005CA9"/><path d="M12 21h5l2-4 3 8 2-4h4" stroke="#F5A623" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      '<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#E6F0F9"/><path d="M20 11c-4-4-9-2-9 3 0 5 5 8 9 11 4-3 9-6 9-11 0-5-5-7-9-3z" fill="#005CA9"/><circle cx="28" cy="28" r="7" fill="#F5A623"/><path d="M25 28l2 2 4-4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      '<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#E6F0F9"/><path d="M20 32c-8-5-11-11-8-16 2-3 6-2 8 1 2-3 6-4 8-1 3 5 0 11-8 16z" stroke="#005CA9" stroke-width="3"/><path d="M13 20c4-2 7 2 10 0s4-3 4-3" stroke="#F5A623" stroke-width="2.6" stroke-linecap="round"/></svg>',
    ];

    const cards = document.createElement("div");
    cards.className = "limit-cards";
    cards.innerHTML = groups.map((group, index) => `
      <article class="limit-card">
        <span class="limit-card-ico" aria-hidden="true">${icons[index % icons.length]}</span>
        <h3>${escHtml(group.title)}</h3>
        <ul>${group.rows.map(([label, value], rowIndex) =>
          `<li class="${rowIndex === 0 ? "is-key" : ""}"><span>${escHtml(label)}</span><b>${escHtml(value)}</b></li>`).join("")}</ul>
      </article>`).join("");
    wrap.parentNode.insertBefore(cards, wrap);

    const details = document.createElement("details");
    details.className = "limit-more";
    details.innerHTML = "<summary>Pokaż limity jako tabelę</summary>";
    wrap.parentNode.insertBefore(details, wrap);
    details.appendChild(wrap);
  }


  /* ---------- Plan dodatkowy: wybór osób i składka dla rodziny ---------- */

  const latLabel = (n) => {
    if (n === 1) return "rok";
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return "lata";
    return "lat";
  };

  const osobyLabel = (n) => {
    if (n === 1) return "osobę";
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return "osoby";
    return "osób";
  };

  const PLAN_ROLE_LABEL = { self: "Ty", partner: "Małżonek lub partner", child: "Dziecko" };

  /* Wybrany plan kosztów leczenia: kto jest objęty i ile to razem miesięcznie.
     Zwraca null, gdy klient nie wskazał nikogo w module dodatkowym. */
  function extraPlanInfo() {
    const plan = store.data.extraPlan;
    const people = plan && Array.isArray(plan.people) ? plan.people : [];
    if (!people.length) return null;
    const hasSelf = people.some((person) => person.role === "self");
    const hasFamily = people.some((person) => person.role !== "self");
    const scope = hasSelf && hasFamily ? "Ty i bliscy" : hasSelf ? "Ty" : "Bliscy";
    return { plan, people, scope, total: Number(plan.total) || 0 };
  }

  function extraRoleLabel(role) {
    return PLAN_ROLE_LABEL[role] || "Osoba";
  }

  function initFamilyPlan() {
    const form = $("#family-form");
    if (!form) return;

    const pickSelf = $("#pick-self");
    const pickPartner = $("#pick-partner");
    const pickChildren = $("#pick-children");
    const selfBox = $("#self-box");
    const partnerBox = $("#partner-box");
    const childrenBox = $("#children-box");
    const childrenList = $("#children-list");
    const addChildBtn = $("#add-child");
    const msg = $("#family-msg");
    const sumBox = $("#family-sum");
    const rowsBox = $("#family-rows");
    const totalEl = $("#family-total");
    const noteEl = $("#family-note");
    const scopeEl = $("#family-scope");

    if (store.data.name && $("#self-name") && !$("#self-name").value) {
      $("#self-name").value = String(store.data.name).trim().split(/\s+/)[0];
    }

    function addChild(data = {}) {
      const row = document.createElement("div");
      row.className = "plan-person child-row";
      row.innerHTML =
        '<div class="field"><label>Imię dziecka</label><input data-child-name autocomplete="off" placeholder="np. Zosia"></div>' +
        '<div class="field"><label>Wiek</label><input data-child-age inputmode="numeric" placeholder="np. 6"></div>' +
        '<button type="button" class="child-remove" aria-label="Usuń to dziecko">Usuń</button>';
      row.querySelector("[data-child-name]").value = data.name || "";
      row.querySelector("[data-child-age]").value = data.age != null ? data.age : "";
      row.querySelector(".child-remove").addEventListener("click", () => {
        row.remove();
        if (!childrenList.children.length) addChild();
        render();
      });
      childrenList.appendChild(row);
      return row;
    }

    function readEntry(role, label, nameEl, ageEl) {
      const name = (nameEl.value || "").trim();
      const raw = (ageEl.value || "").trim();
      if (!name && raw === "") return null;

      const age = Number(raw.replace(",", "."));
      if (raw === "" || !isFinite(age) || age < 0) {
        return { role, label, name, age: null, premium: null, problem: `${label}: uzupełnij wiek.` };
      }
      const whole = Math.floor(age);
      if (whole > 85) {
        return { role, label, name, age: whole, premium: null, problem: `${label}: ochrona jest dostępna do 85. roku życia.` };
      }
      return { role, label, name, age: whole, premium: costPremium(whole), problem: name ? null : `${label}: wpisz imię.` };
    }

    function readPerson(role, box, label) {
      return readEntry(role, label, box.querySelector('input[id$="-name"]'), box.querySelector('input[id$="-age"]'));
    }

    function collect() {
      const entries = [];
      if (pickSelf.checked) {
        const entry = readPerson("self", selfBox, "Ty");
        if (entry) entries.push(entry);
      }
      if (pickPartner.checked) {
        const entry = readPerson("partner", partnerBox, "Małżonek lub partner");
        if (entry) entries.push(entry);
      }
      if (pickChildren.checked) {
        [...childrenList.querySelectorAll(".child-row")].forEach((row, index) => {
          const label = `Dziecko ${index + 1}`;
          const entry = readEntry("child", label, row.querySelector("[data-child-name]"), row.querySelector("[data-child-age]"));
          if (entry) entries.push(entry);
        });
      }
      return entries;
    }

    function savePlan(entries, ready, total) {
      const complete = ready.length > 0 && ready.length === entries.length && ready.every((entry) => entry.name);
      if (!complete) {
        if (store.data.extraPlan) {
          delete store.data.extraPlan;
          persist();
        }
        return;
      }
      saveData({
        extraPlan: {
          selected: true,
          total,
          people: ready.map((entry) => ({ role: entry.role, name: entry.name, age: entry.age, premium: entry.premium })),
        },
      });
    }

    function render() {
      const entries = collect();
      const ready = entries.filter((entry) => entry.premium != null);
      const total = ready.reduce((sum, entry) => sum + entry.premium, 0);
      const problems = entries.filter((entry) => entry.problem).map((entry) => entry.problem);

      if (scopeEl) {
        const hasSelf = entries.some((entry) => entry.role === "self");
        const hasFamily = entries.some((entry) => entry.role !== "self");
        scopeEl.textContent = !entries.length
          ? ""
          : hasSelf && hasFamily
            ? "Zakres: Ty i bliscy"
            : hasSelf ? "Zakres: tylko Ty" : "Zakres: bliscy";
      }

      if (!entries.length) {
        sumBox.hidden = true;
        rowsBox.innerHTML = "";
        totalEl.textContent = "0 zł";
        noteEl.textContent = "";
      } else {
        sumBox.hidden = false;
        rowsBox.innerHTML = entries.map((entry) => `
          <div class="family-row">
            <span>${escHtml(entry.name || PLAN_ROLE_LABEL[entry.role])}<small>${entry.age != null ? entry.age + " " + latLabel(entry.age) : "wiek do uzupełnienia"}</small></span>
            <b>${entry.premium != null ? money(entry.premium) : "brak"}</b>
          </div>`).join("");
        totalEl.textContent = money(total);
        noteEl.textContent = ready.length
          ? `Składka miesięczna za ${ready.length} ${osobyLabel(ready.length)}. Kwoty są poglądowe, zależą tylko od wieku, a ostateczną składkę potwierdza towarzystwo.`
          : "Uzupełnij imię i wiek, aby zobaczyć składkę.";
      }

      msg.hidden = problems.length === 0;
      msg.textContent = problems.join(" ");

      savePlan(entries, ready, total);
    }

    function syncBoxes() {
      selfBox.hidden = !pickSelf.checked;
      partnerBox.hidden = !pickPartner.checked;
      childrenBox.hidden = !pickChildren.checked;
      if (pickChildren.checked && !childrenList.children.length) addChild();
      $$("[data-plan-option]", form).forEach((label) => {
        const box = $("input", label);
        label.classList.toggle("is-on", !!(box && box.checked));
      });
    }

    [pickSelf, pickPartner, pickChildren].forEach((box) => {
      box.addEventListener("change", () => {
        syncBoxes();
        render();
      });
    });

    form.addEventListener("input", render);

    if (addChildBtn) {
      addChildBtn.addEventListener("click", () => {
        const row = addChild();
        render();
        row.querySelector("[data-child-name]").focus();
      });
    }

    // Odtworzenie wybranego planu po powrocie do modułu.
    const saved = store.data.extraPlan;
    if (saved && Array.isArray(saved.people)) {
      saved.people.forEach((person) => {
        if (person.role === "self") {
          pickSelf.checked = true;
          $("#self-name").value = person.name || "";
          $("#self-age").value = person.age != null ? person.age : "";
        } else if (person.role === "partner") {
          pickPartner.checked = true;
          $("#partner-name").value = person.name || "";
          $("#partner-age").value = person.age != null ? person.age : "";
        } else if (person.role === "child") {
          pickChildren.checked = true;
          addChild({ name: person.name, age: person.age });
        }
      });
      syncBoxes();
    }

    render();
  }

  function initExtraPlanSummary() {
    const box = $("#extra-plan");
    if (!box) return;

    const extra = extraPlanInfo();
    if (!extra) {
      box.hidden = true;
      return;
    }

    const names = $("#extra-plan-names");
    if (names) {
      names.textContent = `${extra.scope}: ` + extra.people
        .map((person) => `${person.name} (${person.age} ${latLabel(person.age)})`)
        .join(", ");
    }
    const total = $("#extra-plan-total");
    if (total) total.textContent = money(extra.total);
    box.hidden = false;
  }

  /* Sekcje modułu dodatkowego działają jak FAQ: otwarcie jednej zamyka poprzednią. */
  function initAccordion() {
    const items = $$("details.acc");
    if (!items.length) return;
    items.forEach((item) => {
      item.addEventListener("toggle", () => {
        if (!item.open) return;

        /* Otwieramy jedno naraz, więc zamknięcie sekcji powyżej skraca stronę
           i kliknięty nagłówek ucieka w górę. Mierzymy jego pozycję przed
           zamknięciem i po nim, żeby oddać tę różnicę przewinięciem. */
        const summary = $("summary", item) || item;
        const before = summary.getBoundingClientRect().top;
        let closed = false;

        items.forEach((other) => {
          if (other !== item && other.open) {
            other.open = false;
            closed = true;
          }
        });

        if (!closed) return;
        const after = summary.getBoundingClientRect().top;
        if (Math.abs(after - before) > 1) {
          /* Bez animacji: strona ma ustawione płynne przewijanie, a tutaj
             chodzi o to, żeby nagłówek został w miejscu, nie o przejazd. */
          window.scrollBy({ top: after - before, left: 0, behavior: "instant" });
        }
      });
    });
  }

  /* ---------- Ekran powitalny: sortowanie priorytetów ---------- */

  /* Pełne brzmienie trafia na środek, krótsza etykieta na kartę w kolumnie. */
  const WELCOME_QUESTIONS = [
    { q: "Jak ważna jest Twoja stabilność finansowa?", short: "Twoja stabilność finansowa" },
    { q: "Jak ważne jest zabezpieczenie na wypadek poważnej choroby?", short: "Zabezpieczenie na wypadek choroby" },
    { q: "Jak ważna jest ochrona, gdy dojdzie do wypadku?", short: "Ochrona po wypadku" },
    { q: "Jak ważna jest stabilność finansowa Twojej rodziny?", short: "Stabilność finansowa rodziny" },
    { q: "Jak ważny jest dostęp do nowoczesnego i skutecznego leczenia?", short: "Dostęp do nowoczesnego leczenia" },
  ];

  const priorities = () => (Array.isArray(store.data.priorities) ? store.data.priorities : []);

  /* Pasek priorytetów siedzi w przyklejonym nagłówku, więc widać go na każdej
     stronie i przy każdym przewijaniu. Odtwarzamy go z zapisu przeglądarki. */
  function renderPriorities() {
    const topbar = $(".topbar");
    if (!topbar) return;

    let bar = $("#priority-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "priority-bar";
      bar.id = "priority-bar";
      bar.innerHTML =
        '<div class="wrap priority-bar-in">' +
        '<span class="priority-label">Twoje priorytety</span>' +
        '<ul class="priority-list" id="priority-list"></ul>' +
        "</div>";
      topbar.appendChild(bar);
    }

    const list = $("#priority-list");
    if (!list) return;
    list.textContent = "";
    /* Numer pokazuje rangę priorytetu: pierwszy wybór klienta ma numer 1. */
    priorities().forEach((label, index) => {
      const item = document.createElement("li");
      item.dataset.label = label;
      const num = document.createElement("span");
      num.className = "priority-num";
      num.textContent = String(index + 1);
      item.appendChild(num);
      item.appendChild(document.createTextNode(" " + label));
      list.appendChild(item);
    });
    bar.hidden = list.children.length === 0;
  }

  /* Po policzeniu modułu 3 pasek przypomina priorytety, których dotyczą
     sytuacje. Koszty leczenia mają osobny moduł, więc ten priorytet pomijamy. */
  /* „cost” to moduł dodatkowy: priorytet leczenia podświetla się już przy
     wejściu w niego, bo tam właśnie o to chodzi. */
  const PRIORITY_FOR_SCENARIO = {
    ill: ["Zabezpieczenie na wypadek choroby", "Twoja stabilność finansowa"],
    inv: ["Ochrona po wypadku", "Zabezpieczenie na wypadek wypadku"],
    death: ["Stabilność finansowa rodziny"],
    cost: ["Dostęp do nowoczesnego leczenia"],
  };

  function highlightPriorities(scenarioIds, hitTitle) {
    const list = $("#priority-list");
    if (!list) return;
    const wanted = [];
    scenarioIds.forEach((id) => {
      (PRIORITY_FOR_SCENARIO[id] || []).forEach((label) => {
        if (!wanted.includes(label)) wanted.push(label);
      });
    });
    let hits = 0;
    $$("li", list).forEach((item) => {
      const label = (item.dataset.label || item.textContent).trim();
      const on = hits < 4 && wanted.includes(label);
      item.classList.toggle("is-hit", on);
      if (on) {
        hits += 1;
        item.title = hitTitle || "Ten priorytet dotyczy policzonej sytuacji";
      } else {
        item.removeAttribute("title");
      }
    });
  }

  /* Ekran powitalny wraca po wyczyszczeniu danych, dlatego nasłuchy
     podpinamy tylko raz. */
  const welcomeChoices = () => {
    const all = store.data.priorityChoices;
    return all && typeof all === "object" ? all : {};
  };
  const welcomeOrder = () => (Array.isArray(store.data.priorityOrder) ? store.data.priorityOrder : []);
  const welcomeTitleText = () => {
    const first = String(store.data.name || "").trim().split(/\s+/)[0];
    return first ? `${first}, Twoje Priorytety` : "Twoje Priorytety";
  };

  let welcomeBound = false;
  /* Przejście z ekranu z cytatem do planszy priorytetów. Szybki wynik
     korzysta z tej samej drogi tylko wtedy, gdy klient sam o to poprosi:
     wynik zostaje na ekranie i nic nie przeskakuje w tle. */
  let introAdvance = null;

  /* Plansza priorytetów: pięć spraw widocznych naraz. Klient klika przy
     każdej sprawie, a kolejność kliknięć tworzy ranking. Pierwsza sprawa
     oznaczona jako bardzo ważna jest numerem 1. */
  function initWelcome() {
    const welcome = $("#welcome");
    if (!welcome) return;

    /* Pytania przeszliśmy już wcześniej: nie pytamy drugi raz.
       Ekran z cytatem i szybkim wynikiem wita tylko nowego klienta. Kto ma
       już wynik w którymś module albo wrócił po zamknięciu karty, widzi
       od razu swoje kafelki, a nie stronę tytułową. */
    if (store.data.prioritiesSet) return;
    if (doneCount() > 0) {
      welcome.hidden = true;
      document.body.classList.remove("welcome-open", "intro-open");
      return;
    }

    /* Plansza wita przed planem: moduły i stopka czekają na wybór. */
    welcome.hidden = false;
    document.body.classList.add("welcome-open");

    /* Pierwsze wejście: ekran z cytatem i pytaniem o imię. Chmurka z imieniem
       jest jedynym pytaniem, reszta sceny czeka rozmyta. */
    const intro = $("#welcome-intro");
    const introNext = $("#welcome-intro-next");
    const boardWrap = $("#welcome-board-wrap");
    if (intro && introNext && boardWrap) {
      intro.hidden = false;
      boardWrap.hidden = true;
      document.body.classList.add("intro-open");
      /* Bez sztucznego oczekiwania: przycisk jest gotowy od razu. */
      intro.classList.add("is-ready");

      /* Szybki wynik stoi na pierwszym ekranie, pod cytatem: trzy liczby dają
         odpowiedź, zanim ktokolwiek zapyta o priorytety. To ta sama karta,
         przenoszona z main i z powrotem, żeby nie mieć dwóch formularzy. */
      const introQuick = $("#intro-quick");
      const quickSlot = $("#quick-slot");
      const quickCard = quickSlot ? $(".quick-card", quickSlot) : null;
      if (introQuick && quickCard) {
        introQuick.appendChild(quickCard);
        intro.classList.add("has-quick");
      }

      /* Imię pytamy dopiero przed planszą priorytetów: pierwszy ekran mówi
         o problemie i liczy wynik, a pytanie o imię pojawia się potem. */
      const askNameBeforeBoard = () => {
        if (!nameField || nameField.value.trim()) return false;
        openNameBubble();
        return true;
      };

      const leaveIntro = () => {
        if (intro.hidden || intro.classList.contains("is-out")) return;
        intro.classList.add("is-out");
        window.setTimeout(() => {
          intro.hidden = true;
          boardWrap.hidden = false;
          document.body.classList.remove("intro-open");
          /* Imię potwierdzamy zawsze przed planszą: pole ma być widoczne
             także wtedy, gdy imię zapisano wcześniej. */
          if (nameField) {
            openNameBubble();
            return;
          }
          const first = boardWrap.querySelector("[data-pick]");
          if (first) first.focus({ preventScroll: true });
        }, 380);
      };

      /* Imię zbieramy na pierwszym ekranie. Moduł 1 tylko je potwierdza,
         a kolejne ekrany mogą mówić do klienta po imieniu. */
      const nameField = $("#intro-name");
      const nameHint = $("#intro-name-hint");
      const nameWrap = nameField ? nameField.closest(".intro-name") : null;
      const nameBlock = $("#intro-name-block");
      const nameScrim = $("#intro-name-scrim");
      const nameSaveBtn = $("#intro-name-save");
      /* Chmurka z imieniem wisi poza ekranem startowym: po przejściu dalej
         intro jest ukryte, a pytanie ma zostać nad planszą priorytetów. */
      if (nameScrim && nameScrim.parentElement !== document.body) document.body.appendChild(nameScrim);
      if (nameBlock && nameBlock.parentElement !== document.body) document.body.appendChild(nameBlock);

      if (nameField && store.data.name && !nameField.value) nameField.value = store.data.name;
      const saveName = () => {
        const value = nameField ? nameField.value.trim() : "";
        if (value) {
          saveData({ name: value });
          paintChrome();
          /* Tytuł planszy od razu mówi po imieniu. */
          const title = $("#welcome-title");
          if (title) title.textContent = welcomeTitleText();
        }
        return value;
      };
      /* Chmurka stoi nad rozmytym ekranem, więc pytanie o imię ma własne
         miejsce, a nie wisi obok cytatu. */
      const openNameBubble = () => {
        if (!nameBlock) return;
        nameBlock.classList.add("is-open");
        nameBlock.removeAttribute("aria-hidden");
        if (nameScrim) nameScrim.classList.add("is-open");
        document.body.classList.add("name-open");
        window.setTimeout(() => {
          if (!nameField) return;
          nameField.focus({ preventScroll: true });
          /* Zapisane imię jest zaznaczone: jedno słowo je zastępuje. */
          if (nameField.value) nameField.select();
        }, 140);
      };
      const closeNameBubble = () => {
        if (nameBlock) {
          nameBlock.classList.remove("is-open");
          nameBlock.setAttribute("aria-hidden", "true");
        }
        if (nameScrim) nameScrim.classList.remove("is-open");
        document.body.classList.remove("name-open");
      };
      const trySaveName = () => {
        if (saveName()) {
          closeNameBubble();
          /* Po imieniu klient wraca wprost do pierwszej sprawy. */
          if (boardWrap && !boardWrap.hidden) {
            const first = boardWrap.querySelector("[data-pick]");
            if (first) first.focus({ preventScroll: true });
          }
          return true;
        }
        if (nameWrap) nameWrap.classList.add("is-missing");
        if (nameHint) nameHint.hidden = false;
        if (nameField) nameField.focus();
        return false;
      };
      if (nameField) {
        nameField.oninput = () => {
          const filled = nameField.value.trim() !== "";
          if (nameWrap) nameWrap.classList.toggle("is-missing", !filled);
          if (nameHint) nameHint.hidden = filled;
        };
        nameField.onchange = () => saveName();
        nameField.onkeydown = (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          trySaveName();
        };
      }
      if (nameSaveBtn) nameSaveBtn.onclick = () => trySaveName();
      if (nameScrim) nameScrim.onclick = () => trySaveName();
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !nameBlock || !nameBlock.classList.contains("is-open")) return;
        trySaveName();
      });
      /* Priorytety są za hasłem niezależnie od tego, czy bramę otwierano
         wcześniej: to pierwszy ekran z treścią planu. */
      introNext.onclick = () => gateThen(leaveIntro, { force: true });
      introAdvance = leaveIntro;

      /* Wejście z adresem #priorytety („Zacznij od początku” w module 4)
         pomija cytat i szybki wynik. Hasło nadal obowiązuje. */
      if (location.hash === "#priorytety") {
        gateThen(() => {
          intro.hidden = true;
          boardWrap.hidden = false;
          document.body.classList.remove("intro-open");
          history.replaceState(null, "", location.pathname);
          if (askNameBeforeBoard()) return;
          const first = boardWrap.querySelector("[data-pick]");
          if (first) first.focus({ preventScroll: true });
        });
      }
    }

    const listEl = $("#welcome-list");
    const rankEl = $("#rank-list");
    const lowEl = $("#rank-low");
    const lowWrap = $("#rank-low-wrap");
    const emptyEl = $("#rank-empty");
    const dotsEl = $("#welcome-dots");
    const countEl = $("#welcome-count");
    const hintEl = $("#welcome-hint");
    const summaryEl = $("#welcome-summary");
    const meterEl = $("#welcome-meter");
    const undoBtn = $("#welcome-undo");
    const finish = $("#welcome-finish");
    const titleEl = $("#welcome-title");
    if (!listEl || !rankEl || !lowEl || !lowWrap || !emptyEl || !countEl || !summaryEl || !meterEl || !undoBtn || !finish) return;

    /* Imię z pierwszego ekranu wraca w tytule, żeby plansza mówiła do klienta. */
    if (titleEl) titleEl.textContent = welcomeTitleText();

    listEl.innerHTML = WELCOME_QUESTIONS.map((item, index) => `
      <li class="welcome-item" data-short="${item.short}">
        <div class="welcome-item-head">
          <span class="welcome-num" aria-hidden="true">${index + 1}</span>
          <p class="welcome-name">${item.short}</p>
        </div>
        <div class="welcome-picks">
          <button class="welcome-pick" type="button" data-pick="high" aria-pressed="false">Bardzo ważne</button>
          <button class="welcome-pick" type="button" data-pick="low" aria-pressed="false">Mniej ważne</button>
        </div>
        <span class="welcome-rank-badge" hidden></span>
      </li>`).join("");

    /* Zapis trzyma trzy rzeczy: wybór przy każdej sprawie, kolejność kliknięć
       i listę priorytetów w tej kolejności. Pasek w nagłówku czyta tę listę. */
    const save = (choices, order) => {
      saveData({
        priorityChoices: choices,
        priorityOrder: order,
        priorities: order.filter((short) => choices[short] === "high"),
      });
    };

    const paint = () => {
      const choices = welcomeChoices();
      const order = welcomeOrder();
      const high = priorities();
      let answered = 0;

      $$(".welcome-item", listEl).forEach((row) => {
        const short = row.dataset.short;
        const choice = choices[short] || "";
        row.classList.toggle("is-high", choice === "high");
        row.classList.toggle("is-low", choice === "low");
        if (choice) answered += 1;
        $$(".welcome-pick", row).forEach((btn) => {
          btn.setAttribute("aria-pressed", btn.dataset.pick === choice ? "true" : "false");
        });
        const badge = $(".welcome-rank-badge", row);
        if (badge) {
          const rank = choice === "high" ? high.indexOf(short) + 1 : 0;
          badge.hidden = rank < 1;
          badge.textContent = rank > 0 ? String(rank) : "";
        }
      });

      countEl.textContent = `${answered} z ${WELCOME_QUESTIONS.length} wybranych`;
      if (dotsEl) $$("span", dotsEl).forEach((dot, index) => dot.classList.toggle("is-on", index < answered));
      if (hintEl) hintEl.hidden = answered > 0;

      rankEl.innerHTML = high.map((label, index) => `
        <li class="rank-item">
          <span class="rank-num">${index + 1}</span>
          <span class="rank-name">${label}</span>
        </li>`).join("");
      emptyEl.hidden = high.length > 0;

      const low = order.filter((short) => choices[short] === "low");
      lowEl.innerHTML = low.map((label) => `<li>${label}</li>`).join("");
      lowWrap.hidden = low.length === 0;

      const all = answered === WELCOME_QUESTIONS.length;
      finish.hidden = !all;
      undoBtn.hidden = order.length === 0;
      summaryEl.hidden = !all;
      if (meterEl) meterEl.hidden = !all;
      if (all) {
        summaryEl.textContent = high.length === 0
          ? `Żadna z ${WELCOME_QUESTIONS.length} spraw nie jest teraz dla Ciebie bardzo ważna.`
          : high.length === 1
            ? `1 z ${WELCOME_QUESTIONS.length} spraw jest dla Ciebie bardzo ważna.`
            : `${high.length} z ${WELCOME_QUESTIONS.length} spraw są dla Ciebie bardzo ważne.`;
        const bar = $("span", meterEl);
        if (bar) bar.style.width = `${(high.length / WELCOME_QUESTIONS.length) * 100}%`;
      }
    };

    const choose = (short, pick) => {
      const choices = { ...welcomeChoices() };
      if (choices[short] === pick) return;
      choices[short] = pick;
      /* Ta sama sprawa wybrana drugi raz trafia na koniec kolejki. */
      const order = welcomeOrder().filter((label) => label !== short).concat(short);
      save(choices, order);
      paint();
    };

    const undo = () => {
      const order = welcomeOrder();
      if (!order.length) return;
      const choices = { ...welcomeChoices() };
      delete choices[order[order.length - 1]];
      save(choices, order.slice(0, -1));
      paint();
    };

    if (!welcomeBound) {
      listEl.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-pick]");
        const row = btn ? btn.closest(".welcome-item") : null;
        if (!btn || !row) return;
        choose(row.dataset.short, btn.dataset.pick);
      });

      undoBtn.addEventListener("click", undo);

      finish.addEventListener("click", () => {
        saveData({ prioritiesSet: true });
        const box = $("#welcome");
        if (box) box.hidden = true;
        document.body.classList.remove("welcome-open");
        renderPriorities();
        /* Po zamknięciu planszy wracają kafelki. Przewijamy do początku sekcji,
           żeby pierwszy rząd zaczął się pod przyklejonym nagłówkiem razem
           z paskiem priorytetów, a nie pod nim. */
        requestAnimationFrame(() => {
          const bar = $(".topbar");
          const landing = $(".landing");
          if (landing) {
            const offset = (bar ? bar.getBoundingClientRect().bottom : 0) + 14;
            const top = Math.round(window.scrollY + landing.getBoundingClientRect().top - offset);
            window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
          }
          const pick = $("[data-tile]");
          if (pick) {
            try { pick.focus({ preventScroll: true }); } catch (error) { pick.focus(); }
          }
        });
      });

      welcomeBound = true;
    }

    paint();
  }

  /* Dossier doradcy: krótka karta zamiast samego numeru telefonu. */
  function initAdvisorDossier() {
    const btn = $("#karta-doradcy-btn");
    const box = $("#karta-doradcy");
    if (!btn || !box) return;

    const close = $("#karta-doradcy-close");

    /* Dossier musi wisieć poza ukrytymi sekcjami: przycisk stoi w pasku pod
       wynikiem, a karta w środku planu, który bywa jeszcze ukryty. */
    if (box.parentElement !== document.body) document.body.appendChild(box);

    /* Dossier to okno na środku ekranu: w treści rozpychało stronę, a po wyniku
       modułu 4 pojawiało się gdzieś pod przyciskiem. */
    function openDossier() {
      box.hidden = false;
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      document.body.classList.add("karta-open");
      btn.setAttribute("aria-expanded", "true");
      /* Fokus na „Zamknij” przewijał kartę na dół, więc zdjęcie i nagłówek
         zostawały poza widokiem. Najpierw ustawiamy fokus bez przewijania,
         potem dla pewności zerujemy przewinięcie karty. */
      box.scrollTop = 0;
      if (close) {
        try { close.focus({ preventScroll: true }); } catch (error) { close.focus(); }
      }
      box.scrollTop = 0;
    }

    function closeDossier() {
      box.hidden = true;
      document.body.classList.remove("karta-open");
      btn.setAttribute("aria-expanded", "false");
      btn.focus();
    }

    btn.addEventListener("click", () => {
      if (box.hidden) openDossier();
      else closeDossier();
    });

    if (close) close.addEventListener("click", closeDossier);

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !box.hidden) closeDossier();
    });

    document.addEventListener("click", (event) => {
      if (box.hidden) return;
      if (box.contains(event.target) || event.target.closest("#karta-doradcy-btn")) return;
      closeDossier();
    });
  }

  /* ---------- Szybki wynik: trzy pola, jedno kliknięcie ---------- */

  function initQuick() {
    const form = $("#quick");
    if (!form) return;
    const expEl = $("#quick-exp");
    const covEl = $("#quick-cover");
    const savEl = $("#quick-sav");
    const monthsEl = $("#quick-months");
    const msg = $("#quick-msg");
    const out = $("#quick-out");
    const big = $("#quick-big");
    const sentence = $("#quick-sentence");
    const note = $("#quick-note");
    if (!expEl || !covEl || !savEl || !out || !big) return;

    const saved = store.data.quick;
    /* Na pierwszym ekranie okienka są zawsze puste, niezależnie od liczby
       wejść i tego, co ktoś wpisał wcześniej. Liczby z poprzedniej wizyty
       wracają dopiero po przejściu do planu, w karcie w main. */
    const inIntro = !!form.closest("#welcome-intro");
    if (saved && !inIntro) {
      if (saved.expenses) expEl.value = inputMoney(saved.expenses);
      if (saved.coverage) covEl.value = inputMoney(saved.coverage);
      if (saved.savings) savEl.value = inputMoney(saved.savings);
    }
    if (monthsEl && saved && saved.months) monthsEl.value = String(saved.months);

    /* Okres z pola, zaokrąglony do pełnych miesięcy. Puste pole albo zero
       wracają do domyślnych 24 miesięcy: bez okresu nie ma wyniku. */
    function pickedMonths() {
      const value = Math.round(num(monthsEl ? monthsEl.value : ""));
      if (!isFinite(value) || value < 1) return QUICK_MONTHS;
      return Math.min(value, QUICK_MONTHS_MAX);
    }

    /* „Nie mam” i „Nie pamiętam” to najczęstsze odpowiedzi na pytanie o sumę
       ochrony. Bez nich klient zostawia pole puste i wynik milczy o powodzie. */
    let coverChoice = (!inIntro && saved && saved.coverChoice) || "";
    const chips = $$("[data-cover]");

    /* Przycisk liczy dopiero, gdy wiadomo, co jest w polisie: wpisana suma
       (także 0) albo świadoma odpowiedź „Nie mam” / „Nie pamiętam”. */
    const submitBtn = $('button[type="submit"]', form);
    function refreshSubmit() {
      if (!submitBtn) return;
      const typed = String(covEl.value || "").replace(/[\s\u00a0]/g, "").replace(",", ".");
      const value = typed === "" ? NaN : Number(typed);
      submitBtn.disabled = !(coverChoice || (isFinite(value) && value >= 0));
    }

    function paintCoverChoice() {
      chips.forEach((chip) => {
        const on = chip.dataset.cover === coverChoice;
        chip.setAttribute("aria-pressed", String(on));
      });
      covEl.disabled = !!coverChoice;
      if (coverChoice) covEl.value = "";
      refreshSubmit();
    }

    chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        coverChoice = coverChoice === chip.dataset.cover ? "" : chip.dataset.cover;
        paintCoverChoice();
      });
    });

    covEl.addEventListener("input", () => {
      if (!coverChoice) {
        refreshSubmit();
        return;
      }
      coverChoice = "";
      paintCoverChoice();
    });

    paintCoverChoice();
    refreshSubmit();

    /* Oszczędności zwykle na coś czekają, więc nie zakładamy, że klient je
       wyda na leczenie. Pytamy wprost i liczymy w obu wariantach: domyślnie
       oszczędności są wliczone, a jedno kliknięcie je zostawia nietknięte. */
    let savingsChoice = (!inIntro && saved && saved.savingsChoice) || "spend";
    const savBox = $("#quick-savings");
    const savToggle = $("#quick-savings-deduct");

    function paintSavingsChoice() {
      if (savToggle) savToggle.checked = savingsChoice !== "keep";
    }

    if (savToggle) {
      savToggle.addEventListener("change", () => {
        savingsChoice = savToggle.checked ? "spend" : "keep";
        if (out.hidden) return;
        const savings = num(savEl.value);
        const counted = savingsChoice !== "keep";
        const coverage = coverChoice ? 0 : num(covEl.value);
        paintResult(quickNumbers(num(expEl.value), coverage, counted ? savings : 0, pickedMonths()), true, savings, counted);
      });
    }

    paintSavingsChoice();

    /* Okres stoi przy wyniku także po policzeniu, bo od niego zależy kwota.
       Nowa liczba przelicza wynik od razu, bez drugiego kliknięcia. */
    if (monthsEl) {
      monthsEl.addEventListener("input", () => {
        if (out.hidden) return;
        const savings = num(savEl.value);
        const counted = savingsChoice !== "keep";
        const coverage = coverChoice ? 0 : num(covEl.value);
        paintResult(quickNumbers(num(expEl.value), coverage, counted ? savings : 0, pickedMonths()), false, savings, counted);
        if (savBox) savBox.hidden = !(savings > 0);
      });
      monthsEl.addEventListener("blur", () => {
        monthsEl.value = String(pickedMonths());
      });
    }

    function paintResult(result, animate, savings = 0, counted = true) {
      out.hidden = false;
      if (animate) countUp(big, result.gap, money, 900);
      else big.textContent = money(result.gap);
      if (sentence) {
        /* Druga myśl idzie w osobnym wierszu: pod dużą kwotą jedna ciągła
           linijka tekstu była nieczytelna. Okres bierzemy z wyniku, bo klient
           może go zmienić i wtedy zdanie musi mówić o jego liczbie miesięcy. */
        const period = monthsText(result.months || QUICK_MONTHS);
        const lines = result.gap > 0
          ? (coverChoice === "none"
            ? [`Tyle brakuje, żeby przez ${period} bez pracy pokryć Twoje wydatki.`, savings > 0
              ? (counted
                ? `Jeśli nie masz zabezpieczenia, to przy oszczędnościach ${money(savings)} brakuje jeszcze ${money(result.gap)}.`
                : `Jeśli nie masz zabezpieczenia, a oszczędności zostają na swoim miejscu, brakuje ${money(result.gap)}.`)
              : "Jeśli nie masz zabezpieczenia i oszczędności, kto pokryje Twoje wydatki przez ten okres?"]
            : coverChoice === "unknown"
              ? [`Tyle brakuje, żeby przez ${period} bez pracy pokryć Twoje wydatki.`, "Sprawdź sumę z polisy na poważne zachorowanie i przelicz, na jak długo wystarczy."]
              : [counted
                ? `Tyle brakuje, żeby przez ${period} bez pracy pokryć Twoje wydatki, po odjęciu oszczędności i tego, co już masz.`
                : `Tyle brakuje, żeby przez ${period} bez pracy pokryć Twoje wydatki, bez ruszania oszczędności.`])
          : [counted
            ? `Twoje oszczędności i zabezpieczenie z poważnego zachorowania pokrywają ${period} wydatków.`
            : `Twoje zabezpieczenie pokrywa ${period} wydatków, a oszczędności zostają na swoim miejscu.`, "To dobra wiadomość, sprawdź jeszcze pozostałe sytuacje."];
        sentence.innerHTML = lines.join("<br>");
      }
      if (note) {
        /* Kwota bez kontekstu nic nie mówi, więc przetłumacz na czas. Nazwy
           sytuacji zostawiamy modułowi 3, tutaj mówimy ogólnie. */
        /* Gdy zdanie nad kwotą mówi już o dwóch latach wydatków, nie
           powtarzamy tego samego pod spodem. */
        note.innerHTML = sentenceLines(result.gap > 0
          ? (coverChoice
            ? "W kroku 3 policzysz to dokładnie, z podziałem na sytuacje."
            : `To ${yearsPhrase(result.yearsOfExpenses)} Twoich wydatków. W kroku 3 policzysz to dokładnie, z podziałem na sytuacje.`)
          : "Dokładny wynik w kroku 3 pokaże, jak wygląda to w każdej sytuacji osobno.");
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const expenses = num(expEl.value);
      const coverage = coverChoice ? 0 : num(covEl.value);
      const savings = num(savEl.value);
      if (msg) msg.hidden = true;

      if (expenses <= 0) {
        if (msg) {
          msg.hidden = false;
          msg.textContent = "Wpisz miesięczne wydatki. To jedyna liczba, bez której nie da się policzyć.";
        }
        expEl.focus();
        return;
      }

      const counted = savingsChoice !== "keep";
      const months = pickedMonths();
      if (monthsEl) monthsEl.value = String(months);
      const result = quickNumbers(expenses, coverage, counted ? savings : 0, months);
      paintResult(result, true, savings, counted);
      if (savBox) savBox.hidden = !(savings > 0);
      /* Pierwszy ekran po policzeniu zostawia tylko wynik: pola z kwotami,
         podpowiedź o zabezpieczeniu i chipy znikają, żeby nikt nie czytał
         dwa razy tego samego. Karta w main zachowuje pełną formę. */
      if (form.closest("#welcome-intro")) form.classList.add("is-solved");
      /* Droga dalej otwiera się po policzeniu luki: wcześniej nie ma czego
         pokazywać, więc przycisk czeka ukryty. */
      const introNext = $("#welcome-intro-next");
      if (introNext && form.closest("#welcome-intro")) introNext.hidden = false;
      /* Bez automatycznego przejścia: po policzeniu luki klient czyta wynik
         i sam decyduje, kiedy przejść dalej („Dalej” albo link w wyniku). */
      saveData({ quick: { expenses, coverage, savings, savingsChoice, coverChoice, months, gap: Math.round(result.gap) } });
      track("quick_result", { gap: Math.round(result.gap) });
      out.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    /* „Opracuj Twój PLAN SPOKOJU” na pierwszym ekranie nie przeskakuje od
       razu do modułu 3. Najpierw pokazuje planszę priorytetów, tak samo jak
       „Dalej”. W karcie w main link działa normalnie. */
    const deepLink = $("#quick-out a");
    if (deepLink) {
      deepLink.addEventListener("click", (event) => {
        if (!introAdvance) return;
        if (!event.currentTarget.closest("#welcome-intro")) return;
        event.preventDefault();
        gateThen(introAdvance, { force: true });
      });
    }

    /* Wynik zostaje po powrocie na stronę, tak jak wpisane liczby. Inaczej
       pole ochrony bywa zablokowane chipem, a liczby na ekranie nie ma.
       Wyjątkiem jest pierwszy ekran: tam karta startuje pusta. */
    if (!inIntro && saved && saved.expenses && saved.gap != null) {
      const coverage = coverChoice ? 0 : (saved.coverage || 0);
      const savings = saved.savings || 0;
      const counted = savingsChoice !== "keep";
      paintResult(quickNumbers(saved.expenses, coverage, counted ? savings : 0, saved.months || QUICK_MONTHS), false, savings, counted);
      if (savBox) savBox.hidden = !(savings > 0);
    }

  }

  /* ---------- Przerwij i wróć: link oraz kod postępu ---------- */

  function progressCode() {
    const payload = { v: 2, p: store.progress || {}, d: store.data || {} };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function applyProgressCode(code) {
    const clean = String(code || "").trim();
    if (!clean) return false;
    try {
      const b64 = clean.replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const payload = JSON.parse(new TextDecoder().decode(bytes));
      if (!payload || payload.v !== 2) return false;
      store = { progress: payload.p || {}, data: payload.d || {} };
      persist();
      track("progress_restore");
      return true;
    } catch (error) {
      return false;
    }
  }

  function copyText(text) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (error) { ok = false; }
      area.remove();
      return ok;
    });
  }

  /* ---------- Wysuwane panele w nagłówku modułu 1 ---------- */

  /* „Przygotuj” i „Liczby, które warto znać” nie zajmują miejsca w nagłówku:
     otwierają panel z lewej strony, tak samo jak lista ryzyk w module 3. */
  function initHeaderDrawers() {
    const opens = $$("[data-drawer-open]");
    if (!opens.length) return;
    const backdrop = $("[data-drawer-backdrop]");
    let current = null;

    const close = (returnFocus) => {
      if (!current) return;
      current.panel.classList.remove("is-open");
      current.panel.setAttribute("aria-hidden", "true");
      current.btn.setAttribute("aria-expanded", "false");
      if (backdrop) backdrop.hidden = true;
      document.documentElement.classList.remove("drawer-open");
      const btn = current.btn;
      current = null;
      if (returnFocus) btn.focus({ preventScroll: true });
    };

    const open = (btn) => {
      const panel = document.getElementById(btn.getAttribute("data-drawer-open"));
      if (!panel) return;
      if (current) close(false);
      panel.classList.add("is-open");
      panel.setAttribute("aria-hidden", "false");
      btn.setAttribute("aria-expanded", "true");
      if (backdrop) backdrop.hidden = false;
      document.documentElement.classList.add("drawer-open");
      current = { btn, panel };
      const closeBtn = panel.querySelector("[data-drawer-close]");
      if (closeBtn) closeBtn.focus({ preventScroll: true });
    };

    opens.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (current && current.btn === btn) close(true);
        else open(btn);
      });
    });

    $$("[data-drawer-close]").forEach((btn) => {
      btn.addEventListener("click", () => close(true));
    });
    if (backdrop) backdrop.addEventListener("click", () => close(true));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && current) close(true);
    });
  }

  /* ---------- Ryzyka z modułu 1 w module 3 ---------- */

  /* Ten sam zestaw nazwanych czynników, który klient widział w module 1,
     wraca przy poważnym zachorowaniu. Panel wysuwa się z lewej strony, bo
     w kolumnie scenariusza nie ma na niego miejsca. */
  function initRiskDrawer() {
    const drawer = $("#risk-drawer");
    const openBtn = $("#risk-drawer-open");
    const closeBtn = $("#risk-drawer-close");
    const backdrop = $("#risk-drawer-backdrop");
    if (!drawer || !openBtn) return;

    const list = $("#risk-drawer-list");
    const lead = $("#risk-drawer-lead");
    const risk = store.data.risk;
    const seen = {};
    const items = [];

    const add = (factor) => {
      if (!factor || !factor.key || seen[factor.key]) return;
      seen[factor.key] = true;
      items.push(factor);
    };

    if (risk && Array.isArray(risk.groups)) {
      risk.groups.forEach((group) => (group.factors || []).forEach(add));
    }
    /* Moduł 1 zapisuje w groups tylko liczby, a nazwy czynników w factors,
       więc bez tego warunku panel zostawał pusty mimo wypełnionej ankiety. */
    if (!items.length && risk && Array.isArray(risk.factors)) {
      risk.factors.forEach((key) => add(Object.assign({ key }, RISK_FACTORS[key])));
    }

    /* Kafelek robi się niebieski dopiero wtedy, gdy jest co pokazać. */
    openBtn.classList.toggle("has-data", items.length > 0);

    if (items.length) {
      if (lead) {
        lead.textContent = "Moduł 1 zapisał, co u Ciebie zwiększa ryzyko. Te same czynniki dotyczą poważnego zachorowania, dla którego liczysz lukę.";
      }
      if (list) {
        list.innerHTML = items.map((factor) =>
          `<li><b>${factor.label}</b>${factor.head ? `<span>${factor.head}</span>` : ""}</li>`).join("");
      }
    } else {
      if (lead) {
        lead.textContent = "Nie mamy jeszcze Twoich czynników z modułu 1. Wypełnij ankietę ryzyka, a ta lista pokaże, co u Ciebie działa.";
      }
      if (list) list.innerHTML = "";
    }

    const open = () => {
      drawer.classList.add("is-open");
      drawer.setAttribute("aria-hidden", "false");
      openBtn.setAttribute("aria-expanded", "true");
      if (backdrop) backdrop.hidden = false;
      document.documentElement.classList.add("drawer-open");
      if (closeBtn) closeBtn.focus({ preventScroll: true });
    };

    const close = (returnFocus) => {
      drawer.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      openBtn.setAttribute("aria-expanded", "false");
      if (backdrop) backdrop.hidden = true;
      document.documentElement.classList.remove("drawer-open");
      if (returnFocus) openBtn.focus({ preventScroll: true });
    };

    openBtn.addEventListener("click", open);
    if (closeBtn) closeBtn.addEventListener("click", () => close(true));
    if (backdrop) backdrop.addEventListener("click", () => close(true));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && drawer.classList.contains("is-open")) close(true);
    });
  }

  function initCodeRestore() {
    const btn = $("#import-code");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const code = window.prompt("Wklej kod postępu z innego urządzenia albo z kopii zapasowej.");
      if (!code) return;
      if (applyProgressCode(code)) {
        window.location.reload();
        return;
      }
      window.alert("Ten kod nie pasuje. Skopiuj go jeszcze raz, w całości.");
    });
  }

  /* ---------- Kontakt po wartości: e-mail i telefon ---------- */

  function planMessage() {
    const lines = ["Mój plan spokoju", ""];
    handoffRows().forEach(([label, value]) => lines.push(`${label}: ${value}`));
    lines.push("", "Policzone na planspokoju.pl, bez konta i bez wysyłania danych.");
    return lines.join("\n");
  }

  /* Po gotowym planie widać przycisk „Oblicz składkę”. Panel zbiera wygodną
     formę rozmowy: telefon, spotkanie online albo oddzwonienie w wybranym oknie.
     Kwoty nie liczymy, bo zależy od oceny ryzyka przy wniosku. */
  function initPlanPremium() {
    const btn = $("#plan-premium-btn");
    const panel = $("#plan-premium");
    if (!btn || !panel) return;

    const form = $("#plan-premium-form");
    const title = $("#plan-premium-form-title");
    const dayEl = $("#plan-premium-day");
    const windowEl = $("#plan-premium-window");
    const send = $("#plan-premium-send");
    const msg = $("#plan-premium-msg");
    const mailCard = $("#plan-premium-mail");
    let mode = "call";

    /* Wiadomość do doradcy zabiera gotowe podsumowanie planu, więc klient
       nie musi przepisywać kwot. Adres zmienisz w jednym miejscu. */
    if (mailCard) {
      mailCard.addEventListener("click", () => {
        const subject = encodeURIComponent("Prośba o wyliczenie składki");
        const body = encodeURIComponent("Dzień dobry, proszę o wyliczenie składki do mojego planu spokoju.\n\n" + planMessage());
        mailCard.href = `mailto:kontakt@planspokoju.pl?subject=${subject}&body=${body}`;
        track("plan_premium_mail");
      });
    }

    if (dayEl) {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      dayEl.min = today;
      dayEl.value = today;
    }

    btn.addEventListener("click", () => {
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      panel.scrollIntoView({ behavior: "smooth", block: "center" });
      track("plan_premium_open");
    });

    $$("[data-premium-form]", panel).forEach((card) => {
      card.addEventListener("click", () => {
        mode = card.dataset.premiumForm === "online" ? "online" : "call";
        if (title) title.textContent = mode === "online" ? "Spotkanie online" : "Kontakt telefoniczny";
        if (form) {
          form.hidden = false;
          form.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        if (msg) {
          msg.hidden = true;
          msg.textContent = "";
        }
      });
    });

    if (send) send.addEventListener("click", () => {
      const day = dayEl ? dayEl.value : "";
      if (!day) {
        if (msg) {
          msg.hidden = false;
          msg.textContent = "Wybierz dzień, w którym masz chwilę na rozmowę.";
        }
        if (dayEl) dayEl.focus();
        return;
      }
      const slot = windowEl ? windowEl.value : "";
      const pretty = new Date(day + "T12:00:00").toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
      const kind = mode === "online" ? "spotkanie online" : "kontakt telefoniczny";
      const gapLine = store.data.gap ? ` Moja luka to ${money(store.data.gap.capitalGap)}.` : "";
      const body = encodeURIComponent(`Dzień dobry, proszę o ${kind} w sprawie mojego planu spokoju. Pasuje mi ${pretty}, między ${slot}.` + gapLine);
      window.location.href = `sms:+48510464331?body=${body}`;
      if (msg) {
        msg.hidden = false;
        msg.textContent = `Termin: ${pretty}, ${slot}. Otworzyliśmy gotową wiadomość do doradcy: 510 464 331. Wysyłasz ją sam. Jeśli się nie otworzyła, zadzwoń pod ten numer i podaj termin.`;
      }
      track("plan_premium_request", { mode, day, slot });
    });
  }

  /* Podgląd zdarzeń bez żadnego zewnętrznego narzędzia: index.html?zdarzenia=1 */
  function initEventsPanel() {
    if (!/[?&]zdarzenia=1/.test(location.search)) return;
    const list = readEvents();
    const box = document.createElement("section");
    box.className = "events-panel";
    box.innerHTML = [
      "<h2>Zdarzenia zapisane w tej przeglądarce</h2>",
      `<p class="hint">Tylko nazwa, strona, wariant testu i data. Bez cookies i bez odpowiedzi. Wpisów: ${list.length}.</p>`,
      "<table><thead><tr><th>Data</th><th>Zdarzenie</th><th>Strona</th><th>Wariant</th></tr></thead><tbody>",
      list.slice(-40).reverse().map((row) =>
        `<tr><td>${escHtml(row.t)}</td><td>${escHtml(row.n)}</td><td>${escHtml(row.p)}</td><td>${escHtml(row.ab || "")}</td></tr>`).join(""),
      "</tbody></table>",
    ].join("");
    document.body.appendChild(box);
  }

  /* ---------- Tryb ciemny ---------- */
  /* Wybór motywu to preferencja, nie postęp: trzymamy go pod osobnym kluczem,
     więc zostaje po wyczyszczeniu danych. Pierwszy ekran z cytatem jest ciemny
     zawsze, a przełącznik stoi w nagłówku widocznym od ekranu priorytetów. */
  const THEME_KEY = "planSpokoju.theme";

  function initTheme() {
    const root = document.documentElement;
    const btn = $("#theme-toggle");
    if (!btn) return;

    const icon = $(".tt-icon", btn);
    const text = $(".tt-text", btn);

    const paint = () => {
      const dark = root.dataset.theme === "dark";
      const label = dark ? "Włącz tryb jasny" : "Włącz tryb ciemny";
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
      btn.setAttribute("aria-label", label);
      btn.title = label;
      if (text) text.textContent = dark ? "Tryb jasny" : "Tryb ciemny";
      if (icon) icon.textContent = dark ? "☀" : "☾";
    };

    try {
      if (!root.dataset.theme) {
        root.dataset.theme = localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
      }
    } catch (error) {
      root.dataset.theme = root.dataset.theme || "light";
    }

    paint();

    btn.addEventListener("click", () => {
      const dark = root.dataset.theme !== "dark";
      root.dataset.theme = dark ? "dark" : "light";
      try { localStorage.setItem(THEME_KEY, root.dataset.theme); } catch (error) {}
      paint();
      track("theme_toggle", { mode: root.dataset.theme });
    });
  }

  /* Tryb skupienia: gdy piszesz w polu, reszta strony ciemnieje, a okienko
     z polem zostaje jasne. Wyjście: Esc, klik poza okienkiem albo Tab dalej.
     Przygaszamy rodzeństwo na drodze od okienka do body, a nie nakładką nad
     stroną. Dzięki temu okienko nigdy nie trafi pod przygaszenie, niezależnie
     od animacji i warstw w module. */
  function initFocusMode() {
    const INPUTS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]), textarea, select';
    const HOSTS = ".share-ask, .work-ask, .exp-sum-row, .exp-row, .field, .mini-field, .plan-person, .plan-premium-form-row, .contact-callback-row, .what-if, .q-block, .quick-card, .factor-card, .card, .result";
    const SKIP = { SCRIPT: 1, STYLE: 1, LINK: 1, NOSCRIPT: 1, TEMPLATE: 1 };
    let host = null;
    const dimmed = new Set();

    function clearDim() {
      dimmed.forEach((node) => node.classList.remove("is-dimmed"));
      dimmed.clear();
    }

    function paintDim(next) {
      const keep = new Set();
      let el = next;
      while (el && el !== document.body) {
        const parent = el.parentElement;
        if (!parent) break;
        Array.from(parent.children).forEach((sib) => {
          if (sib !== el && !SKIP[sib.tagName]) keep.add(sib);
        });
        el = parent;
      }
      dimmed.forEach((node) => {
        if (!keep.has(node)) {
          node.classList.remove("is-dimmed");
          dimmed.delete(node);
        }
      });
      keep.forEach((node) => {
        if (!dimmed.has(node)) {
          node.classList.add("is-dimmed");
          dimmed.add(node);
        }
      });
    }

    function clear() {
      if (!host) return;
      host.classList.remove("focus-host", "focus-host--sm");
      host = null;
      document.body.classList.remove("focus-mode");
      clearDim();
    }

    function activate(target) {
      if (!target || target.disabled || target.closest("#print-sheet")) return clear();
      /* Najbliższe okienko z listy. Gdy pole stoi w innym wierszu,
         bierzemy jego rodzica, żeby zawsze mieć co wyróżnić. */
      const next = target.closest(HOSTS) || (target.parentElement && target.parentElement !== document.body ? target.parentElement : null);
      if (!next) return clear();
      if (next === host) return;
      if (host) host.classList.remove("focus-host", "focus-host--sm");
      host = next;
      host.classList.add("focus-host");
      host.classList.toggle("focus-host--sm", /\b(field|mini-field|exp-row|exp-sum-row|share-ask|work-ask|plan-premium-form-row|contact-callback-row)\b/.test(host.className));
      document.body.classList.add("focus-mode");
      paintDim(host);
    }

    document.addEventListener("focusin", (event) => {
      const target = event.target;
      if (target && target.matches && target.matches(INPUTS)) activate(target);
    });
    document.addEventListener("focusout", () => {
      setTimeout(() => {
        if (!host) return;
        if (!host.contains(document.activeElement)) clear();
      }, 0);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !host) return;
      clear();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    });
    document.addEventListener("pointerdown", (event) => {
      if (host && !host.contains(event.target)) clear();
    }, true);
  }

  /* Grafiki pytań ankiety w module 4: znak po prawej stronie nagłówka pytania. */
  function initQuestionIcons() {
    const rules = [
      [/wniosek/i, "prevDecision"],
      [/waga|wzrost/i, "body"],
      [/zwolnienia/i, "sickLeave"],
      [/leczenie w ostatnich/i, "treatment"],
      [/aktualne leczenie/i, "current"],
      [/choroby w rodzinie/i, "family"],
      [/sporty/i, "riskySport"],
      [/praca w trudnych/i, "riskyWork"],
    ];
    $$(".q-block").forEach((block) => {
      const head = $(".q-head", block);
      const title = $("h3", head || block);
      const text = title ? title.textContent : "";
      const rule = rules.find(([pattern]) => pattern.test(text));
      const key = rule ? rule[1] : "";
      if (!head || !key || $(".q-art", head)) return;
      const img = document.createElement("img");
      img.className = "illus q-art";
      img.src = "assets/questions/q-" + key + ".svg?v=1";
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      img.decoding = "async";
      head.appendChild(img);
    });
  }

  /* Grafiki kategorii wydatków w module 2: mały znak obok nazwy kategorii. */
  function initCategoryIcons() {
    $$(".exp-cat[data-cat]").forEach((cat) => {
      const key = cat.dataset.cat;
      const head = $(".exp-cat-head > div", cat);
      if (!head || $(".cat-art", head)) return;
      const img = document.createElement("img");
      img.className = "illus cat-art";
      img.src = "assets/categories/cat-" + key + ".svg?v=1";
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      img.decoding = "async";
      head.insertBefore(img, head.firstChild);
      head.classList.add("has-art");
    });
  }

  /* Ilustracje w barwach marki: w nagłówku modułu, na stronie głównej,
     w wyniku i w planie. Każda strona dostaje swoją. */
  function initIllustrations() {
    const add = (parent, src, cls, prepend) => {
      if (!parent || $("." + cls, parent)) return;
      const img = document.createElement("img");
      img.className = "illus " + cls;
      img.src = "assets/" + src;
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      img.decoding = "async";
      if (prepend) parent.insertBefore(img, parent.firstChild);
      else parent.appendChild(img);
    };
    const page = document.body.dataset.page;
    const moduleArt = { risk: "illus-tarcza.svg", expenses: "illus-spokoj.svg", gap: "illus-drzewo.svg", capacity: "illus-rodzina.svg", cost: "illus-tarcza.svg" };
    const head = $(".module-head .module-head-main") || $(".module-head");
    if (head && moduleArt[page]) add(head, moduleArt[page], "illus-module", true);
    add($(".landing .hero"), "illus-spokoj.svg", "illus-hero", false);
    add($(".handoff .plan-head"), "illus-rodzina.svg", "illus-plan", true);
    add($(".result .result-head > div:first-child"), "illus-tarcza.svg", "illus-result", true);
  }

  /* Sekcje wchodzą łagodnie, gdy pojawiają się na ekranie. Bez tego skryptu
     strona wygląda tak samo, tylko bez ruchu. */
  function initReveal() {
    const targets = $$(".landing-grid > .hero, .landing-grid .tile, .extra-card, .advisor-card, .quick-card, .module-head");
    if (!targets.length) return;
    const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    targets.forEach((el, index) => {
      el.classList.add("reveal");
      el.style.transitionDelay = Math.min(index * 60, 320) + "ms";
    });
    if (calm || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    targets.forEach((el) => observer.observe(el));
  }

  function init() {
    captureSource();
    track("page_view", store.data.src ? { src: store.data.src } : null);
    document.addEventListener("click", (event) => {
      if (event.target.closest('a[href^="tel:"]')) track("cta_call");
    });
    paintChrome();
    initTheme();
    paintGender();
    initAccordion();
    initFocusMode();
    initIllustrations();
    initCategoryIcons();
    initQuestionIcons();
    initTiles();
    initReveal();
    initWelcome();
    renderPriorities();
    initCallBar();
    renderSharedResult();

    if ($("#print-sheet")) {
      document.body.classList.add("printable");
      buildPrintSheet();
    }

    const page = document.body.dataset.page;
    const moduleNumber = PAGE_NUM[page];

    /* Moduł dodatkowy dotyczy leczenia, więc pasek od razu wskazuje ten
       priorytet, jeśli klient wybrał go na starcie. */
    if (page === "cost") {
      highlightPriorities(["cost"], "Ten priorytet dotyczy tego modułu");
    }

    /* Każdy moduł otwiera się od razu. Brak danych z poprzedniego kroku to
       podpowiedź, nie blokada. */
    if (moduleNumber) {
      initSoftGate(moduleNumber);
      track("module_start", { n: moduleNumber });
    }

    if (page === "risk") initRisk();
    initHeaderDrawers();
    if (page === "expenses") initExpenses();
    if (page === "gap") initGap();
    if (page === "gap") initRiskDrawer();
    if (page === "capacity") initCapacity();
    if (page === "cost") initCostQuestions();
    if (page === "cost") initCostTabs();
    if (page === "cost") initCost();
    if (page === "cost") initCostLimits();
    if (page === "cost") initCostPath();
    if (page === "cost") initFamilyPlan();
    initExtraPlanSummary();
    initAdvisorDossier();
    initPlanPremium();
    initQuick();
    initCodeRestore();
    initEventsPanel();

    initDataTools();

    function resetAll() {
      if (!confirm("Wyczyścić cały postęp i zapisane wyniki? Tej operacji nie można cofnąć.")) return;
      store = { progress: {}, data: {} };
      persist();
      /* Pełne przeładowanie strony głównej: czyści też pola formularzy,
         szybki wynik i komunikaty, które żyją tylko w DOM. Bez tego ekran
         wyglądałby na niewyczyszczony. */
      window.location.replace("index.html");
    }

    ["#reset-progress", "#start-over"].forEach((sel) => {
      const btn = $(sel);
      if (btn) btn.addEventListener("click", resetAll);
    });
  }

  init();
})();
