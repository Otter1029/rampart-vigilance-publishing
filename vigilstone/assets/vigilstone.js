(function () {
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";
  // vigilstone_waitlist is not an accepted route on the live Entity 1 intake script.
  // quick_lead is accepted and writes to "RVP Venture Studio".
  var FORM_TYPE = "quick_lead";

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

  var form = document.getElementById("waitlist-form");
  var statusBox = document.getElementById("form-status");
  var success = document.getElementById("form-success");
  var refLine = document.getElementById("form-ref");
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

  function validate() {
    var problems = [];
    if (!value("organization_name")) problems.push("Enter your organization or team name.");
    if (!value("contact_name")) problems.push("Enter your contact name.");
    var email = value("email");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push("Enter a valid email address.");
    if (!value("organization_type")) problems.push("Select an organization type.");
    if (value("notes").length > 4000) problems.push("Notes must be 4,000 characters or fewer.");
    return problems;
  }

  function buildPayload() {
    var org = value("organization_name");
    var contact = value("contact_name");
    var details = [
      "Vigilstone early access waitlist. Coming Q3 2027.",
      "Organization / team: " + org,
      "Organization type: " + value("organization_type"),
      value("city_state") ? "City / State: " + value("city_state") : "",
      value("website_socials") ? "Website / socials: " + value("website_socials") : "",
      value("role") ? "Role: " + value("role") : "",
      value("plan_interest") ? "Plan interest: " + value("plan_interest") : "",
      value("notes") ? "Notes: " + value("notes") : ""
    ].filter(Boolean).join("\n");

    return {
      form_type: FORM_TYPE,
      name: contact,
      contact_name: contact,
      email: value("email"),
      phone: value("phone"),
      business_name: org,
      company: org,
      organization_name: org,
      engagement_track: "Vigilstone early access waitlist",
      track: "Vigilstone early access waitlist",
      notes: details,
      organization_type: value("organization_type"),
      city_state: value("city_state"),
      website_socials: value("website_socials"),
      role: value("role"),
      plan_interest: value("plan_interest"),
      source: "vigilstone-waitlist",
      source_page: "https://rampartvigilancepublishing.com/vigilstone/",
      website_hp: value("website_hp")
    };
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var problems = validate();
    if (problems.length) {
      showStatus(problems.join(" "), true);
      return;
    }
    var payload = buildPayload();
    var button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    showStatus("Sending your waitlist request…", false);

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json();
    }).then(function (data) {
      button.disabled = false;
      if (data && data.ok && !data.ignored) {
        form.hidden = true;
        success.hidden = false;
        var ref = data.ref_id || data.id || data.submission_id || "";
        refLine.textContent = ref ? "Reference: " + ref : "";
        success.focus && success.setAttribute("tabindex", "-1");
        success.focus();
      } else if (data && data.ignored) {
        showStatus("We could not save your submission. Please try again or call (210) 452-5413.", true);
      } else {
        var message = (data && data.message) ? data.message : "We could not save your submission. Please try again or call (210) 452-5413.";
        showStatus(message, true);
      }
    }).catch(function () {
      button.disabled = false;
      showStatus("We could not save your submission. Please try again or call (210) 452-5413.", true);
    });
  });
})();
