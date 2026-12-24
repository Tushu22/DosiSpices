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
      document.querySelectorAll("main, footer, .to-top").forEach(function (el) {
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

  // Featured spice photos and the scrolling reel.
  const hero = document.querySelector('.hero');
  if (hero) {
    const photos = [...hero.querySelectorAll('.scene img')];
    const labels = [...hero.querySelectorAll('.spotlight a')];
    const toggle = hero.querySelector('.motion');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let current = 0, paused = false;

    function change(direction) {
      current = (current + direction + photos.length) % photos.length;
      photos.forEach((img, i) => {
        img.classList.toggle('current', i === current);
        labels[i].hidden = i !== current;
      });
    }
    hero.querySelectorAll('[data-step]').forEach(button => {
      button.addEventListener('click', () => change(Number(button.dataset.step)));
    });
    const stage = hero.querySelector('.hero-stage');
    const phone = window.matchMedia('(max-width: 800px)');
    let touch;
    stage.addEventListener('touchstart', e => {
      touch = e.touches.length === 1 && !e.target.closest('a, button') ? e.touches[0] : null;
    }, { passive: true });
    stage.addEventListener('touchcancel', () => { touch = null; }, { passive: true });
    stage.addEventListener('touchmove', e => {
      if (!touch) return;
      const finger = e.touches[0];
      const dy = Math.abs(finger.clientY - touch.clientY);
      if (dy > 12 && dy > Math.abs(finger.clientX - touch.clientX)) touch = null;
    }, { passive: true });
    stage.addEventListener('touchend', e => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.clientX;
      const dy = e.changedTouches[0].clientY - touch.clientY;
      const threshold = phone.matches ? 32 : 55;
      if (Math.abs(dx) > Math.max(threshold, Math.abs(dy) * 1.5)) change(dx < 0 ? 1 : -1);
      touch = null;
    }, { passive: true });

    function syncMotion() {
      toggle.hidden = motion.matches;
      hero.classList.toggle('paused', paused);
    }
    toggle.addEventListener('click', () => {
      paused = !paused;
      toggle.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
      toggle.querySelector('path').setAttribute('d', paused ? 'M7 4v16l13-8z' : 'M6 5h4v14H6zm8 0h4v14h-4z');
      syncMotion();
    });
    motion.addEventListener('change', syncMotion);
    syncMotion();
  }

  const diets = document.querySelectorAll('[data-diet]');
  diets.forEach(button => button.addEventListener('click', () => {
    const diet = button.dataset.diet;
    diets.forEach(b => b.setAttribute('aria-pressed', String(button === b)));
    document.querySelectorAll('.recipe-card').forEach(card => {
      card.hidden = diet !== 'all' && card.dataset.kind !== diet;
    });
  }));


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
        const text = (card.dataset.dishes + " " + card.textContent + " " + card.querySelector("img").alt).toLowerCase();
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
    const topic = new URLSearchParams(location.search).get("interest");
    if ([...form.elements.interest.options].some(opt => opt.value === topic)) {
      form.elements.interest.value = topic;
    }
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
