/* pressed-contact
 *
 * Two small jobs, in plain JavaScript with no dependencies:
 *
 *  1. emboss(svg): presses any monochrome inline <svg> mark blind into the
 *     paper. An SVG lighting filter (feDiffuseLighting on the shape's alpha)
 *     lights it from the upper left; what turns from the light becomes the
 *     paper's shade (--umbra), what turns to it the paper's light (--light at
 *     --lit strength). Nothing is drawn where the surface is flat, so the paper
 *     shows through as it is. The colours are read from the paper's tokens in
 *     contact.css and re-read when `data-paper` changes.
 *
 *  2. mount(root): the form. Posts JSON {name, email, message} to
 *     `data-endpoint` (Formspree-compatible), with sending, sent and error
 *     states. With no endpoint it only simulates a send, so a demo shows the
 *     states without sending anything; `data-demo="error"` makes it fail.
 *
 * Every `[data-pressed-contact]` on the page is mounted on load. A classic
 * script (no modules), so it also runs from file:// and inside the bake script.
 * MIT licence, see ../LICENSE.
 */
(function () {
  "use strict";

  var SVG = "http://www.w3.org/2000/svg";

  /* The filter's constants: the ones jjmartin.co's coin was baked with. */
  var EMBOSS = {
    reference: 386, // the viewBox width the blur and surface were tuned at
    blur: 1.05, // turns hatching into grooves, at the reference size
    surface: 1.9, // the relief's height: how steep an edge reads
    azimuth: 225, // the light: from the upper left...
    elevation: 46, // ...this high
    dead: 0.012, // within this of flat, nothing is drawn
    shadeGain: 1.3,
    lightGain: 3.1,
  };

  function triplet(value, fallback) {
    var parts = String(value || "").trim().split(/\s+/).map(Number);
    return parts.length === 3 && parts.every(isFinite) ? parts : fallback;
  }

  /* The paper's tokens as numbers, read off an element (--umbra, --light, --lit). */
  function tokens(el) {
    var cs = getComputedStyle(el);
    var lit = parseFloat(cs.getPropertyValue("--lit"));
    return {
      umbra: triplet(cs.getPropertyValue("--umbra"), [0, 0, 0]),
      light: triplet(cs.getPropertyValue("--light"), [255, 255, 255]),
      lit: isFinite(lit) ? lit : 1,
    };
  }

  function el(name, attrs) {
    var node = document.createElementNS(SVG, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }

  var uid = 0;

  /* Press the <svg> into the paper. `relief` is "raised" (the shape stands out
     of the paper) or "sunk" (it is cut into it). Returns { update(), remove() }:
     call update() after the paper's tokens change. */
  function emboss(svg, options) {
    options = options || {};
    var relief = options.relief || svg.getAttribute("data-relief") || "raised";
    var vb = svg.viewBox && svg.viewBox.baseVal;
    var width = vb && vb.width ? vb.width : svg.getBoundingClientRect().width || EMBOSS.reference;
    var scale = width / EMBOSS.reference;
    var id = "pc-emboss-" + ++uid;

    // The shape goes in a group the filter is applied to; the filter itself is
    // drawn in the same <svg>, so one file carries the whole mark.
    var group = el("g", { filter: "url(#" + id + ")" });
    while (svg.firstChild) group.appendChild(svg.firstChild);
    var defs = el("defs", {});
    var filter = el("filter", {
      id: id,
      // Lit and shaded edges run a little past the box.
      x: "-10%", y: "-10%", width: "120%", height: "120%",
      "color-interpolation-filters": "sRGB",
    });
    var blur = el("feGaussianBlur", { in: "SourceAlpha", stdDeviation: EMBOSS.blur * scale, result: "soft" });
    // The height map is the shape's alpha: raised where it is, or its opposite.
    var height = el("feComponentTransfer", { in: "soft", result: "height" });
    var fn = el("feFuncA", relief === "sunk" ? { type: "table", tableValues: "1 0" } : { type: "identity" });
    height.appendChild(fn);
    var diffuse = el("feDiffuseLighting", {
      in: "height", surfaceScale: EMBOSS.surface, diffuseConstant: 1, "lighting-color": "#fff", result: "lit",
    });
    diffuse.appendChild(el("feDistantLight", { azimuth: EMBOSS.azimuth, elevation: EMBOSS.elevation }));
    var shade = el("feColorMatrix", { in: "lit", type: "matrix", result: "shade" });
    var light = el("feColorMatrix", { in: "lit", type: "matrix", result: "light" });
    var merge = el("feMerge", {});
    merge.appendChild(el("feMergeNode", { in: "shade" }));
    merge.appendChild(el("feMergeNode", { in: "light" }));
    [blur, height, diffuse, shade, light, merge].forEach(function (n) { filter.appendChild(n); });
    defs.appendChild(filter);
    svg.appendChild(defs);
    svg.appendChild(group);
    svg.style.overflow = "visible";

    // A flat surface reads sin(elevation) of full in the lit pass's red. Below
    // it the surface turns from the light (shade), above it turns to it (light).
    var flat = Math.sin((EMBOSS.elevation * Math.PI) / 180);

    function update() {
      var t = tokens(svg);
      var u = t.umbra.map(function (v) { return (v / 255).toFixed(4); });
      var l = t.light.map(function (v) { return (v / 255).toFixed(4); });
      var g = EMBOSS.shadeGain;
      var h = EMBOSS.lightGain * t.lit;
      shade.setAttribute("values", [
        "0 0 0 0 " + u[0], "0 0 0 0 " + u[1], "0 0 0 0 " + u[2],
        -g + " 0 0 0 " + (g * (flat - EMBOSS.dead)).toFixed(4),
      ].join("  "));
      light.setAttribute("values", [
        "0 0 0 0 " + l[0], "0 0 0 0 " + l[1], "0 0 0 0 " + l[2],
        h + " 0 0 0 " + (-h * (flat + EMBOSS.dead)).toFixed(4),
      ].join("  "));
    }
    update();

    return {
      update: update,
      remove: function () {
        while (group.firstChild) svg.insertBefore(group.firstChild, defs);
        svg.removeChild(group);
        svg.removeChild(defs);
      },
    };
  }

  /* ── The form ── */

  var ERROR = "Something went wrong. Please try again.";
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function mount(root) {
    if (root.__pressedContact) return root.__pressedContact;

    var form = root.querySelector("form");
    var slot = root.querySelector(".pc__slot");
    var sent = root.querySelector(".pc__sent");
    var plateWord = root.querySelector(".pc__sunk");
    var plate = root.querySelector(".pc__plate");
    var errorEl = root.querySelector(".pc__error");
    var again = root.querySelector(".pc__again");
    var first = form.elements[0];
    var idleWord = plateWord.textContent;
    var status = "idle";

    // The emblem: embossed live unless it is a baked <img>.
    var embossed = [];
    root.querySelectorAll(".pc__emblem > svg").forEach(function (svg) { embossed.push(emboss(svg)); });
    // New paper, new shade and light.
    var observer = new MutationObserver(function () { embossed.forEach(function (e) { e.update(); }); });
    observer.observe(root, { attributes: true, attributeFilter: ["data-paper", "class", "style"] });

    function set(next) {
      var was = status;
      status = next;
      root.dataset.status = next;
      var sending = next === "sending";
      plate.disabled = sending;
      plate.setAttribute("aria-busy", sending ? "true" : "false");
      plateWord.textContent = sending ? root.dataset.sendingWord || "Sending" : idleWord;
      errorEl.textContent = next === "error" ? root.dataset.errorText || ERROR : "";
      slot.dataset.sent = next === "sent" ? "true" : "false";
      sent.hidden = next !== "sent";
      // The form gives way to its confirmation, and back: keep a keyboard reader's place.
      if (next === "sent") sent.focus();
      else if (was === "sent") first.focus();
    }

    async function send(body) {
      var endpoint = root.dataset.endpoint;
      if (!endpoint) {
        // Demo: show the states, send nothing.
        await sleep(1100);
        return root.dataset.demo !== "error";
      }
      var response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      return response.ok;
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (status === "sending") return;
      set("sending");
      var body = {};
      new FormData(form).forEach(function (value, key) { body[key] = value; });
      var ok = false;
      try { ok = await send(body); } catch (err) { ok = false; }
      if (ok) {
        form.reset();
        set("sent");
        root.dispatchEvent(new CustomEvent("pressedcontact:sent", { bubbles: true, detail: body }));
      } else {
        set("error");
        root.dispatchEvent(new CustomEvent("pressedcontact:error", { bubbles: true }));
      }
    });
    again.addEventListener("click", function () { set("idle"); });
    set("idle");

    var api = {
      /* Re-read the paper's tokens after you change them yourself. */
      refresh: function () { embossed.forEach(function (e) { e.update(); }); },
      destroy: function () { observer.disconnect(); delete root.__pressedContact; },
    };
    root.__pressedContact = api;
    return api;
  }

  function mountAll() {
    document.querySelectorAll("[data-pressed-contact]").forEach(mount);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAll);
  else mountAll();

  window.PressedContact = { emboss: emboss, mount: mount, tokens: tokens };
})();
