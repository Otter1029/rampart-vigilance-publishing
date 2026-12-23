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
    .launch { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 56px; height: 56px; border: 0; border-radius: 999px; background: #1e4636; color: #fff; font: 600 14px/1 sans-serif; cursor: pointer; }\
    .panel { position: fixed; right: 16px; bottom: 84px; z-index: 2147483000; width: min(380px, calc(100vw - 24px)); height: min(580px, calc(100dvh - 110px)); background: #fffdf8; color: #1c1915; border: 1px solid #e2d8c8; border-radius: 16px; display: none; flex-direction: column; font: 14px/1.4 sans-serif; overflow: hidden; }\
    .panel.open { display: flex; }\
    header { background: #1e4636; color: #fff; padding: 12px; display: flex; justify-content: space-between; }\
    .log { flex: 1; overflow: auto; padding: 12px; }\
    .chips, form { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px; }\
    button, input { font: inherit; }\
    .chips button, form button { min-height: 44px; border-radius: 999px; border: 1px solid #e2d8c8; background: #fff; padding: 8px 10px; cursor: pointer; }\
    .card { border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; margin: 6px 0; }\
    input { flex: 1; min-height: 44px; border: 1px solid #e2d8c8; border-radius: 10px; padding: 8px; }\
  </style>\
  <button class="launch" type="button" aria-label="Ask the bookstore">Ask</button>\
  <section class="panel" role="dialog" aria-label="Bookstore chat">\
    <header><strong class="name">Bookstore</strong><button type="button" class="close" aria-label="Close chat">×</button></header>\
    <div class="log" aria-live="polite"></div>\
    <div class="chips"></div>\
    <form><input name="q" maxlength="500" placeholder="Ask about a book, hours, or a hold" /><button type="submit">Send</button></form>\
  </section>';

  var panel = root.querySelector(".panel");
  var log = root.querySelector(".log");
  var chips = root.querySelector(".chips");
  var session = null;
  var headers = { "content-type": "application/json", "x-cypressbound-public-key": key };

  function say(text) {
    var p = document.createElement("p");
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
      if (answer.needContact || answer.escalate) {
        var note = document.createElement("button");
        note.type = "button";
        note.textContent = "Send to the counter";
        note.onclick = function () {
          var name = prompt("Your name") || "";
          var contact = prompt("Phone or email") || "";
          api("/api/public/" + encodeURIComponent(slug) + "/chat/sessions/" + session.session_id + "/escalate", {
            category: "GENERAL",
            contact_name: name,
            email: contact.indexOf("@") >= 0 ? contact : "",
            phone: contact.indexOf("@") >= 0 ? "" : contact,
            preferred_contact: contact.indexOf("@") >= 0 ? "EMAIL" : "CALL",
            message: text
          }).then(function (result) { say(result.message || "Sent to the counter."); });
        };
        log.appendChild(note);
      }
    });
  }

  root.querySelector(".launch").onclick = function () {
    panel.classList.add("open");
    if (!session) boot().catch(function () { say("Chat is unavailable right now."); });
  };
  root.querySelector(".close").onclick = function () { panel.classList.remove("open"); };
  root.querySelector("form").onsubmit = function (event) {
    event.preventDefault();
    var input = root.querySelector("input[name=q]");
    var text = input.value.trim();
    if (!text) return;
    input.value = "";
    send(text);
  };
})();
/* © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. */
