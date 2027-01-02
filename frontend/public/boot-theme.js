(function () {
  var mode = "light";
  try {
    if (localStorage.getItem("flu-white-glass-v1")) mode = (JSON.parse(localStorage.getItem("launcher-ui") || "{}") || {}).mode || "light";
  } catch (e) {}
  if (mode === "system") mode = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-boot", mode === "dark" ? "dark" : "light");
})();
