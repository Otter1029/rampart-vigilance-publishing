/*
 * RVP Venture Studio — interactive storefront trial, 8-service configurator,
 * pre-project intake, and build-slot deposit requests.
 *
 * Intake wiring: posts JSON (Content-Type text/plain;charset=utf-8) to the
 * Master Intake service, which stores form_type "full_intake" submissions
 * for RVP Venture Studio review.
 * Extra configurator details are folded into mapped full_intake keys
 * (notes, tier, tools_needed, pricing, service_area, brand_style) so they are
 * stored in "Project Scope / Details".
 */
(function () {
  "use strict";

  var MASTER_INTAKE_ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";
  var STORE_KEY = "rvpVentureStudioConfig.v1";
  var MAILTO = "info@rampartvigilancepublishing.com";

  var TIMEOUT_MS = 20000;
  /* Online deposit checkout stays off; deposit buttons guide visitors to the
     project intake form so the studio can confirm scope and send an invoice. */
  var ONLINE_DEPOSIT_CHECKOUT = false;
  var CHECKOUT_OFF_MESSAGE = "Online deposit checkout opens shortly\u2014submit your project scope below to hold your build slot and receive a direct invoice.";
  var BASE_DEPOSIT_NOTE = "Base tier deposit — add-ons invoiced per SOW";

  var INDUSTRIES = {
    restaurant: {
      label: "Restaurant / Cafe", dir: "restaurant",
      tagline: "Fresh, made-to-order plates and friendly counter service in the heart of town.",
      heroAlt: "Restaurant dining room",
      services: [
        ["Dine-In & Takeout", "Daily menu, online-friendly ordering, and quick pickup.", 2],
        ["Catering & Group Orders", "Trays and party packs for offices, events, and family gatherings.", 3],
        ["Coffee, Bakery & Drinks", "Fresh coffee, baked goods, and house drinks.", 3]
      ],
      bookingLabel: "Reserve a table / Order ahead",
      slots: ["11:30 AM", "12:15 PM", "6:00 PM", "7:00 PM"],
      packages: [["Lunch Special", "Order ahead"], ["Family Pack", "Order ahead"], ["Catering Tray", "Request quote"]],
      hours: [["Mon–Thu", "7:00 AM – 8:00 PM"], ["Fri–Sat", "7:00 AM – 9:00 PM"], ["Sun", "8:00 AM – 3:00 PM"]]
    },
    trades: {
      label: "Trades / Contractor", dir: "trades",
      tagline: "Reliable electrical, repair, and construction work done right the first time.",
      heroAlt: "Construction worker in a hard hat and safety vest",
      services: [
        ["Repairs & Service Calls", "Fast diagnosis and dependable repairs for homes and businesses.", 2],
        ["Installations & Upgrades", "New installs, replacements, and efficiency upgrades.", 3],
        ["Estimates & Project Work", "Clear written estimates for larger projects.", 1]
      ],
      bookingLabel: "Book a service visit",
      slots: ["8:00 AM", "10:00 AM", "1:00 PM", "3:00 PM"],
      packages: [["Service Call", "Book visit"], ["Inspection", "Book visit"], ["Project Estimate", "Request quote"]],
      hours: [["Mon–Fri", "7:30 AM – 5:30 PM"], ["Sat", "8:00 AM – 12:00 PM"], ["Sun", "Emergency calls"]]
    },
    auto: {
      label: "Auto / Tire", dir: "auto",
      tagline: "Honest auto repair, tires, and brakes from a local shop you can trust.",
      heroAlt: "Mechanic working on a vehicle in a garage",
      services: [
        ["Tires & Wheels", "Tire sales, mounting, balancing, and rotation.", 1],
        ["Brakes & Alignment", "Brake inspections, pads, rotors, and alignments.", 2],
        ["Diagnostics & Repair", "Check-engine diagnostics and general repair.", 3]
      ],
      bookingLabel: "Schedule service",
      slots: ["8:00 AM", "9:30 AM", "11:00 AM", "2:00 PM"],
      packages: [["Oil & Filter", "Schedule"], ["Tire Rotation", "Schedule"], ["Brake Inspection", "Schedule"]],
      hours: [["Mon–Fri", "8:00 AM – 6:00 PM"], ["Sat", "8:00 AM – 2:00 PM"], ["Sun", "Closed"]]
    },
    barber: {
      label: "Barber / Salon", dir: "barber",
      tagline: "Sharp cuts, classic shaves, and styling in a relaxed neighborhood shop.",
      heroAlt: "Barber giving a haircut",
      services: [
        ["Haircuts & Fades", "Classic cuts, fades, and kids' cuts.", 1],
        ["Beard Trim & Shave", "Beard shaping, line-ups, and hot towel shaves.", 3],
        ["Color & Styling", "Color, styling, and special-occasion looks.", 2]
      ],
      bookingLabel: "Book an appointment",
      slots: ["9:00 AM", "10:30 AM", "1:00 PM", "4:30 PM"],
      packages: [["Haircut", "Book"], ["Cut + Beard", "Book"], ["Color & Style", "Book"]],
      hours: [["Tue–Fri", "9:00 AM – 6:00 PM"], ["Sat", "8:00 AM – 4:00 PM"], ["Sun–Mon", "Closed"]]
    },
    retail: {
      label: "Retail / Local Service", dir: "retail",
      tagline: "Locally owned retail and friendly service, right here in the neighborhood.",
      heroAlt: "Retail store interior",
      services: [
        ["In-Store Shopping", "Browse curated products and get help from local staff.", 1],
        ["Special Orders", "Ask us to order items we do not have on the shelf.", 3],
        ["Local Pickup & Delivery", "Reserve online and pick up in store or arrange local delivery.", 2]
      ],
      bookingLabel: "Reserve for pickup",
      slots: ["Today", "Tomorrow", "This weekend"],
      packages: [["Gift Bundle", "Reserve"], ["Special Order", "Request"], ["Local Delivery", "Reserve"]],
      hours: [["Mon–Sat", "10:00 AM – 6:00 PM"], ["Sun", "12:00 PM – 5:00 PM"]]
    }
  };

  var SERVICES = [
    { id: "standard", name: "Standard Website", price: 1950, kind: "base" },
    { id: "premium", name: "Premium Website + Booking/Ordering", price: 4450, kind: "base" },
    { id: "seo", name: "Local SEO & Google Business Profile", price: 450, kind: "onetime" },
    { id: "social", name: "Social / Brand Kit", price: 650, kind: "onetime" },
    { id: "lead", name: "Lead-Capture & CRM / Sheet Automation", price: 550, kind: "onetime" },
    { id: "ecom", name: "E-Commerce / Merch Store", price: 1200, kind: "onetime" },
    { id: "ai", name: "AI Workflow / Remote Office", price: 749, kind: "monthly" }
  ];
  var CARE = {
    none: { name: "No monthly plan", price: 0 },
    care: { name: "Monthly Care Plan — Care", price: 249 },
    partner: { name: "Monthly Care Plan — Studio Partner", price: 1495 }
  };
  var DEPOSITS = {
    starter: { title: "Standard Deposit", amount: 975, base: true, detail: "50% of $1,950 Standard Website (Starter Website)" },
    premium: { title: "Premium Deposit", amount: 2225, base: true, detail: "50% of $4,450 Premium Website + Booking/Ordering (Turnkey Stand-Up)" },
    launch: { title: "Launch Check", amount: 495, base: false, detail: "100% credited toward any Starter Website or Turnkey Stand-Up build booked within 60 days" }
  };

  var state = {
    businessName: "Your Business Name",
    city: "Kerrville, TX",
    industry: "restaurant",
    tagline: "",
    accent: "#C59B27",
    tier: "standard",
    addons: { seo: false, social: false, lead: false, ecom: false, ai: false },
    care: "none"
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function money(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function luminance(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return 0;
    var n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /* ---------- persistence / handoff ---------- */
  function save() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function load() {
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null"); } catch (e) { saved = null; }
    if (saved && typeof saved === "object") merge(saved);
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { q = null; }
    if (!q) return;
    var fromQ = {};
    if (q.get("biz")) fromQ.businessName = q.get("biz");
    if (q.get("city")) fromQ.city = q.get("city");
    if (q.get("industry")) fromQ.industry = q.get("industry");
    if (q.get("tagline")) fromQ.tagline = q.get("tagline");
    if (q.get("accent")) fromQ.accent = q.get("accent");
    if (q.get("tier")) fromQ.tier = q.get("tier");
    if (q.get("care")) fromQ.care = q.get("care");
    if (q.get("addons") !== null) {
      var list = (q.get("addons") || "").split(",");
      fromQ.addons = {};
      Object.keys(state.addons).forEach(function (k) { fromQ.addons[k] = list.indexOf(k) !== -1; });
    }
    merge(fromQ);
  }
  function merge(src) {
    if (typeof src.businessName === "string") state.businessName = src.businessName.slice(0, 80);
    if (typeof src.city === "string") state.city = src.city.slice(0, 80);
    if (typeof src.industry === "string" && INDUSTRIES[src.industry]) state.industry = src.industry;
    if (typeof src.tagline === "string") state.tagline = src.tagline.slice(0, 160);
    if (typeof src.accent === "string" && /^#[0-9a-f]{6}$/i.test(src.accent)) state.accent = src.accent;
    if (src.tier === "standard" || src.tier === "premium") state.tier = src.tier;
    if (src.addons && typeof src.addons === "object") Object.keys(state.addons).forEach(function (k) { if (k in src.addons) state.addons[k] = !!src.addons[k]; });
    if (typeof src.care === "string" && CARE[src.care]) state.care = src.care;
  }
  function handoffQuery() {
    var p = new URLSearchParams();
    p.set("tier", state.tier);
    p.set("addons", Object.keys(state.addons).filter(function (k) { return state.addons[k]; }).join(","));
    p.set("care", state.care);
    if (state.businessName && state.businessName !== "Your Business Name") p.set("biz", state.businessName);
    if (state.city) p.set("city", state.city);
    p.set("industry", state.industry);
    if (state.tagline) p.set("tagline", state.tagline);
    p.set("accent", state.accent);
    return p.toString();
  }

  /* ---------- estimate ---------- */
  function estimate() {
    var premium = state.tier === "premium";
    var lines = [];
    var oneTime = premium ? 4450 : 1950;
    lines.push({ name: premium ? "Premium Website + Booking/Ordering" : "Standard Website", amount: oneTime, monthly: false });
    if (premium) lines.push({ name: "Local SEO & Google Business Profile", amount: 0, monthly: false, bundled: true });
    else if (state.addons.seo) { oneTime += 450; lines.push({ name: "Local SEO & Google Business Profile", amount: 450, monthly: false }); }
    [["social", 650], ["lead", 550], ["ecom", 1200]].forEach(function (a) {
      if (state.addons[a[0]]) {
        oneTime += a[1];
        lines.push({ name: SERVICES.filter(function (s) { return s.id === a[0]; })[0].name, amount: a[1], monthly: false });
      }
    });
    var monthly = 0;
    if (state.addons.ai) { monthly += 749; lines.push({ name: "AI Workflow / Remote Office", amount: 749, monthly: true }); }
    if (state.care !== "none") { monthly += CARE[state.care].price; lines.push({ name: CARE[state.care].name, amount: CARE[state.care].price, monthly: true }); }
    return { lines: lines, oneTime: oneTime, deposit: oneTime / 2, monthly: monthly, premium: premium };
  }
  function scopeText(est) {
    return est.lines.map(function (l) { return l.name + (l.bundled ? " (Bundled / Included $0)" : " (" + money(l.amount) + (l.monthly ? "/mo" : "") + ")"); }).join("; ");
  }

  /* ---------- storefront trial ---------- */
  function photo(ind, n) { return "./assets/venture-studio/" + ind.dir + "-" + n + ".jpg"; }

  function renderTrial() {
    var site = $("#vs-site");
    if (!site) return;
    var ind = INDUSTRIES[state.industry];
    var name = state.businessName.trim() || "Your Business Name";
    var city = state.city.trim() || "Kerrville, TX";
    var tagline = state.tagline.trim() || ind.tagline;
    var premium = state.tier === "premium";
    site.setAttribute("data-tier", state.tier);
    site.style.setProperty("--accent", state.accent);
    site.style.setProperty("--on-accent", luminance(state.accent) > 0.5 ? "#173B2D" : "#FFFFFF");

    $("#vs-url").textContent = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".example";
    $("#vs-tier-pill").textContent = premium ? "Premium · $4,450" : "Normal (Standard) · $1,950";
    $$("[data-vs-name]").forEach(function (el) { el.textContent = name; });
    $$("[data-vs-city]").forEach(function (el) { el.textContent = city; });
    $("[data-vs-tagline]").textContent = tagline;
    $("[data-vs-industry]").textContent = ind.label;
    $("[data-vs-kicker]").textContent = premium ? ind.label + " · " + city : city;

    var hero = $("#vs-hero-img");
    var heroSrc = photo(ind, 1);
    if (hero.getAttribute("src") !== heroSrc) { hero.setAttribute("src", heroSrc); }
    hero.setAttribute("alt", ind.heroAlt + " (stock photo illustrating a " + ind.label + " website)");

    var grid = $("#vs-services");
    grid.innerHTML = ind.services.map(function (s) {
      return '<article class="vs-svc"><img src="' + photo(ind, s[2]) + '" alt="' + esc(s[0]) + ' illustration" width="400" height="300" loading="lazy"><div><strong>' + esc(s[0]) + '</strong><p>' + esc(s[1]) + '</p><span class="vs-svc-cta">' + (state.industry === "restaurant" || state.industry === "retail" ? "Order now" : "Book now") + ' →</span></div></article>';
    }).join("");

    $("#vs-hours").innerHTML = ind.hours.map(function (h) { return "<dt>" + esc(h[0]) + "</dt><dd>" + esc(h[1]) + "</dd>"; }).join("");
    $("[data-vs-booking-label]").textContent = ind.bookingLabel;
    $("#vs-slots").innerHTML = ind.slots.map(function (s, i) { return '<button type="button" class="vs-slot" aria-pressed="' + (i === 0 ? "true" : "false") + '">' + esc(s) + "</button>"; }).join("");
    $("#vs-booking-status").textContent = "";
    $("#vs-packages").innerHTML = ind.packages.map(function (p) { return "<dt>" + esc(p[0]) + "</dt><dd>" + esc(p[1]) + "</dd>"; }).join("");
    $("#vs-quote-status").textContent = "";

    $$(".vs-toggle [data-tier]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-tier") === state.tier ? "true" : "false"); });
  }

  function bindTrial() {
    var form = $("#vs-trial-controls");
    if (!form) return;
    var nameI = $("#vs-in-name"), cityI = $("#vs-in-city"), indS = $("#vs-in-industry"), tagI = $("#vs-in-tagline"), colorI = $("#vs-in-accent");
    nameI.value = state.businessName === "Your Business Name" ? "" : state.businessName;
    cityI.value = state.city;
    indS.value = state.industry;
    tagI.value = state.tagline;
    colorI.value = state.accent;
    function sync() {
      state.businessName = nameI.value.trim() || "Your Business Name";
      state.city = cityI.value.trim() || "Kerrville, TX";
      state.industry = INDUSTRIES[indS.value] ? indS.value : "restaurant";
      state.tagline = tagI.value;
      renderTrial();
      save();
      updateHandoffLinks();
    }
    [nameI, cityI, tagI].forEach(function (el) { el.addEventListener("input", sync); });
    indS.addEventListener("change", sync);
    colorI.addEventListener("input", function () { setAccent(colorI.value); });
    $$(".vs-swatch").forEach(function (b) {
      b.addEventListener("click", function () { setAccent(b.getAttribute("data-color")); });
    });
    $$(".vs-toggle [data-tier]").forEach(function (b) {
      b.addEventListener("click", function () { setTier(b.getAttribute("data-tier")); });
    });
    var site = $("#vs-site");
    site.addEventListener("click", function (e) {
      var slot = e.target.closest(".vs-slot");
      if (slot) {
        $$(".vs-slot", site).forEach(function (s) { s.setAttribute("aria-pressed", "false"); });
        slot.setAttribute("aria-pressed", "true");
        return;
      }
      var bk = e.target.closest("[data-vs-book]");
      if (bk) {
        var sel = $(".vs-slot[aria-pressed=true]", site);
        $("#vs-booking-status").textContent = "Sample storefront view — " + (sel ? sel.textContent : "your selected time") + " would be confirmed by text and email on your live site. Live booking is wired during your build.";
        return;
      }
      var qt = e.target.closest("[data-vs-quote]");
      if (qt) {
        $("#vs-quote-status").textContent = "Sample storefront view — live booking/quote forms are wired during your build.";
        return;
      }
      var a = e.target.closest("a");
      if (a && a.getAttribute("href") === "#") e.preventDefault();
    });
    form.addEventListener("submit", function (e) { e.preventDefault(); });
  }
  function setAccent(c) {
    if (!/^#[0-9a-f]{6}$/i.test(c)) return;
    state.accent = c;
    var colorI = $("#vs-in-accent");
    if (colorI) colorI.value = c;
    $$(".vs-swatch").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-color").toLowerCase() === c.toLowerCase() ? "true" : "false"); });
    renderTrial();
    save();
    updateHandoffLinks();
  }

  /* ---------- configurator ---------- */
  function setTier(tier) {
    state.tier = tier === "premium" ? "premium" : "standard";
    syncConfiguratorInputs();
    renderTrial();
    renderSummary();
    save();
    updateHandoffLinks();
  }

  function syncConfiguratorInputs() {
    $$('input[name="vs-base"]').forEach(function (i) { i.checked = i.value === state.tier; });
    var seo = $('input[name="vs-addon"][value="seo"]');
    if (seo) {
      var premium = state.tier === "premium";
      seo.checked = premium ? true : state.addons.seo;
      seo.disabled = premium;
      var card = seo.closest(".vs-card");
      if (card) card.classList.toggle("is-bundled", premium);
      var tag = $("#vs-seo-bundled");
      if (tag) tag.hidden = !premium;
      var priceEl = $("#vs-seo-price");
      if (priceEl) priceEl.textContent = premium ? "Bundled / Included $0" : "+$450";
    }
    ["social", "lead", "ecom", "ai"].forEach(function (k) {
      var i = $('input[name="vs-addon"][value="' + k + '"]');
      if (i) i.checked = state.addons[k];
    });
    $$('input[name="vs-care"]').forEach(function (i) { i.checked = i.value === state.care; });
  }

  function bindConfigurator() {
    if (!$("#vs-configurator")) return;
    $$('input[name="vs-base"]').forEach(function (i) {
      i.addEventListener("change", function () { if (i.checked) setTier(i.value); });
    });
    $$('input[name="vs-addon"]').forEach(function (i) {
      i.addEventListener("change", function () { state.addons[i.value] = i.checked; renderSummary(); save(); updateHandoffLinks(); });
    });
    $$('input[name="vs-care"]').forEach(function (i) {
      i.addEventListener("change", function () { if (i.checked) { state.care = i.value; renderSummary(); save(); updateHandoffLinks(); } });
    });
  }

  function renderSummary() {
    var est = estimate();
    $$("[data-vs-summary-lines]").forEach(function (ul) {
      ul.innerHTML = est.lines.map(function (l) {
        return "<li><span>" + esc(l.name) + (l.bundled ? ' <em>(Bundled)</em>' : "") + "</span><span>" + (l.bundled ? "Included $0" : money(l.amount) + (l.monthly ? "/mo" : "")) + "</span></li>";
      }).join("");
    });
    $$("[data-vs-onetime]").forEach(function (el) { el.textContent = money(est.oneTime); });
    $$("[data-vs-deposit]").forEach(function (el) { el.textContent = money(est.deposit); });
    $$("[data-vs-monthly]").forEach(function (el) { el.textContent = money(est.monthly) + "/mo"; });
    $$("[data-vs-scope-list]").forEach(function (ul) {
      ul.innerHTML = est.lines.map(function (l) { return "<li>" + esc(l.name) + " — " + (l.bundled ? "Bundled / Included $0" : money(l.amount) + (l.monthly ? "/mo" : "")) + "</li>"; }).join("");
    });
    $$('input[name="tier"]').forEach(function (i) { i.value = scopeText(est); });
  }

  function updateHandoffLinks() {
    $$("[data-vs-handoff]").forEach(function (a) {
      var base = a.getAttribute("data-vs-handoff");
      a.setAttribute("href", base + "?" + handoffQuery() + (a.getAttribute("data-vs-hash") || ""));
    });
  }

  /* ---------- build-slot deposit buttons ---------- */
  function showDepositNotice(d) {
    var notice = $("#vs-deposit-notice");
    var est = estimate();
    if (notice) {
      var html = "<p><strong>" + esc(CHECKOUT_OFF_MESSAGE) + "</strong></p>";
      html += "<p>" + esc(d.title) + " — " + money(d.amount) + (d.base ? ". " + esc(BASE_DEPOSIT_NOTE) : ". " + esc(d.detail)) + "</p>";
      if (d.base && Math.round(est.deposit) !== d.amount) {
        html += "<p>Your estimated 50% deposit for your selected scope (" + money(est.oneTime) + " one-time): <strong>" + money(est.deposit) + "</strong>. " + esc(BASE_DEPOSIT_NOTE) + ".</p>";
      }
      notice.innerHTML = html;
      notice.hidden = false;
    }
    var form = $("form[data-vs-intake]");
    if (!form) return;
    var scrollTarget = notice || form;
    try { scrollTarget.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (err) { scrollTarget.scrollIntoView(); }
    var field = form.elements.name;
    window.setTimeout(function () {
      try { if (field && field.focus) field.focus({ preventScroll: true }); else if (notice) notice.focus({ preventScroll: true }); } catch (err) { if (field && field.focus) field.focus(); }
    }, 450);
  }

  function bindDeposits() {
    $$("[data-vs-deposit-btn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var d = DEPOSITS[btn.getAttribute("data-vs-deposit-btn")];
        if (!d) return;
        if (ONLINE_DEPOSIT_CHECKOUT) return;
        showDepositNotice(d);
      });
    });
  }

  /* ---------- pre-project intake submit (Master Leads) ---------- */
  function val(form, name) {
    var el = form.elements[name];
    if (!el) return "";
    if (el.length && !el.tagName) {
      for (var i = 0; i < el.length; i++) if (el[i].checked) return el[i].value;
      return "";
    }
    return String(el.value || "").trim();
  }
  function checkedValues(form, name) {
    return $$('input[name="' + name + '"]:checked', form).map(function (i) { return i.value; });
  }

  function buildPayload(form) {
    var est = estimate();
    var features = checkedValues(form, "desired_features");
    var notesParts = [];
    var userNotes = val(form, "project_goals");
    if (userNotes) notesParts.push("Primary project goals: " + userNotes);
    var pc = val(form, "preferred_contact");
    if (pc) notesParts.push("Preferred contact method: " + pc);
    var ind = val(form, "industry");
    if (ind) notesParts.push("Industry: " + ind);
    notesParts.push("Selected scope: " + scopeText(est));
    notesParts.push("Estimate: " + money(est.oneTime) + " one-time; 50% build deposit " + money(est.deposit) + "; monthly " + money(est.monthly) + "/mo");
    notesParts.push("Storefront trial tier: " + (state.tier === "premium" ? "Premium" : "Normal (Standard)") + "; accent " + state.accent);
    var intent = val(form, "request_intent");
    if (intent) notesParts.push("Request intent: " + intent);
    var lead = val(form, "quick_lead_id").replace(/[^A-Za-z0-9_-]/g, "");
    if (lead) notesParts.push("Quick lead ID: " + lead);
    var extra = val(form, "extra_notes");
    if (extra) notesParts.push("Notes: " + extra);
    return {
      form_type: "full_intake",
      source_page: form.getAttribute("data-source-page") || location.pathname.split("/").pop(),
      website_hp: val(form, "website_hp"),
      name: val(form, "name"),
      email: val(form, "email"),
      phone: val(form, "phone"),
      business_name: val(form, "business_name"),
      service_area: val(form, "city_state"),
      core_services: val(form, "core_services"),
      existing_web_presence: val(form, "existing_links"),
      tools_needed: features,
      timeline: val(form, "timeline"),
      pricing: val(form, "budget"),
      brand_style: val(form, "style_notes"),
      kickoff_mode: val(form, "kickoff_mode"),
      tier: "Venture Studio configurator: " + (est.premium ? "Premium Website + Booking/Ordering ($4,450)" : "Standard Website ($1,950)"),
      notes: notesParts.join("\n")
    };
  }

  function showResult(form, kind, html) {
    var old = form.parentNode.querySelector(".vs-intake-result");
    if (old) old.parentNode.removeChild(old);
    var box = document.createElement("div");
    box.className = "intake-panel vs-intake-result " + (kind === "ok" ? "intake-success" : "intake-fallback");
    box.setAttribute("role", kind === "ok" ? "status" : "alert");
    box.setAttribute("tabindex", "-1");
    box.innerHTML = html;
    form.parentNode.insertBefore(box, form.nextSibling);
    if (kind === "ok") form.hidden = true;
    box.focus();
  }

  function bindIntake() {
    $$("form[data-vs-intake]").forEach(function (form) {
      var submit = form.querySelector("[type=submit]");
      if (submit) submit.disabled = false;
      // Prefill business details from the trial view.
      var bn = form.elements.business_name, cs = form.elements.city_state, indSel = form.elements.industry;
      if (bn && !bn.value && state.businessName !== "Your Business Name") bn.value = state.businessName;
      if (cs && !cs.value && state.city) cs.value = state.city;
      if (indSel && !indSel.value) indSel.value = INDUSTRIES[state.industry].label;

      $$("[data-vs-intent]", form).forEach(function (b) {
        b.addEventListener("click", function () { form.elements.request_intent.value = b.getAttribute("data-vs-intent"); });
      });

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (typeof form.reportValidity === "function" && !form.reportValidity()) return;
        var payload = buildPayload(form);
        var override = window.__VS_INTAKE_ENDPOINT_OVERRIDE__;
        var endpoint = (typeof override === "string" && override.indexOf("https://") === 0) ? override : MASTER_INTAKE_ENDPOINT;
        if (submit) { submit.disabled = true; submit.setAttribute("aria-busy", "true"); }
        var controller = typeof AbortController === "function" ? new AbortController() : null;
        var timer = controller ? window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
        var clearTimer = function () { if (timer) { window.clearTimeout(timer); timer = null; } };
        fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload), signal: controller ? controller.signal : undefined })
          .then(function (r) { clearTimer(); return r.text(); })
          .then(function (t) { return JSON.parse(t); })
          .then(function (data) {
            if (data && data.ok === true) {
              var id = String(data.id || data.submission_id || "").replace(/[^A-Za-z0-9_-]/g, "");
              showResult(form, "ok", "<h3>Thank you. Your project intake is in.</h3><p>RVP Venture Studio will review your scope and reach out to confirm next steps.</p>" + (id ? '<p class="intake-ref">Reference ID: <strong>' + esc(id) + "</strong></p>" : ""));
            } else {
              throw new Error((data && data.message) || "not saved");
            }
          })
          .catch(function () {
            clearTimer();
            var body = Object.keys(payload).filter(function (k) { return k !== "website_hp" && payload[k] && (!Array.isArray(payload[k]) || payload[k].length); }).map(function (k) { return k + ": " + (Array.isArray(payload[k]) ? payload[k].join(", ") : payload[k]); }).join("\n");
            showResult(form, "fallback", '<h3>Please send your details by email</h3><p>We could not send this form online right now. You can email <a href="mailto:' + MAILTO + "?subject=" + encodeURIComponent("RVP Venture Studio project intake") + "&body=" + encodeURIComponent(body.slice(0, 1500)) + '">' + MAILTO + '</a> or call <a href="tel:+12104525413">(210) 452-5413</a>.</p>');
          })
          .then(function () { if (submit) { submit.disabled = false; submit.removeAttribute("aria-busy"); } });
      });
    });
  }

  function init() {
    load();
    bindTrial();
    bindConfigurator();
    syncConfiguratorInputs();
    renderTrial();
    renderSummary();
    updateHandoffLinks();
    bindDeposits();
    bindIntake();
    var hb = $("#vs-handoff-banner");
    var stored = null;
    try { stored = sessionStorage.getItem(STORE_KEY); } catch (e) { stored = null; }
    if (hb && (location.search.indexOf("tier=") !== -1 || stored)) hb.hidden = false;
    window.__VS_STATE__ = state;
    window.__VS_ESTIMATE__ = estimate;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
