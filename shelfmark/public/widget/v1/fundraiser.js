/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var slug = script.getAttribute("data-store-slug") || "";
  var key = script.getAttribute("data-public-key") || "";
  var targetId = script.getAttribute("data-target") || "";
  var origin = new URL(script.src).origin;
  var host = targetId ? document.getElementById(targetId) : null;
  if (!host) {
    host = document.createElement("div");
    document.body.appendChild(host);
  }
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<style>\
    :host { all: initial; display: block; font: 15px/1.45 Georgia, serif; color: #1c1915; }\
    .card { background: #F6F2E8; border: 1px solid #e2d8c8; border-radius: 16px; padding: 14px; }\
    h2 { margin: 0 0 8px; color: #173B2D; }\
    .bar { height: 14px; background: #efe7d8; border-radius: 999px; overflow: hidden; margin: 8px 0; }\
    .bar span { display: block; height: 100%; background: #173B2D; }\
    .muted { color: #6d6458; }\
    .pills { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }\
    .pills a { color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 13px sans-serif; }\
    .logo { max-width: 160px; max-height: 48px; object-fit: contain; display: block; margin-bottom: 8px; }\
    .powered { display: inline-block; margin-top: 10px; color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 12px sans-serif; }\
  </style>\
  <section class='card'><img class='logo' alt='' hidden /><h2>Community fundraiser</h2><p class='status muted'>Loading progress…</p><div class='bar'><span></span></div><p class='note muted'></p><div class='pills'></div><a class='powered' hidden>Powered by CypressBound</a></section>";

  fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/fundraiser", {
    headers: { "x-cypressbound-public-key": key, "x-cypressbound-embed-origin": location.origin }
  }).then(function (res) { return res.json(); }).then(function (data) {
    var fund = data.fundraiser;
    var raised = fund ? fund.raisedCents : 0;
    var goal = fund ? fund.goalCents : 1;
    var pct = Math.max(0, Math.min(100, Math.round((raised / goal) * 100)));
    root.querySelector("h2").textContent = fund ? fund.title : "Community fundraiser";
    root.querySelector(".status").textContent = fund
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(raised / 100) + " raised of " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(goal / 100)
      : (data.error || "No active campaign.");
    root.querySelector(".bar span").style.width = pct + "%";
    root.querySelector(".note").textContent = data.coffeeNote || "The coffee bar is not open yet.";
    var pills = root.querySelector(".pills");
    (data.channels || []).forEach(function (channel) {
      var a = document.createElement("a");
      a.href = channel.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = channel.label;
      pills.appendChild(a);
    });
  }).catch(function () {
    root.querySelector(".status").textContent = "Fundraiser progress is unavailable right now.";
  });

  fetch(origin + "/api/v1/public/" + encodeURIComponent(slug) + "/widgets/config", {
    headers: { "x-cypressbound-public-key": key, "x-cypressbound-embed-origin": location.origin }
  }).then(function (res) { return res.json(); }).then(function (brand) {
    if (!brand || !brand.primary) return;
    var style = root.querySelector("style");
    style.textContent += ":host{color:" + brand.ink + "} .card{background:" + brand.surface + "} h2,.pills a,.powered{color:" + brand.primary + "} .bar span{background:" + brand.primary + "} .pills a,.powered{border-color:" + brand.accent + "}";
    if (brand.logoUrl) {
      var logo = root.querySelector(".logo");
      logo.src = brand.logoUrl;
      logo.hidden = false;
    }
    if (brand.showPoweredBy) {
      var pill = root.querySelector(".powered");
      pill.href = brand.poweredByUrl;
      pill.target = "_blank";
      pill.rel = "noopener noreferrer";
      pill.hidden = false;
    }
  }).catch(function () { /* Keep default colors if branding is unavailable. */ });
})();
/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
