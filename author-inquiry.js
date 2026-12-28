/* RVP Author / Manuscript & Publishing Inquiry (draft/author-inquiry-intake).
 * Posts form_type "rvp_publishing_inquiry" to the Entity 1 Master Intake endpoint.
 * Kept separate from intake.js so the Venture Studio forms are untouched. */
(function () {
  "use strict";
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";
  var MAILTO = "info@rampartvigilancepublishing.com";
  var TIMEOUT_MS = 20000;

  function endpoint() {
    var o = window.__INTAKE_ENDPOINT_OVERRIDE__;
    return typeof o === "string" && o ? o : ENDPOINT;
  }

  function secure() {
    var h = window.location.hostname;
    return window.location.protocol === "https:" || h === "localhost" || h === "127.0.0.1" || h === "[::1]";
  }

  function collect(form) {
    var payload = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled || el.type === "submit" || el.type === "button") return;
      payload[el.name] = String(el.value || "").trim();
    });
    if (!payload.name && payload.author_name) payload.name = payload.author_name;
    return payload;
  }

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function panel(form, node) {
    var old = form.parentNode.querySelector(".author-inquiry-result");
    if (old) old.parentNode.removeChild(old);
    node.classList.add("intake-result", "author-inquiry-result");
    node.setAttribute("tabindex", "-1");
    form.parentNode.insertBefore(node, form.nextSibling);
    form.hidden = true;
    node.focus();
  }

  function success(form, data) {
    var p = make("div", "intake-panel intake-success");
    p.setAttribute("role", "status");
    p.appendChild(make("h3", "", "Thank you. Your publishing inquiry is in."));
    p.appendChild(make("p", "", "We will review what you sent and reply within 1\u20132 business days."));
    var id = data && (data.id || data.submission_id) ? String(data.id || data.submission_id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) : "";
    if (id) {
      var ref = make("p", "intake-ref");
      ref.appendChild(document.createTextNode("Reference ID: "));
      ref.appendChild(make("strong", "", id));
      p.appendChild(ref);
    }
    panel(form, p);
  }

  function fallback(form, payload, reason) {
    var p = make("div", "intake-panel intake-fallback");
    p.setAttribute("role", "alert");
    p.appendChild(make("h3", "", "Please send your inquiry by email"));
    p.appendChild(make("p", "", reason || "We could not send this form online right now."));
    p.appendChild(make("p", "", "You can email " + MAILTO + " or call (210) 452-5413."));
    var lines = [
      ["Author Name", payload.author_name],
      ["Email", payload.email],
      ["Phone", payload.phone],
      ["Inquiry Type", payload.inquiry_type],
      ["Manuscript / Book Title & Genre", payload.manuscript_title_genre],
      ["Word Count / Manuscript Status", payload.word_count_status],
      ["Link to Book / Website", payload.book_website_link],
      ["Pitch / Notes", payload.pitch_notes]
    ].filter(function (x) { return x[1]; }).map(function (x) { return x[0] + ": " + x[1]; });
    var body = lines.join("\n").slice(0, 1500);
    var actions = make("div", "actions");
    var mail = make("a", "btn", "Email " + MAILTO);
    mail.href = "mailto:" + MAILTO + "?subject=" + encodeURIComponent("Author / Manuscript & Publishing Inquiry") + "&body=" + encodeURIComponent(body);
    actions.appendChild(mail);
    var back = make("button", "btn secondary", "Back to the form");
    back.type = "button";
    back.addEventListener("click", function () {
      p.parentNode.removeChild(p);
      form.hidden = false;
      var first = form.querySelector('[name="author_name"]');
      if (first) first.focus();
    });
    actions.appendChild(back);
    p.appendChild(actions);
    panel(form, p);
  }

  function showError(form, message) {
    var box = form.querySelector(".intake-error");
    if (!box) {
      box = make("p", "intake-error");
      box.setAttribute("role", "alert");
      form.insertBefore(box, form.querySelector(".intake-actions"));
    }
    box.textContent = message;
  }

  function post(url, payload) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    }).then(function (r) {
      if (timer) window.clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(function (text) {
      var data = JSON.parse(text);
      if (!data || typeof data !== "object") throw new Error("Unreadable response");
      return data;
    }, function (err) {
      if (timer) window.clearTimeout(timer);
      throw err;
    });
  }

  function wire(form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var oldErr = form.querySelector(".intake-error");
      if (oldErr) oldErr.textContent = "";
      if (typeof form.reportValidity === "function" && !form.reportValidity()) return;
      var payload = collect(form);
      var button = form.querySelector("[type=submit]");
      if (!secure()) {
        fallback(form, payload, "For your security, this form is only submitted over HTTPS.");
        return;
      }
      if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
      post(endpoint(), payload).then(function (data) {
        if (data.ok === true) success(form, data);
        else if (data.ok === false) showError(form, (data.message ? String(data.message) + " " : "We could not save your inquiry. ") + "You can also email " + MAILTO + " or call (210) 452-5413.");
        else fallback(form, payload, "We could not confirm that your inquiry was saved.");
      }).catch(function () {
        fallback(form, payload, "We could not send this form online right now.");
      }).then(function () {
        if (button) { button.disabled = false; button.removeAttribute("aria-busy"); }
      });
    });
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll("form[data-author-inquiry]"), wire);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
