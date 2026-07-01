'use strict';

const screenManager = (() => {
  const screens = {};

  function register(name, el) {
    screens[name] = el;
  }

  function showScreen(name) {
    for (const [n, el] of Object.entries(screens)) {
      el.classList.toggle('screen--active', n === name);
    }
    document.body.dataset.screen = name;
  }

  function current() {
    return document.body.dataset.screen;
  }

  return { register, showScreen, current };
})();
