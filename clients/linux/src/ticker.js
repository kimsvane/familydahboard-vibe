'use strict';

/// Ticker-styring.
///
/// Dashboardets egen CSS ruller tickeren uendeligt, men kiosken kører med
/// `prefers-reduced-motion`, så animationen står stille og GPU'en holdes i ro
/// (målt ca. 25 % af en kerne mindre på Surface Pro 4). Her kan brugeren
/// vælge mellem:
///
///   rotate – én besked ad gangen, skifter med fast interval (standard)
///   scroll – den originale rullende ticker, til når der er overskud til det
///   off    – bundstriben skjules helt, mindst CPU og varme
///
/// Alle tre lægges ind som et ekstra stylesheet i dashboard-siden, så det
/// virker uden at ændre serverens filer.

const SCROLL_CSS = `
.forside-ticker-inner {
  animation-name: forside-ticker-scroll !important;
  animation-timing-function: linear !important;
  animation-iteration-count: infinite !important;
}
`;

// Dashboardet slår selv rulningen fra, når hele teksten kan være på skærmen
// (klassen "is-static", og den anden kopi fjernes). På den brede Surface-skærm
// sker det næsten altid, så "rullende ticker" ville stå stille. Her er rulning
// valgt, så vi genskaber kopien og holder animationen kørende. Hastigheden
// arves fra dashboardets egen beregning, men sættes som inline !important,
// fordi reduced-motion-reglen ellers gør animationen 0,01 ms.
const SCROLL_JS = `(() => {
  try { window.__fdTickerStop && window.__fdTickerStop(); } catch (error) { /* ignoreres */ }
  const ticker = document.getElementById('forside-ticker');
  const inner = document.getElementById('forside-ticker-inner');
  if (!ticker || !inner) return;
  let observer = null;
  const ensure = () => {
    if (!inner.querySelector('.forside-ticker-item')) return;
    inner.classList.remove('is-static');
    const first = inner.querySelector('.forside-ticker-copy');
    if (first && inner.querySelectorAll('.forside-ticker-copy').length < 2) {
      inner.appendChild(first.cloneNode(true));
    }
    const duration = inner.style.animationDuration || '30s';
    inner.style.setProperty('animation-duration', duration, 'important');
  };
  ensure();
  observer = new MutationObserver(ensure);
  observer.observe(inner, { childList: true });
  window.__fdTickerStop = () => {
    if (observer) observer.disconnect();
    inner.style.removeProperty('animation-duration');
    delete window.__fdTickerStop;
  };
})();`;

const ROTATE_CSS = `
.forside-ticker-inner.fd-ticker-rotate {
  animation: none !important;
  width: 100%;
}
.fd-ticker-rotate .forside-ticker-copy { display: block; width: 100%; overflow: hidden; }
.fd-ticker-rotate .forside-ticker-copy + .forside-ticker-copy { display: none; }
.fd-ticker-rotate .forside-ticker-sep { display: none; }
.fd-ticker-rotate .forside-ticker-item { display: none; white-space: nowrap; }
.fd-ticker-rotate .forside-ticker-item.is-current { display: inline-block; }
`;

// Skifter mellem beskederne i den første kopi. MutationObserver sørger for,
// at det også virker når dashboardet tegner tickeren om (hvert minut).
const ROTATE_JS = `(() => {
  const INTERVAL_MS = 8000;
  try { window.__fdTickerStop && window.__fdTickerStop(); } catch (error) { /* ignoreres */ }
  const start = () => {
    const inner = document.getElementById('forside-ticker-inner');
    if (!inner || !inner.querySelector('.forside-ticker-item')) return false;
    inner.classList.add('fd-ticker-rotate');
    let timer = null;
    let index = 0;
    const step = () => {
      const items = inner.querySelectorAll('.forside-ticker-copy:first-child .forside-ticker-item');
      if (!items.length) return;
      items.forEach((item, position) => {
        item.classList.toggle('is-current', position === index % items.length);
      });
      index = (index + 1) % items.length;
    };
    const restart = () => {
      // Bevar positionen: dashboardet tegner tickeren om cirka hvert minut,
      // og en nulstilling ville gøre de seneste beskeder usynlige.
      if (timer) clearInterval(timer);
      step();
      timer = setInterval(step, INTERVAL_MS);
    };
    const observer = new MutationObserver(restart);
    observer.observe(inner, { childList: true });
    restart();
    window.__fdTickerStop = () => {
      if (timer) clearInterval(timer);
      observer.disconnect();
      inner.classList.remove('fd-ticker-rotate');
      inner.querySelectorAll('.forside-ticker-item.is-current').forEach((item) => {
        item.classList.remove('is-current');
      });
      delete window.__fdTickerStop;
    };
    return true;
  };
  if (start()) return;
  // Tickeren kan være skjult eller endnu ikke tegnet ved load.
  const ticker = document.getElementById('forside-ticker');
  if (!ticker) return;
  const waiter = new MutationObserver(() => {
    if (start()) waiter.disconnect();
  });
  waiter.observe(ticker, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  window.__fdTickerStop = () => waiter.disconnect();
})();`;

// "Ingen bundstribe" skjuler hele elementet. insertCSS overlever at
// dashboardet tegner tickeren om, og CSS'en fjernes igen ved skift til en
// anden tilstand, så der er ingen inline styles at rydde op i.
const OFF_CSS = `
#forside-ticker {
  display: none !important;
}
`;

const STOP_JS = `(() => { try { window.__fdTickerStop && window.__fdTickerStop(); } catch (error) { /* ignoreres */ } })();`;

let current = { contentsId: null, key: null, mode: null };

async function stop(contents) {
  if (!contents || contents.isDestroyed()) return;
  if (current.key) {
    try {
      await contents.removeInsertedCSS(current.key);
    } catch {
      // Siden kan være navigeret væk; så forsvandt stylesheetet selv.
    }
  }
  current = { contentsId: null, key: null, mode: null };
  try {
    await contents.executeJavaScript(STOP_JS, false);
  } catch {
    // Ingen side at rydde op i.
  }
}

async function apply(contents, mode) {
  if (!contents || contents.isDestroyed()) return;
  const wanted = mode === 'scroll' ? 'scroll' : mode === 'off' ? 'off' : 'rotate';
  await stop(contents);
  if (contents.isDestroyed()) return;
  try {
    const css = wanted === 'scroll' ? SCROLL_CSS : wanted === 'off' ? OFF_CSS : ROTATE_CSS;
    current = {
      contentsId: contents.id,
      key: await contents.insertCSS(css),
      mode: wanted,
    };
    if (wanted === 'rotate') {
      await contents.executeJavaScript(ROTATE_JS, false);
    }
  } catch {
    current = { contentsId: null, key: null, mode: null };
  }
}

function modeOf(settings) {
  const value = settings?.display?.ticker;
  if (value === 'scroll') return 'scroll';
  if (value === 'off') return 'off';
  return 'rotate';
}

module.exports = { apply, modeOf, stop };
