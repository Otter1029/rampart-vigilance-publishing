/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var slug = script.getAttribute("data-store-slug") || "";
  var key = script.getAttribute("data-public-key") || "";
  var origin = new URL(script.src).origin;
  var host = document.createElement("div");
  host.setAttribute("data-rvp-chat", "1");
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<style>\
    :host { all: initial; }\
    .launch { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 56px; height: 56px; border: 0; border-radius: 999px; background: #173B2D; color: #fff; font: 600 14px/1 sans-serif; cursor: pointer; }\
    .panel { position: fixed; right: 16px; top: 12px; bottom: 84px; z-index: 2147483000; width: min(380px, calc(100vw - 24px)); height: auto; background: #F6F2E8; color: #1c1915; border: 1px solid #e2d8c8; border-radius: 16px; display: none; flex-direction: column; font: 14px/1.4 sans-serif; overflow: hidden; }\
    .panel.open { display: flex; }\
    header { background: #173B2D; color: #fff; padding: 12px; display: flex; justify-content: space-between; border-bottom: 1px solid #C59B27; }\
    .bubble { background: #fff; border: 1px solid #e2d8c8; border-radius: 12px; padding: 8px 10px; margin: 6px 0; }\
    .handoff button[type=submit] { background: #173B2D; color: #fff; border-color: #173B2D; }\
    .powered { display: block; color: #C59B27; font-size: 12px; text-align: center; padding: 6px; text-decoration: none; }\
    .pills { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 8px 6px; }\
    .pills a { color: #173B2D; border: 1px solid #C59B27; border-radius: 999px; padding: 2px 8px; text-decoration: none; font-size: 12px; }\
    .log { flex: 1; overflow: auto; padding: 12px; }\
    .chips, form { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px; }\
    button, input { font: inherit; }\
    .chips button, form button { min-height: 44px; border-radius: 999px; border: 1px solid #e2d8c8; background: #fff; padding: 8px 10px; cursor: pointer; }\
    .card { border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; margin: 6px 0; }\
    .handoff { display: grid; gap: 6px; margin: 8px 0; }\
    .handoff label { display: grid; gap: 4px; font-size: 13px; }\
    .handoff input, .handoff select { min-height: 36px; }\
    .chips[hidden] { display: none; }\
    input, select { flex: 1; min-height: 44px; border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; }\
  </style>\
  <button class="launch" type="button" aria-label="Ask the bookstore">Ask</button>\
  <section class="panel" role="dialog" aria-label="Bookstore chat">\
    <header><strong class="name">Bookstore</strong><button type="button" class="close" aria-label="Close chat">×</button></header>\
    <div class="log" aria-live="polite"></div>\
    <div class="chips"></div>\
    <form><input name="q" maxlength="500" placeholder="Ask about a book, hours, or a hold" /><button type="submit">Send</button></form>\
    <div class="pills"></div>\
    <a class="powered" href="https://cypressbound.com" target="_blank" rel="noopener noreferrer">Powered by CypressBound</a>\
  </section>';

  var panel = root.querySelector(".panel");
  var log = root.querySelector(".log");
  var chips = root.querySelector(".chips");
  var session = null;
  var headers = { "content-type": "application/json", "x-cypressbound-public-key": key, "x-cypressbound-embed-origin": location.origin };

  function say(text) {
    var p = document.createElement("p");
    p.className = "bubble";
    p.textContent = text;
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
  }

  function api(path, body) {
    return fetch(origin + path, { method: body ? "POST" : "GET", headers: session ? Object.assign({}, headers, { "x-chat-session": session.session_token }) : headers, body: body ? JSON.stringify(body) : undefined }).then(function (res) { return res.json(); });
  }

  function boot() {
    return api("/api/public/" + encodeURIComponent(slug) + "/chat/config").then(function (config) {
      root.querySelector(".name").textContent = config.storeName || "Bookstore";
      say(config.welcome || "How can the counter help?");
      ["Find a book", "Hours", "Trade-in policy", "Loyalty and fundraiser", "Talk to staff"].forEach(function (label) {
        var button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.onclick = function () { send(label); };
        chips.appendChild(button);
      });
      fetch(origin + "/api/public/" + encodeURIComponent(slug) + "/embed/channels", { headers: headers }).then(function (res) { return res.json(); }).then(function (data) {
        var pills = root.querySelector(".pills");
        (data.channels || []).forEach(function (channel) {
          var a = document.createElement("a");
          a.href = channel.url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = channel.label;
          pills.appendChild(a);
        });
      }).catch(function () { /* Keep chat usable if channel pills cannot load. */ });
      return api("/api/public/" + encodeURIComponent(slug) + "/chat/sessions", {});
    }).then(function (opened) { session = opened; });
  }

  function send(text) {
    if (!session) return;
    say("You: " + text);
    api("/api/public/" + encodeURIComponent(slug) + "/chat/sessions/" + session.session_id + "/messages", { text: text }).then(function (answer) {
      say(answer.reply || "The counter will follow up.");
      (answer.cards || []).forEach(function (card) {
        var box = document.createElement("div");
        box.className = "card";
        box.textContent = card.title + (card.author ? " · " + card.author : "") + " · " + (card.availability === "ON_SHELF" ? "In stock" : "Ask staff");
        log.appendChild(box);
      });
      if (answer.needContact || answer.escalate) showHandoff(text);
    });
  }

  function showHandoff(message) {
    if (root.querySelector(".handoff")) return;
    chips.hidden = true;
    var form = document.createElement("form");
    form.className = "handoff";
    form.innerHTML = '<label>Your name<input name="contact_name" required maxlength="80" /></label>\
      <label>Phone or email<input name="contact" required maxlength="120" /></label>\
      <label>Request<select name="category"><option value="SPECIAL_ORDER">Special order</option><option value="USED_WISH_LIST">Used wish list</option></select></label>\
      <label>Title or ISBN<input name="title" required maxlength="160" /></label>\
      <button type="submit">Send to the counter</button>';
    form.onsubmit = function (event) {
      event.preventDefault();
      var name = form.contact_name.value.trim();
      var contact = form.contact.value.trim();
      var title = form.title.value.trim();
      var category = form.category.value === "USED_WISH_LIST" ? "USED_WISH_LIST" : "SPECIAL_ORDER";
      if (!name || !contact || !title) return;
      var button = form.querySelector("button");
      button.disabled = true;
      api("/api/public/" + encodeURIComponent(slug) + "/chat/sessions/" + session.session_id + "/escalate", {
        category: category,
        contact_name: name,
        email: contact.indexOf("@") >= 0 ? contact : "",
        phone: contact.indexOf("@") >= 0 ? "" : contact,
        preferred_contact: contact.indexOf("@") >= 0 ? "EMAIL" : "CALL",
        title: title,
        message: message
      }).then(function (result) {
        say(result.message || result.error || "Sent to the counter.");
        form.remove();
        chips.hidden = false;
      }).catch(function () {
        button.disabled = false;
        say("The counter could not take that request yet.");
      });
    };
    log.appendChild(form);
    form.scrollIntoView({ block: "nearest" });
  }

  fetch(origin + "/api/v1/public/" + encodeURIComponent(slug) + "/widgets/config", { headers: headers })
    .then(function (res) { return res.json(); })
    .then(function (brand) {
      if (!brand || !brand.primary) return;
      var style = root.querySelector("style");
      style.textContent += ".launch,header,.handoff button[type=submit]{background:" + brand.primary + ";color:" + (brand.buttonText || "#fff") + "} .panel{background:" + brand.surface + ";color:" + brand.ink + "} header{border-bottom-color:" + brand.accent + "} .powered,.pills a{color:" + brand.accent + "}";
      var powered = root.querySelector(".powered");
      if (brand.showPoweredBy) {
        powered.href = brand.poweredByUrl;
        powered.hidden = false;
      } else {
        powered.hidden = true;
      }
      if (brand.displayName) root.querySelector(".name").textContent = brand.displayName;
    })
    .catch(function () { /* Keep default chat colors if branding is unavailable. */ });

  root.querySelector(".launch").onclick = function () {
    panel.classList.add("open");
    if (!session) boot().catch(function () { say("Chat is unavailable right now."); });
  };
  root.querySelector(".close").onclick = function () { panel.classList.remove("open"); };
  root.querySelector("section.panel > form").onsubmit = function (event) {
    event.preventDefault();
    var input = root.querySelector("input[name=q]");
    var text = input.value.trim();
    if (!text) return;
    input.value = "";
    send(text);
  };
})();
/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
