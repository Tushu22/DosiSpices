/* DosiSpices — shared behaviour */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  var prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Sticky header state ---------- */
  var header = document.querySelector(".site-header");
  if (header) {
    var onScroll = function () {
      header.classList.toggle("is-scrolled", window.scrollY > 24);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------- Mobile navigation ---------- */
  var navToggle = document.querySelector(".nav-toggle");
  var mobileNav = document.getElementById("mobile-nav");
  if (navToggle && mobileNav) {
    var setNav = function (open) {
      navToggle.setAttribute("aria-expanded", String(open));
      mobileNav.classList.toggle("is-open", open);
      document.body.classList.toggle("nav-open", open);
      document.querySelectorAll("main, footer, .wa-float, .to-top").forEach(function (el) {
        el.inert = open;
      });
    };
    window.matchMedia("(min-width: 1024px)").addEventListener("change", function () {
      setNav(false);
    });
    navToggle.addEventListener("click", function () {
      setNav(navToggle.getAttribute("aria-expanded") !== "true");
    });
    mobileNav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setNav(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mobileNav.classList.contains("is-open")) {
        setNav(false);
        navToggle.focus();
      }
    });
  }

  /* ---------- Scroll reveal ---------- */
  var revealEls = document.querySelectorAll(".reveal");
  if (revealEls.length) {
    if (prefersReducedMotion || !("IntersectionObserver" in window)) {
      revealEls.forEach(function (el) {
        el.classList.add("is-visible");
      });
    } else {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0, rootMargin: "0px 0px -40px 0px" }
      );
      revealEls.forEach(function (el) {
        io.observe(el);
      });
    }
  }

  /* ---------- Animated counters ---------- */
  var counters = document.querySelectorAll("[data-count]");
  if (counters.length) {
    var runCounter = function (el) {
      var target = parseInt(el.getAttribute("data-count"), 10);
      var suffix = el.getAttribute("data-suffix") || "";
      if (prefersReducedMotion) {
        el.textContent = target + suffix;
        return;
      }
      var duration = 1400;
      var start = null;
      var step = function (ts) {
        if (!start) start = ts;
        var p = Math.min((ts - start) / duration, 1);
        var eased = 1 - Math.pow(1 - p, 3); /* ease-out cubic */
        el.textContent = Math.round(target * eased) + suffix;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    if ("IntersectionObserver" in window) {
      var cio = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              runCounter(entry.target);
              cio.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.6 }
      );
      counters.forEach(function (el) {
        cio.observe(el);
      });
    } else {
      counters.forEach(runCounter);
    }
  }

  /* ---------- Scroll progress bar ---------- */
  var progFill = document.querySelector(".scroll-progress span");
  if (progFill && !prefersReducedMotion) {
    var progTick = false;
    var renderProgress = function () {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var p = max > 0 ? window.scrollY / max : 0;
      progFill.style.setProperty("--progress", Math.min(Math.max(p, 0), 1).toFixed(4));
      progTick = false;
    };
    window.addEventListener("scroll", function () {
      if (!progTick) {
        progTick = true;
        requestAnimationFrame(renderProgress);
      }
    }, { passive: true });
    renderProgress();
  }

  /* ---------- Spice Journey: sticky scrollytelling ---------- */
  var journey = document.querySelector(".journey");
  if (journey && !prefersReducedMotion) {
    var stage = journey.querySelector(".journey__stage");
    var jSteps = journey.querySelectorAll(".journey__step");
    var jDots = journey.querySelectorAll(".journey__dots li");
    var tints = [
      "rgba(227,154,28,0.18)", /* turmeric */
      "rgba(76,122,63,0.20)",  /* coriander green */
      "rgba(196,90,27,0.22)",  /* roasted amber */
      "rgba(227,154,28,0.26)", /* turmeric, richer */
      "rgba(196,58,27,0.26)"   /* chilli red */
    ];
    var jActive = -1;
    var jTick = false;

    var renderJourney = function () {
      var rect = journey.getBoundingClientRect();
      var span = journey.offsetHeight - window.innerHeight;
      jTick = false;
      if (span <= 0) return;

      var p = Math.min(Math.max(-rect.top / span, 0), 1);
      stage.style.setProperty("--jscale", (1 + p * 0.16).toFixed(4));

      var idx = Math.min(jSteps.length - 1, Math.floor(p * jSteps.length));
      if (idx === jActive) return;
      jActive = idx;
      jSteps.forEach(function (s, i) {
        s.classList.toggle("is-active", i === idx);
      });
      jDots.forEach(function (d, i) {
        d.classList.toggle("is-active", i === idx);
      });
      stage.style.setProperty("--jtint", tints[idx] || tints[0]);
    };

    window.addEventListener("scroll", function () {
      if (!jTick) {
        jTick = true;
        requestAnimationFrame(renderJourney);
      }
    }, { passive: true });
    window.addEventListener("resize", renderJourney, { passive: true });
    renderJourney();
  }

  /* ---------- Product filter (products page) ---------- */
  const search = document.querySelector("#product-search");
  if (search) {
    const buttons = [...document.querySelectorAll("[data-filter]")];
    const cards = [...document.querySelectorAll("[data-category]")];
    const reset = document.querySelector("#reset-search");
    const count = document.querySelector("#result-count");
    const params = new URLSearchParams(location.search);
    let category = params.get("category");
    if (!buttons.some(b => b.dataset.filter === category)) category = "all";
    search.value = (params.get("q") || "").slice(0, search.maxLength);

    function filter(updateUrl) {
      const query = search.value.trim().toLowerCase();
      let matches = 0;
      buttons.forEach(button => {
        const selected = button.dataset.filter === category;
        button.classList.toggle("is-active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      cards.forEach(card => {
        const text = (card.textContent + " " + card.querySelector("img").alt).toLowerCase();
        const show = (category === "all" || category === card.dataset.category)
          && query.split(/\s+/).every(word => text.includes(word));
        card.hidden = !show;
        if (show) matches++;
      });
      count.textContent = matches ? matches + (matches === 1 ? " product" : " products")
        : "No matches. Try another spice or clear the filters.";
      reset.hidden = !query && category === "all";
      if (updateUrl && location.protocol !== "file:") {
        const url = new URL(location.href);
        url.hash = "";
        if (category === "all") url.searchParams.delete("category");
        else url.searchParams.set("category", category);
        if (query) url.searchParams.set("q", search.value.trim());
        else url.searchParams.delete("q");
        history.replaceState(null, "", url);
      }
    }

    buttons.forEach(button => button.addEventListener("click", () => {
      category = button.dataset.filter;
      filter(true);
    }));
    search.addEventListener("input", () => filter(true));
    reset.addEventListener("click", () => {
      category = "all";
      search.value = "";
      filter(true);
      search.focus();
    });
    filter(false);
  }

  /* ---------- Contact form validation ---------- */
  var form = document.getElementById("contact-form");
  if (form) {
    const product = form.elements.product;
    const selected = new URLSearchParams(location.search).get("product");
    if (selected && [...product.options].some(option => option.value === selected)) {
      product.value = selected;
      form.elements.interest.value = "product";
    }
    form.noValidate = true;
    form.hidden = false;
    var validators = {
      name: function (v) {
        return v.trim().length >= 2 || "Please enter your name.";
      },
      email: function (v) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) || "Please enter a valid email address.";
      },
      phone: function (v) {
        return v.trim() === "" || /^[+\d][\d\s()-]{6,16}$/.test(v.trim()) || "Please enter a valid phone number.";
      },
      interest: function (v) {
        return v !== "" || "Please choose a topic.";
      },
      message: function (v) {
        return v.trim().length >= 10 || "Please tell us a little more (at least 10 characters).";
      },
    };

    var validateField = function (input) {
      var check = validators[input.name];
      if (typeof check !== "function") return true;
      var result = check(input.value);
      var field = input.closest(".field");
      var errorEl = field.querySelector(".field__error");
      if (result === true) {
        field.classList.remove("has-error");
        input.removeAttribute("aria-invalid");
        return true;
      }
      field.classList.add("has-error");
      input.setAttribute("aria-invalid", "true");
      if (errorEl) errorEl.textContent = result;
      return false;
    };

    form.querySelectorAll("input, select, textarea").forEach(function (input) {
      input.addEventListener("blur", function () {
        validateField(input);
      });
      input.addEventListener("input", function () {
        if (input.closest(".field").classList.contains("has-error")) {
          validateField(input);
        }
      });
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (form.getAttribute("aria-busy") === "true") return;
      document.getElementById("form-success").classList.remove("is-visible");
      document.getElementById("form-error").classList.remove("is-visible");
      var firstInvalid = null;
      form.querySelectorAll("input, select, textarea").forEach(function (input) {
        if (!validateField(input) && !firstInvalid) firstInvalid = input;
      });
      if (firstInvalid) {
        firstInvalid.focus();
        return;
      }

      var btn = form.querySelector("button[type=submit]");
      var success = document.getElementById("form-success");
      var errorBox = document.getElementById("form-error");
      if (errorBox) errorBox.classList.remove("is-visible");
      form.setAttribute("aria-busy", "true");
      btn.disabled = true;
      btn.textContent = "Sending…";

      var finish = function (ok) {
        form.removeAttribute("aria-busy");
        btn.disabled = false;
        btn.textContent = "Send Message";
        if (ok) {
          form.reset();
          if (success) {
            success.classList.add("is-visible");
            success.focus();
          }
        } else if (errorBox) {
          errorBox.classList.add("is-visible");
          errorBox.focus();
        }
      };

      var serviceId = form.dataset.emailjsServiceId || "";
      var templateId = form.dataset.emailjsTemplateId || "";
      var publicKey = form.dataset.emailjsPublicKey || "";
      const configured = [serviceId, templateId, publicKey].every(value => value.trim() && !value.startsWith("YOUR_"));
      if (configured && window.emailjs?.send) {
        var interestField = form.elements.interest;
        var params = {
          from_name: form.elements.name.value.trim(),
          from_email: form.elements.email.value.trim(),
          phone: form.elements.phone.value.trim() || "Not provided",
          interest: interestField.options[interestField.selectedIndex].text,
          message: (product.value ? "Product: " + product.selectedOptions[0].text + "\n" : "") + form.elements.message.value.trim()
        };
        Promise.resolve()
          .then(() => window.emailjs.send(serviceId, templateId, params, { publicKey: publicKey }))
          .then(() => finish(true), () => finish(false));
      } else {
        finish(false);
      }
    });
  }

  /* ---------- Back to top ---------- */
  var toTop = document.querySelector(".to-top");
  if (toTop) {
    var onTopScroll = function () {
      toTop.classList.toggle("is-visible", window.scrollY > 700);
    };
    window.addEventListener("scroll", onTopScroll, { passive: true });
    onTopScroll();
    toTop.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
    });
  }

  /* ---------- Footer year ---------- */
  var yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
