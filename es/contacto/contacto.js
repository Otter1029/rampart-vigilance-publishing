/* Spanish contact page (/es/contacto/) — Entity 1 Master Intake only.
 * Modes map to existing Entity 1 form_type routes:
 *   Contacto General            -> rvp_publishing           ("RVP Publishing & Media")
 *   Consulta de Autores         -> rvp_publishing_inquiry   ("RVP_Publishing_Inquiries")
 *   Consulta de Venture Studio  -> quick_lead               ("RVP Venture Studio")
 */
(function () {
  "use strict";
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";
  var MAILTO = "info@rampartvigilancepublishing.com";
  var OK_MSG = "¡Gracias por escribirnos! Recibimos su consulta correctamente. Un miembro del equipo de Rampart Vigilance Publishing LLC se pondrá en contacto con usted muy pronto.";
  var ERR_MSG = "No pudimos enviar su mensaje en este momento. Por favor, inténtelo de nuevo en unos minutos o comuníquese directamente con nosotros al (210) 452-5413 o por correo electrónico a info@rampartvigilancepublishing.com.";
  var LABELS = { general: "Enviar mensaje", author: "Enviar consulta de autor", venture: "Solicitar conversación con Venture Studio" };

  var form = document.getElementById("es-contact-form");
  if (!form) return;
  var mode = document.getElementById("es-mode");
  var btn = document.getElementById("es-submit");
  var status = document.getElementById("es-status");

  function val(name) {
    var el = form.querySelector('[name="' + name + '"]');
    return el ? String(el.value || "").trim() : "";
  }
  function applyMode() {
    var m = mode.value;
    Array.prototype.forEach.call(form.querySelectorAll(".es-mode"), function (n) {
      var on = n.getAttribute("data-mode") === m;
      n.hidden = !on;
      Array.prototype.forEach.call(n.querySelectorAll("input,select,textarea"), function (f) { f.disabled = !on; });
    });
    btn.textContent = LABELS[m] || LABELS.general;
  }
  mode.addEventListener("change", applyMode);
  applyMode();
  try {
    var q = new URLSearchParams(window.location.search).get("modo");
    if (q && LABELS[q]) { mode.value = q; applyMode(); }
  } catch (e) {}

  function show(text, isError, mailtoBody) {
    status.hidden = false;
    status.classList.toggle("is-error", !!isError);
    status.setAttribute("role", isError ? "alert" : "status");
    status.textContent = text;
    if (isError) {
      status.appendChild(document.createTextNode(" "));
      var a = document.createElement("a");
      a.href = "mailto:" + MAILTO + (mailtoBody ? "?subject=" + encodeURIComponent("Consulta en español") + "&body=" + encodeURIComponent(mailtoBody) : "");
      a.textContent = MAILTO;
      status.appendChild(a);
    }
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var m = mode.value;
    var name = val("name"), email = val("email");
    if (!name) { show("Por favor, escriba su nombre completo.", true); document.getElementById("es-name").focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { show("Por favor, escriba un correo electrónico válido.", true); document.getElementById("es-email").focus(); return; }
    var detailId = m === "author" ? "es-pitch" : (m === "venture" ? "es-goals" : "es-msg");
    var detailName = m === "author" ? "pitch" : (m === "venture" ? "goals" : "message");
    if (!val(detailName)) { show("Por favor, complete el campo de detalles de su consulta.", true); document.getElementById(detailId).focus(); return; }
    if (!document.getElementById("es-consent").checked) { show("Por favor, marque la casilla de autorización para continuar.", true); document.getElementById("es-consent").focus(); return; }
    if (val("website_hp")) return;

    var payload;
    if (m === "author") {
      var titleGenre = [val("book_title"), val("genre")].filter(Boolean).join(" · ");
      payload = {
        form_type: "rvp_publishing_inquiry",
        author_name: name, name: name, email: email, phone: val("phone"),
        inquiry_type: "Consulta de Autores (español)",
        manuscript_title_genre: titleGenre,
        word_count_status: val("manuscript_status"),
        pitch_notes: val("pitch") + "\n[Idioma: español · Consentimiento de contacto: sí]",
        source_site: "rampartvigilancepublishing.com",
        source_page: "es/contacto/#formulario-contacto",
        website_hp: ""
      };
    } else if (m === "venture") {
      payload = {
        form_type: "quick_lead",
        name: name, email: email, phone: val("phone"),
        business_trade: val("business"),
        track_interest: val("service"),
        notes: [val("goals"), val("website") ? "Sitio web actual: " + val("website") : "", val("timeline") ? "Plazo estimado: " + val("timeline") : "", "[Idioma: español · Consentimiento de contacto: sí]"].filter(Boolean).join("\n"),
        source_page: "es/contacto/#formulario-contacto",
        website_hp: ""
      };
    } else {
      payload = {
        form_type: "rvp_publishing",
        name: name, email: email, phone: val("phone"),
        inquiry_type: "Contacto General (español): " + val("topic"),
        message: val("message") + "\n[Idioma: español · Consentimiento de contacto: sí]",
        source_page: "es/contacto/#formulario-contacto",
        website_hp: ""
      };
    }
    var mailBody = "Nombre: " + name + "\nCorreo: " + email + "\nTeléfono: " + val("phone");

    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    show("Enviando su consulta…", false);
    var controller = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 20000);
    var opts = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) };
    if (controller) opts.signal = controller.signal;
    fetch(ENDPOINT, opts).then(function (r) { return r.json(); }).then(function (res) {
      clearTimeout(timer);
      btn.disabled = false; btn.removeAttribute("aria-busy");
      if (res && res.ok === true) { form.reset(); applyMode(); show(OK_MSG, false); }
      else { show(ERR_MSG, true, mailBody); }
    }).catch(function () {
      clearTimeout(timer);
      btn.disabled = false; btn.removeAttribute("aria-busy");
      show(ERR_MSG, true, mailBody);
    });
  });
})();
