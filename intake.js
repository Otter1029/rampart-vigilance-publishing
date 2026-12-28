const INTAKE_ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";

/*
 * RVP Venture Studio — 2-tier web intake wiring.
 *
 * Field contract: /workspace/web/entity1-master-intake-apps-script.gs (Entity 1 Master Intake, tab "RVP Venture Studio")
 *   quick_lead:  name, business_trade (-> business), phone, email,
 *                preferred_kickoff, track_interest (-> track), notes
 *   full_intake: name, email, phone, business_name, entity_status, veteran_owned,
 *                service_area, core_services, licensed_trade_exclusions,
 *                target_customers, pricing, existing_web_presence, brand_style,
 *                tools_needed, timeline, tier, kickoff_mode, notes, quick_lead_id
 *   both:        form_type, source_page, website_hp (honeypot, must stay empty)
 *   Checkbox groups are sent as arrays; the backend joins arrays with ", ".
 *   Success response: { ok: true, id: "<submission id>", email_sent: true|false }
 *   Error response:   { ok: false, error: "<code>", message: "<text>" }
 *
 * Posts JSON with Content-Type: text/plain;charset=utf-8 (a CORS "simple"
 * request, so no preflight) and reads the JSON response.
 *
 * While INTAKE_ENDPOINT is still the placeholder, no request is made and the
 * form shows an email fallback with the details pre-filled. For local QA, set
 * window.__INTAKE_ENDPOINT_OVERRIDE__ to an https:// URL before submitting.
 */
(function () {
  "use strict";

  var PLACEHOLDER = "REPLACE_WITH_APPS_SCRIPT_URL";
  var MAILTO = "info@rampartvigilancepublishing.com";
  var TIMEOUT_MS = 20000;

  var LABELS = {
    name: "Name",
    business_trade: "Business / trade",
    business_name: "Business name / ideas",
    phone: "Phone",
    email: "Email",
    preferred_kickoff: "Preferred kickoff",
    track_interest: "Track / interest",
    entity_status: "Entity status",
    veteran_owned: "Veteran-owned",
    service_area: "Service area",
    core_services: "Core services",
    licensed_trade_exclusions: "Licensed-trade exclusions",
    target_customers: "Target customers",
    pricing: "Pricing",
    existing_web_presence: "Existing domain / site / socials / GBP",
    brand_style: "Brand style",
    tools_needed: "Tools needed",
    timeline: "Timeline",
    tier: "Tier",
    kickoff_mode: "Kickoff mode",
    notes: "Notes",
    quick_lead_id: "Quick lead ID"
  };

  function resolveEndpoint() {
    var override = window.__INTAKE_ENDPOINT_OVERRIDE__;
    if (typeof override === "string" && override) return override;
    return INTAKE_ENDPOINT;
  }

  function isLiveEndpoint(url) {
    return typeof url === "string" && url !== PLACEHOLDER && url.indexOf("https://") === 0;
  }

  function pageIsSecure() {
    var host = window.location.hostname;
    return window.location.protocol === "https:" || host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  }

  function cleanLeadId(value) {
    return String(value || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  }

  function collect(form) {
    var payload = {};
    var groups = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled) return;
      if (el.type === "submit" || el.type === "button" || el.type === "reset") return;
      if (el.type === "checkbox") {
        if (!groups[el.name]) groups[el.name] = [];
        if (el.checked) groups[el.name].push(el.value);
        return;
      }
      if (el.type === "radio") {
        if (!(el.name in payload)) payload[el.name] = "";
        if (el.checked) payload[el.name] = el.value;
        return;
      }
      payload[el.name] = String(el.value || "").trim();
    });
    Object.keys(groups).forEach(function (name) {
      payload[name] = groups[name];
    });
    return payload;
  }

  function summaryLines(payload) {
    var lines = [];
    Object.keys(LABELS).forEach(function (key) {
      var value = payload[key];
      if (Array.isArray(value)) value = value.join(", ");
      if (value) lines.push(LABELS[key] + ": " + value);
    });
    if (payload.source_page) lines.push("Source page: " + payload.source_page);
    return lines;
  }

  function mailtoHref(payload) {
    var full = payload.form_type === "full_intake";
    var subject = full ? "RVP Venture Studio remote build-out intake" : "RVP Venture Studio quick lead";
    var body = summaryLines(payload).join("\n");
    if (body.length > 1500) body = body.slice(0, 1500) + "\n[...]";
    return "mailto:" + MAILTO + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function showPanel(form, panel) {
    var old = form.parentNode.querySelector(".intake-result");
    if (old) old.parentNode.removeChild(old);
    panel.classList.add("intake-result");
    panel.setAttribute("tabindex", "-1");
    form.parentNode.insertBefore(panel, form.nextSibling);
    form.hidden = true;
    panel.focus();
  }

  function showSuccess(form, data, payload) {
    var panel = el("div", "intake-panel intake-success");
    panel.setAttribute("role", "status");
    var full = payload.form_type === "full_intake";
    panel.appendChild(el("h3", "", full ? "Thank you. Your intake is in." : "Thank you. We received your message."));
    panel.appendChild(el("p", "", full
      ? "We will review your details and reach out to confirm your kickoff."
      : "We will reach out to schedule your kickoff. If you would like to get a head start, you can complete the full remote build-out intake now."));
    var id = data && (data.id || data.submission_id) ? cleanLeadId(data.id || data.submission_id) : "";
    if (id) {
      var ref = el("p", "intake-ref");
      ref.appendChild(document.createTextNode("Reference ID: "));
      ref.appendChild(el("strong", "", id));
      panel.appendChild(ref);
    }
    if (!full) {
      var actions = el("div", "actions");
      var cta = el("a", "btn", "Continue to full build-out intake");
      cta.href = "./intake.html" + (id ? "?lead=" + encodeURIComponent(id) : "");
      cta.setAttribute("data-intake-cta", "");
      actions.appendChild(cta);
      panel.appendChild(actions);
    }
    showPanel(form, panel);
  }

  function showFallback(form, payload, reason) {
    var panel = el("div", "intake-panel intake-fallback");
    panel.setAttribute("role", "alert");
    panel.appendChild(el("h3", "", "Please send your details by email"));
    panel.appendChild(el("p", "", reason || "We could not send this form online right now."));
    panel.appendChild(el("p", "", "Your details are ready in an email to " + MAILTO + ". You can also call (210) 452-5413."));
    var actions = el("div", "actions");
    var mail = el("a", "btn", "Email " + MAILTO);
    mail.href = mailtoHref(payload);
    mail.setAttribute("data-intake-mailto", "");
    actions.appendChild(mail);
    var back = el("button", "btn secondary", "Back to the form");
    back.type = "button";
    back.addEventListener("click", function () {
      panel.parentNode.removeChild(panel);
      form.hidden = false;
      var first = form.querySelector('input[name="name"]');
      if (first) first.focus();
    });
    actions.appendChild(back);
    panel.appendChild(actions);
    showPanel(form, panel);
  }

  function showError(form, message) {
    var box = form.querySelector(".intake-error");
    if (!box) {
      box = el("p", "intake-error");
      box.setAttribute("role", "alert");
      form.insertBefore(box, form.querySelector(".intake-actions"));
    }
    box.textContent = message;
  }

  function clearError(form) {
    var box = form.querySelector(".intake-error");
    if (box) box.textContent = "";
  }

  function postJson(url, payload) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    }).then(function (response) {
      if (timer) window.clearTimeout(timer);
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.text();
    }).then(function (text) {
      var data;
      try {
        data = JSON.parse(text);
      } catch (err) {
        throw new Error("Unreadable response");
      }
      if (!data || typeof data !== "object") throw new Error("Unreadable response");
      return data;
    }, function (err) {
      if (timer) window.clearTimeout(timer);
      throw err;
    });
  }

  function wire(form) {
    var initialSubmit = form.querySelector("[type=submit]");
    if (initialSubmit) initialSubmit.disabled = false;
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      clearError(form);
      if (typeof form.reportValidity === "function" && !form.reportValidity()) return;

      var payload = collect(form);
      var button = form.querySelector("[type=submit]");
      var endpoint = resolveEndpoint();

      if (!isLiveEndpoint(endpoint)) {
        showFallback(form, payload, "Online submission is not connected yet.");
        return;
      }
      if (!pageIsSecure()) {
        showFallback(form, payload, "For your security, this form is only submitted over HTTPS.");
        return;
      }

      if (button) {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
      }

      postJson(endpoint, payload).then(function (data) {
        if (data.ok === true) {
          showSuccess(form, data, payload);
        } else if (data.ok === false) {
          showError(form, (data.message ? String(data.message) + " " : "We could not save your submission. ") +
            "You can also email " + MAILTO + " or call (210) 452-5413.");
        } else {
          showFallback(form, payload, "We could not confirm that your submission was saved.");
        }
      }).catch(function () {
        showFallback(form, payload, "We could not send this form online right now.");
      }).then(function () {
        if (button) {
          button.disabled = false;
          button.removeAttribute("aria-busy");
        }
      });
    });
  }

  function initLeadLink() {
    var field = document.getElementById("quick_lead_id");
    if (!field) return;
    var lead = "";
    try {
      lead = cleanLeadId(new URLSearchParams(window.location.search).get("lead"));
    } catch (err) {
      lead = "";
    }
    field.value = lead;
    var badge = document.getElementById("lead-badge");
    if (badge && lead) {
      badge.textContent = "Linked to your quick lead " + lead;
      badge.hidden = false;
    }
  }

  function init() {
    initLeadLink();
    Array.prototype.forEach.call(document.querySelectorAll("form[data-intake-form]"), wire);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
