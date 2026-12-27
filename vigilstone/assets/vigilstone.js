(function () {
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("preview-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close preview sections menu" : "Open preview sections menu");
    });
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Open preview sections menu");
      });
    });
  }

  var brand = document.querySelector(".brand");
  if (brand) {
    brand.addEventListener("click", function (event) {
      event.preventDefault();
      if (history.replaceState) history.replaceState(null, "", "#top");
      else location.hash = "top";
      window.scrollTo(0, 0);
    });
  }

  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function selectTab(tab) {
    tabs.forEach(function (item) {
      var selected = item === tab;
      item.setAttribute("aria-selected", selected ? "true" : "false");
      item.tabIndex = selected ? 0 : -1;
      var panel = document.getElementById(item.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
    });
  }
  tabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () { selectTab(tab); });
    tab.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      var next = event.key === "ArrowRight" ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
      tabs[next].focus();
      selectTab(tabs[next]);
    });
  });

  var ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";
  var form = document.getElementById("waitlist-form");
  var statusBox = document.getElementById("form-status");
  if (!form) return;

  function showStatus(message, isError) {
    statusBox.hidden = false;
    statusBox.textContent = message;
    statusBox.classList.toggle("error", !!isError);
  }

  function value(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || "").trim() : "";
  }

  function setFieldError(id, message) {
    var field = document.getElementById(id);
    var err = document.getElementById("err-" + id);
    if (!field || !err) return;
    if (message) {
      field.setAttribute("aria-invalid", "true");
      err.hidden = false;
      err.textContent = message;
    } else {
      field.removeAttribute("aria-invalid");
      err.hidden = true;
      err.textContent = "";
    }
  }

  function validate() {
    var problems = [];
    var firstInvalid = null;
    function fail(id, message) {
      problems.push(message);
      setFieldError(id, message);
      if (!firstInvalid) firstInvalid = document.getElementById(id);
    }
    ["organization_name", "contact_name", "email", "organization_type", "notes"].forEach(function (id) {
      setFieldError(id, "");
    });
    if (!value("organization_name")) fail("organization_name", "Enter your organization or team name.");
    if (!value("contact_name")) fail("contact_name", "Enter your contact name.");
    var email = value("email");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("email", "Enter a valid email address.");
    if (!value("organization_type")) fail("organization_type", "Select an organization type.");
    if (value("notes").length > 4000) {
      var details = document.querySelector(".optional-fields");
      if (details) details.open = true;
      fail("notes", "Notes must be 4,000 characters or fewer.");
    }
    if (firstInvalid) firstInvalid.focus();
    return problems;
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var problems = validate();
    if (problems.length) {
      showStatus(problems.join(" "), true);
      return;
    }
    var button = form.querySelector('button[type="submit"]');
    var buttonLabel = button ? button.textContent : "";
    if (button) {
      button.disabled = true;
      button.textContent = "Sending…";
    }
    showStatus("Sending your waitlist request…", false);

    var payload = {
      form_type: "vigilstone_waitlist",
      organization_name: value("organization_name"),
      contact_name: value("contact_name"),
      name: value("contact_name"),
      email: value("email"),
      phone: value("phone"),
      city_state: value("city_state"),
      website_socials: value("website_socials"),
      organization_type: value("organization_type"),
      role: value("role"),
      plan_interest: value("plan_interest"),
      notes: value("notes"),
      source: "vigilstone-waitlist",
      source_page: "https://rampartvigilancepublishing.com/vigilstone/",
      website_hp: value("website_hp")
    };
    if (/^\[TEST\]/i.test(payload.contact_name) || /^\[TEST\]/i.test(payload.organization_name)) {
      payload.is_test = true;
    }

    function restore() {
      if (button) {
        button.disabled = false;
        button.textContent = buttonLabel;
      }
    }
    function failSubmit(detail) {
      restore();
      showStatus((detail ? detail + " " : "") + "We could not save your waitlist request. Please try again, or contact info@rampartvigilancepublishing.com or (210) 452-5413.", true);
    }

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json();
    }).then(function (result) {
      if (result && result.ok === true) {
        form.reset();
        restore();
        showStatus("Thank you. You're on the Vigilstone early access list.", false);
        statusBox.focus && statusBox.setAttribute("tabindex", "-1");
        if (statusBox.focus) statusBox.focus();
      } else {
        failSubmit(result && result.message ? String(result.message) : "");
      }
    }).catch(function () {
      failSubmit("");
    });
  });
})();
