/* Submit cooldown / double-submit guard for intake forms (sweep #1, 2026-12-28).
   Starts a 20s cooldown only once a lead form's submit button is disabled for an in-flight
   request, so validation errors never lock the form. Repeat submits inside the cooldown are
   stopped before the form's own handler runs. No network calls, no personal data stored. */
(function () {
  "use strict";
  var COOLDOWN_MS = 20000;
  var PREFIX = "intake_cooldown:";
  function isLeadForm(form) {
    return form && form.tagName === "FORM" && !!form.querySelector('[name="website_hp"]');
  }
  function keyFor(form) {
    var name = form.id || form.getAttribute("data-intake-form") || (form.hasAttribute("data-author-inquiry") ? "author-inquiry" : "") || form.className || "form";
    return PREFIX + location.pathname + "#" + name;
  }
  function cooling(form) {
    try {
      var t = parseInt(sessionStorage.getItem(keyFor(form)) || "0", 10) || 0;
      return t > 0 && Date.now() - t < COOLDOWN_MS;
    } catch (e) { return false; }
  }
  function mark(form) {
    try { sessionStorage.setItem(keyFor(form), String(Date.now())); } catch (e) {}
  }
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!isLeadForm(form)) return;
    if (cooling(form)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  function watch() {
    if (typeof MutationObserver !== "function") return;
    var buttons = document.querySelectorAll('form button[type="submit"], form input[type="submit"]');
    Array.prototype.forEach.call(buttons, function (btn) {
      var form = btn.form || btn.closest("form");
      if (!isLeadForm(form)) return;
      new MutationObserver(function () {
        if (btn.disabled) mark(form);
      }).observe(btn, { attributes: true, attributeFilter: ["disabled"] });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();
})();
