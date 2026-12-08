/* Brama z hasłem dostępu.

   Ekran startowy (index.html) jest widoczny. Wszystko, co jest za szybkim
   wynikiem i w modułach, czeka na hasło.

   Hasła nie ma w tym pliku: porównujemy tylko skrót SHA-256. To zaporа przed
   przypadkowym wejściem, a nie zabezpieczenie treści: strona jest statyczna,
   więc ktoś, kto zna adres plików, i tak może je pobrać.

   Po poprawnym haśle zapamiętujemy wejście w tej przeglądarce. */
(function () {
  var KEY = "planSpokoju.access";
  var HASH = "65f1ecb6a22151d9a2d4cea25aa977cd3f21f0f44585884ea482a516c47d8ce7";
  var root = document.documentElement;

  function unlocked() {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function remember() {
    try {
      localStorage.setItem(KEY, "1");
    } catch (e) {
      /* tryb prywatny: hasło będzie potrzebne po odświeżeniu */
    }
  }

  function digest(text) {
    if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      return window.crypto.subtle
        .digest("SHA-256", new TextEncoder().encode(text))
        .then(function (buffer) {
          return Array.prototype.map
            .call(new Uint8Array(buffer), function (byte) {
              return ("00" + byte.toString(16)).slice(-2);
            })
            .join("");
        })
        .catch(function () {
          return null;
        });
    }
    return Promise.resolve(null);
  }

  function unlock() {
    remember();
    root.className = root.className.replace(/\s*gate-locked/, "");
  }

  function buildGate(onSuccess) {
    if (document.querySelector(".gate")) return;

    var gate = document.createElement("div");
    gate.className = "gate";
    gate.innerHTML = [
      '<div class="gate-card" role="dialog" aria-modal="true" aria-labelledby="gate-title">',
      '<p class="gate-kicker">Plan spokoju</p>',
      '<h1 id="gate-title">Wprowadź hasło dostępu</h1>',
      '<form class="gate-form" novalidate>',
      '<label for="gate-pass">Hasło dostępu</label>',
      '<div class="gate-row">',
      '<input id="gate-pass" type="password" autocomplete="current-password" spellcheck="false">',
      '<button class="btn accent" type="submit">Wejdź</button>',
      "</div>",
      "</form>",
      '<p class="gate-msg" role="status" hidden></p>',
      "</div>",
    ].join("");
    document.body.appendChild(gate);

    var form = gate.querySelector(".gate-form");
    var input = gate.querySelector("#gate-pass");
    var msg = gate.querySelector(".gate-msg");

    function say(text) {
      msg.hidden = false;
      msg.textContent = text;
    }

    if (input) input.focus();

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = input.value.trim();
      if (!value) {
        say("Wpisz hasło dostępu.");
        return;
      }
      digest(value).then(function (hash) {
        if (hash === HASH) {
          unlock();
          gate.remove();
          if (typeof onSuccess === "function") onSuccess();
          return;
        }
        if (!hash) {
          say("Ta przeglądarka nie pozwala sprawdzić hasła. Otwórz stronę pod adresem z https.");
          return;
        }
        say("Hasło nie pasuje. Sprawdź wielkość liter i spróbuj jeszcze raz.");
        input.select();
      });
    });
  }

  /* Ekran startowy zostaje otwarty: brama pojawia się dopiero przy przejściu
     dalej. Moduły i pozostałe podstrony są zamknięte od wejścia. */
  var isLanding = /(^\/$|index\.html$)/.test(window.location.pathname);

  if (!isLanding && !unlocked()) {
    root.className = (root.className + " gate-locked").trim();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        buildGate();
      });
    } else {
      buildGate();
    }
  }

  window.planGate = {
    isUnlocked: unlocked,
    /* force pomija zapamiętane wejście: ekran priorytetów pyta o hasło
       za każdym razem, nawet gdy hasło wpisano już w tej przeglądarce. */
    require: function (callback, options) {
      var force = !!(options && options.force);
      if (unlocked() && !force) {
        callback();
        return;
      }
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () {
          buildGate(callback);
        });
      } else {
        buildGate(callback);
      }
    },
  };
})();
