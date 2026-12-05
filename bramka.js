/* Bramka hasła: zasłania całą witrynę, dopóki ktoś nie poda wspólnego hasła. */
(function () {
  'use strict';

  var KLUCZ = 'planSpokoju.bramka';
  var HASH = '65f1ecb6a22151d9a2d4cea25aa977cd3f21f0f44585884ea482a516c47d8ce7';
  var root = document.documentElement;

  function odblokowana() {
    if (HASH === 'BRAK_HASLA') return false;
    try {
      return localStorage.getItem(KLUCZ) === HASH;
    } catch (e) {
      return false;
    }
  }

  if (odblokowana()) return;
  root.classList.add('bramka-zamknieta');

  function skrot(tekst) {
    if (!window.crypto || !window.crypto.subtle) {
      return Promise.reject(new Error('brak-subtle'));
    }
    var dane = new TextEncoder().encode(tekst);
    return window.crypto.subtle.digest('SHA-256', dane).then(function (bufor) {
      var bajty = new Uint8Array(bufor);
      var hex = '';
      for (var i = 0; i < bajty.length; i += 1) {
        hex += ('00' + bajty[i].toString(16)).slice(-2);
      }
      return hex;
    });
  }

  function zbuduj() {
    if (document.getElementById('bramka')) return;

    var tlo = document.createElement('div');
    tlo.className = 'bramka';

    var karta = document.createElement('form');
    karta.className = 'bramka-karta';
    karta.id = 'bramka';
    karta.setAttribute('novalidate', '');

    var logo = document.createElement('img');
    logo.className = 'bramka-logo';
    logo.src = 'assets/logo.svg?v=3';
    logo.alt = 'planspokoju.pl';
    logo.width = 1020;
    logo.height = 229;

    var nadtytul = document.createElement('p');
    nadtytul.className = 'bramka-eyebrow';
    nadtytul.textContent = 'Dostęp';

    var tytul = document.createElement('h1');
    tytul.textContent = 'Strona dla zaproszonych';

    var opis = document.createElement('p');
    opis.className = 'bramka-opis';
    opis.textContent = 'Wpisz hasło dostępu. Zapamiętamy je w tej przeglądarce, żeby nie pytać przy każdym wejściu.';

    var etykieta = document.createElement('label');
    etykieta.className = 'bramka-etykieta';
    etykieta.setAttribute('for', 'bramka-haslo');
    etykieta.textContent = 'Hasło';

    var pole = document.createElement('input');
    pole.className = 'bramka-pole';
    pole.id = 'bramka-haslo';
    pole.type = 'password';
    pole.name = 'haslo';
    pole.autocomplete = 'current-password';
    pole.required = true;

    var przycisk = document.createElement('button');
    przycisk.className = 'btn btn-primary bramka-przycisk';
    przycisk.type = 'submit';
    przycisk.textContent = 'Wejdź';

    var status = document.createElement('p');
    status.className = 'bramka-status';
    status.setAttribute('role', 'alert');

    karta.appendChild(logo);
    karta.appendChild(nadtytul);
    karta.appendChild(tytul);
    karta.appendChild(opis);
    karta.appendChild(etykieta);
    karta.appendChild(pole);
    karta.appendChild(przycisk);
    karta.appendChild(status);
    tlo.appendChild(karta);
    document.body.appendChild(tlo);

    pole.focus();

    karta.addEventListener('submit', function (zdarzenie) {
      zdarzenie.preventDefault();
      var haslo = pole.value;
      if (!haslo) {
        status.textContent = 'Wpisz hasło.';
        pole.focus();
        return;
      }
      przycisk.disabled = true;
      status.textContent = '';
      skrot(haslo).then(function (wynik) {
        if (wynik === HASH) {
          try {
            localStorage.setItem(KLUCZ, HASH);
          } catch (e) {
            /* brak miejsca w przeglądarce: wejście działa do odświeżenia */
          }
          root.classList.remove('bramka-zamknieta');
          tlo.remove();
          return;
        }
        przycisk.disabled = false;
        status.textContent = 'To hasło nie pasuje. Sprawdź wielkość liter i spróbuj jeszcze raz.';
        pole.select();
      }).catch(function () {
        przycisk.disabled = false;
        status.textContent = 'Ta przeglądarka nie pozwala sprawdzić hasła na stronie bez HTTPS. Otwórz planspokoju.pl przez https.';
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', zbuduj);
  } else {
    zbuduj();
  }
})();
