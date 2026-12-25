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
    a.account { display: inline-block; background: #173B2D; color: #fff; border-radius: 999px; padding: 10px 14px; text-decoration: none; }\
    form { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }\
    input { flex: 1; min-height: 44px; border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; }\
    button { min-height: 44px; border: 0; border-radius: 999px; background: #173B2D; color: #fff; padding: 8px 14px; cursor: pointer; }\
    .muted { color: #6d6458; font-size: 13px; }\
    .pills { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }\
    .pills a { color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 13px sans-serif; }\
    .logo { max-width: 160px; max-height: 48px; object-fit: contain; display: block; margin-bottom: 8px; }\
    .powered { display: inline-block; margin-top: 10px; color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 12px sans-serif; }\
  </style>\
  <section class='card'>\
    <img class='logo' alt='' hidden />\
    <h2>Customer account</h2>\
    <p class='muted'>Sign in to see store credit, holds, and shelf picks.</p>\
    <a class='account' target='_blank' rel='noopener noreferrer'>Open customer portal</a>\
    <form><input name='email' type='email' maxlength='120' placeholder='Email for the newsletter' /><button type='submit'>Join the newsletter</button></form>\
    <p class='notice muted'></p>\
    <div class='pills'></div>\
    <p class='foot muted'></p>\
    <a class='powered' hidden>Powered by CypressBound</a>\
  </section>";

  var headers = { "content-type": "application/json", "x-cypressbound-public-key": key, "x-cypressbound-embed-origin": location.origin };

  fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/portal", { headers: headers })
    .then(function (res) { return res.json(); })
    .then(function (data) {
      root.querySelector("h2").textContent = (data.storeName || "Bookstore") + " account";
      var link = root.querySelector("a.account");
      link.href = data.accountUrl || (origin + "/s/" + encodeURIComponent(slug) + "/account");
      root.querySelector(".foot").textContent = [data.address, data.email].filter(Boolean).join(" · ");
      var pills = root.querySelector(".pills");
      (data.channels || []).forEach(function (channel) {
        var a = document.createElement("a");
        a.href = channel.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = channel.label;
        pills.appendChild(a);
      });
    });

  root.querySelector("form").onsubmit = function (event) {
    event.preventDefault();
    var email = root.querySelector("input[name=email]").value.trim();
    fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/portal", {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ email: email })
    }).then(function (res) { return res.json(); }).then(function (data) {
      root.querySelector(".notice").textContent = data.ok ? "You are on the newsletter list." : (data.error || "Could not save that email.");
    });
  };

  fetch(origin + "/api/v1/public/" + encodeURIComponent(slug) + "/widgets/config", { headers: headers })
    .then(function (res) { return res.json(); })
    .then(function (brand) {
      if (!brand || !brand.primary) return;
      var style = root.querySelector("style");
      style.textContent += ":host{color:" + brand.ink + "} .card{background:" + brand.surface + "} h2,.pills a,.powered{color:" + brand.primary + "} a.account,button{background:" + brand.primary + ";color:" + (brand.buttonText || "#fff") + "} .pills a,.powered{border-color:" + brand.accent + "}";
      if (brand.displayName) root.querySelector("h2").textContent = brand.displayName + " account";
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
    })
    .catch(function () { /* Keep default colors if branding is unavailable. */ });
})();
/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
