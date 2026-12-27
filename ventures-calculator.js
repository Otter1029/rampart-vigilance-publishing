/* RVP Venture Studio Launch Cost & TX Veteran $0 LLC Calculator (client-side only) */
(function () {
  var form = document.getElementById("calc-form");
  if (!form) return;
  var STANDARD_FILING = 300;
  var money = function (n) { return "$" + n.toLocaleString("en-US"); };
  var out = function (id) { return document.getElementById(id); };

  function update() {
    var veteran = form.querySelector('input[name="calc-filing"]:checked');
    var isVeteran = !!veteran && veteran.value === "veteran";
    var filing = isVeteran ? 0 : STANDARD_FILING;
    var pkg = parseInt(out("calc-package").value, 10) || 0;
    var addons = 0;
    form.querySelectorAll('input[name="calc-addon"]:checked').forEach(function (box) {
      addons += parseInt(box.value, 10) || 0;
    });
    out("calc-filing-out").textContent = money(filing);
    out("calc-package-out").textContent = money(pkg);
    out("calc-addons-out").textContent = money(addons);
    out("calc-addons-row").hidden = addons === 0;
    out("calc-total-out").textContent = money(filing + pkg + addons);
    out("calc-savings-out").textContent = money(isVeteran ? STANDARD_FILING : 0);
    out("calc-savings-note").textContent = isVeteran
      ? "$300 saved on TX SOS filing with the veteran-owned business waiver."
      : "Select the Texas Veteran-Owned Business option to see the $300 filing fee savings.";
  }

  form.addEventListener("change", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  update();
})();
