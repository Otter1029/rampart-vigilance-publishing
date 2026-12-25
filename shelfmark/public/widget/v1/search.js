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
    h2 { margin: 0 0 8px; color: #173B2D; font-size: 1.15rem; }\
    form, .row { display: flex; gap: 8px; flex-wrap: wrap; }\
    input { flex: 1; min-height: 44px; border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; }\
    button { min-height: 44px; border: 0; border-radius: 999px; background: #173B2D; color: #fff; padding: 8px 14px; cursor: pointer; }\
    .hit { background: #fff; border: 1px solid #e2d8c8; border-radius: 12px; padding: 10px; margin-top: 8px; }\
    .muted { color: #6d6458; font-size: 13px; }\
    .pills { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }\
    .pills a, .partner a { color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 13px sans-serif; }\
    .partner { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }\
    .hold { display: grid; gap: 6px; margin-top: 8px; }\
    .logo { max-width: 160px; max-height: 48px; object-fit: contain; display: block; margin-bottom: 8px; }\
    .powered { display: inline-block; margin-top: 10px; color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 4px 10px; text-decoration: none; font: 12px sans-serif; }\
  </style>\
  <section class='card'>\
    <img class='logo' alt='' hidden />\
    <h2>Find a book on the shelf</h2>\
    <form><input name='q' maxlength='120' placeholder='Title, author, or ISBN' /><button type='submit'>Search</button></form>\
    <div class='results'></div>\
    <div class='pills'></div>\
    <a class='powered' hidden>Powered by CypressBound</a>\
  </section>";

  var headers = { "content-type": "application/json", "x-cypressbound-public-key": key, "x-cypressbound-embed-origin": location.origin };
  var results = root.querySelector(".results");
  var pills = root.querySelector(".pills");

  function money(cents) {
    return cents == null ? "" : " · " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  }

  function paintPills(channels) {
    pills.innerHTML = "";
    (channels || []).forEach(function (channel) {
      var a = document.createElement("a");
      a.href = channel.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = channel.label;
      pills.appendChild(a);
    });
  }

  function partnerButtons(data) {
    var box = document.createElement("div");
    box.className = "partner";
    if (data.bookshopOrgUrl) {
      var shop = document.createElement("a");
      shop.href = data.bookshopOrgUrl;
      shop.target = "_blank";
      shop.rel = "noopener noreferrer";
      shop.textContent = "Order online via Bookshop.org";
      box.appendChild(shop);
    }
    if (data.libroFmUrl) {
      var listen = document.createElement("a");
      listen.href = data.libroFmUrl;
      listen.target = "_blank";
      listen.rel = "noopener noreferrer";
      listen.textContent = "Listen via Libro.fm";
      box.appendChild(listen);
    }
    return box;
  }

  function holdForm(hit) {
    var box = document.createElement("form");
    box.className = "hold";
    box.innerHTML = "<input name='contact_name' maxlength='80' placeholder='Your name' required />\
      <input name='email' type='email' maxlength='120' placeholder='Email' required />\
      <button type='submit'>Request Hold</button>";
    box.onsubmit = function (event) {
      event.preventDefault();
      fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/holds", {
        method: "POST",
        headers: headers,
        body: JSON.stringify({
          catalog_item_id: hit.catalogItemId,
          contact_name: box.contact_name.value.trim(),
          email: box.email.value.trim()
        })
      }).then(function (res) { return res.json(); }).then(function (data) {
        box.replaceWith(document.createTextNode(data.request_id ? "Hold requested: " + data.request_id : (data.error || "The counter will follow up.")));
      });
    };
    return box;
  }

  root.querySelector("form").onsubmit = function (event) {
    event.preventDefault();
    var q = root.querySelector("input[name=q]").value.trim();
    if (!q) return;
    fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/search?q=" + encodeURIComponent(q), { headers: headers })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        results.innerHTML = "";
        paintPills(data.channels);
        (data.results || []).forEach(function (hit) {
          var row = document.createElement("div");
          row.className = "hit";
          row.innerHTML = "<strong></strong><div class='muted'></div>";
          row.querySelector("strong").textContent = hit.title;
          row.querySelector(".muted").textContent = (hit.author || "Author unknown") + " · In stock" + money(hit.priceCents);
          row.appendChild(holdForm(hit));
          results.appendChild(row);
        });
        (data.outOfStock || []).forEach(function (hit) {
          var row = document.createElement("div");
          row.className = "hit";
          row.innerHTML = "<strong></strong><div class='muted'></div>";
          row.querySelector("strong").textContent = hit.title;
          row.querySelector(".muted").textContent = (hit.author || "Author unknown") + " · Not on the shelf right now";
          row.appendChild(partnerButtons(data));
          results.appendChild(row);
        });
        if (!(data.results || []).length && !(data.outOfStock || []).length) {
          results.textContent = data.error || "No in-stock match. Ask the counter.";
          results.appendChild(partnerButtons(data));
        }
      });
  };

  fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/search", { headers: headers })
    .then(function (res) { return res.json(); })
    .then(function (data) { paintPills(data.channels); })
    .catch(function () { /* Footer pills stay empty if the widget key is missing. */ });

  fetch(origin + "/api/v1/public/" + encodeURIComponent(slug) + "/widgets/config", { headers: headers })
    .then(function (res) { return res.json(); })
    .then(function (brand) {
      if (!brand || !brand.primary) return;
      var style = root.querySelector("style");
      style.textContent += ":host{color:" + brand.ink + "} .card{background:" + brand.surface + "} h2,.pills a,.powered{color:" + brand.primary + "} button{background:" + brand.primary + ";color:" + (brand.buttonText || "#fff") + "} .pills a,.powered{border-color:" + brand.accent + "}";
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
    .catch(function () { /* Keep default Cypress colors if branding is unavailable. */ });
})();
/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
