/**
 * Slideshowify 1.0.0 - Ken Burns style image slideshow.
 *
 * Dependency-free core (Web Animations API, no build step). Works as a classic
 * script (window.Slideshowify), CommonJS/AMD module, or via <script type=module>
 * side effects.
 *
 *   Slideshowify('img', { randomize: true });
 *   Slideshowify.load({ dataUrl: 'imgs.json', filterFn: d => d.images });
 *
 * MIT License, Copyright (c) 2012 Aleksandar Kolundzija.
 */
(function (root, factory) {
	'use strict';
	const api = factory(root);
	if (typeof module === 'object' && module.exports) { module.exports = api; }
	if (typeof define === 'function' && define.amd) { define(function () { return api; }); }
	root.Slideshowify = api;
}(typeof window !== 'undefined' ? window : this, function (window) {
	'use strict';

	const document = window.document;
	const RELAYOUT_DELAY = 150; // ms: trailing relayout so the final size after a drag is picked up
	const DEFAULTS = {
		parentEl: 'body',   // selector or element the container is injected into
		blend: 'into',      // 'into' (crossfade over previous) | 'toBg' (replace everything)
		randomize: false,   // shuffle the image order
		fadeInSpeed: 1500,  // ms
		fadeOutSpeed: 1500, // ms
		aniSpeedMin: 9000,  // ms, minimum pan/zoom duration per image
		maxPanSpeed: 30,    // px/second ceiling for pans (> 0)
		easing: 'linear',   // CSS easing for pan/zoom
		zoom: 1.2,          // zoom factor when the image almost fits (> 1)
		imgs: null          // [{src, w?, h?, alt?}] or [url] instead of DOM images
		// aniSpeedMax, async, dataType: accepted and ignored (deprecated, no effect).
		// Callbacks: beforeFadeIn, afterFadeIn, beforeFadeOut, afterFadeOut(slide).
	};
	let counter = 0;
	const registry = new WeakMap();

	/* ---------- helpers ---------- */

	function toElements(target) {
		if (!target) { return []; }
		if (typeof target === 'string') { target = document.querySelectorAll(target); }
		if (target.nodeType === 1) { return [target]; }
		return Array.from(target).filter(function (el) { return el && el.nodeType === 1; });
	}

	function resolveParent(p) {
		if (p && p.nodeType === 1) { return p; }
		if (!p || p === 'body') { return document.body; }
		return document.querySelector(p) || document.body;
	}

	function num(v, fallback, min) {
		v = Number(v);
		return Number.isFinite(v) && v > min ? v : fallback;
	}

	function fadeDuration(value, fallback) {
		const ms = Number(value);
		return Number.isFinite(ms) ? Math.max(0, ms) : fallback;
	}

	function reducedMotion() {
		return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	}

	function saveData() {
		const c = window.navigator && window.navigator.connection;
		return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
	}

	function normalise(list) {
		return list.map(function (s) { return typeof s === 'string' ? { src: s } : s; })
			.filter(function (s) { return s && s.src; });
	}

	/* ---------- geometry (pure) ---------- */

	// Size an image to fully cover the view (rounded up: no background slivers) and find the pan margin.
	function computeGeometry(viewW, viewH, natW, natH, zoomAmount) {
		const vw = Math.max(1, Math.ceil(viewW)), vh = Math.max(1, Math.ceil(viewH));
		let w, h, axis, margin;
		if (natW / natH > vw / vh) {
			h = vh; w = Math.max(vw, Math.ceil(natW * (vh / natH))); axis = 'x'; margin = w - vw;
		} else {
			w = vw; h = Math.max(vh, Math.ceil(natH * (vw / natW))); axis = 'y'; margin = h - vh;
		}
		return {
			width: w, height: h, axis: axis, margin: margin,
			zoom: margin < Math.floor(Math.max(vw, vh) / 10), // too little to pan: zoom instead
			zoomAmount: zoomAmount
		};
	}

	// Transform at progress t (0..1). direction 1: start -> far edge / zoom out; 0: reverse.
	function transformAt(g, direction, t, still) {
		let off, scale = 1, x = 0, y = 0;
		if (still) { off = -g.margin / 2; }
		else if (g.zoom) {
			off = -g.margin / 2;
			scale = direction ? g.zoomAmount - (g.zoomAmount - 1) * t : 1 + (g.zoomAmount - 1) * t;
		} else {
			off = direction ? -g.margin * t : -g.margin * (1 - t);
		}
		if (g.axis === 'x') { x = off; } else { y = off; }
		return 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')';
	}

	/* ---------- the slideshow ---------- */

	function Slideshowify(target, options) {
		if (!(this instanceof Slideshowify)) { return new Slideshowify(target, options); }
		const opts = options || {};
		const sources = opts.imgs ? [] : toElements(target);
		if (sources.length && registry.has(sources[0])) { return registry.get(sources[0]); }

		const self = this;
		const cfg = Object.assign({}, DEFAULTS, opts);
		cfg.maxPanSpeed = num(cfg.maxPanSpeed, DEFAULTS.maxPanSpeed, 0);
		cfg.aniSpeedMin = num(cfg.aniSpeedMin, DEFAULTS.aniSpeedMin, 0);
		cfg.zoom = num(cfg.zoom, DEFAULTS.zoom, 1);
		cfg.fadeInSpeed = fadeDuration(cfg.fadeInSpeed, DEFAULTS.fadeInSpeed);
		cfg.fadeOutSpeed = fadeDuration(cfg.fadeOutSpeed, DEFAULTS.fadeOutSpeed);

		const parent = resolveParent(cfg.parentEl);
		const abort = new AbortController();
		const active = [];
		let index = 0, playing = null, tail = null, advance = null;
		const savedDisplay = [];
		let slides = [], container = null;
		let userPaused = false, hiddenPaused = false, offscreen = false, destroyed = false;
		let resizeFrame = 0, resizeTimer = 0, resizeObserver = null, intersectionObserver = null;

		self.elements = sources;

		if (typeof Element === 'undefined' || !Element.prototype.animate) {
			console.warn('Slideshowify: the Web Animations API is not available; slideshow not started.');
			self.pause = self.resume = self.destroy = function () { return self; };
			return;
		}

		// Validate with the same parser used by Element.animate().
		try { new KeyframeEffect(null, [], { easing: cfg.easing }); }
		catch (err) {
			console.warn('Slideshowify: invalid easing, using linear.');
			cfg.easing = DEFAULTS.easing;
		}

		function emit(name, slide) {
			if (typeof cfg[name] === 'function') { try { cfg[name](slide); } catch (err) { console.error(err); } }
			parent.dispatchEvent(new CustomEvent(name, { detail: slide }));
		}

		/* --- progress / pause --- */
		function syncPlayState(e) {
			const paused = userPaused || hiddenPaused || offscreen;
			for (const a of [e.pan, e.fade]) {
				// play() on a finished animation would restart it during the crossfade.
				if (!a || a.playState === 'finished') { continue; }
				if (paused && a.playState === 'running') { a.pause(); }
				else if (!paused && a.playState === 'paused') { a.play(); }
			}
		}
		function syncAll() { active.forEach(syncPlayState); }

		/* --- layout --- */
		function measure() {
			const r = container.getBoundingClientRect();
			return {
				w: Math.ceil(r.width || parent.clientWidth || window.innerWidth),
				h: Math.ceil(r.height || parent.clientHeight || window.innerHeight),
				still: reducedMotion()
			};
		}

		function layout(e, v) {
			if (e.view && e.view.w === v.w && e.view.h === v.h && e.view.still === v.still) { return; }
			e.view = v;
			const img = e.img;
			const g = computeGeometry(v.w, v.h, img.naturalWidth, img.naturalHeight, cfg.zoom);
			img.style.width = g.width + 'px';
			img.style.height = g.height + 'px';
			const duration = v.still ? cfg.aniSpeedMin : Math.max(cfg.aniSpeedMin, g.margin * 1000 / cfg.maxPanSpeed);
			const frames = [0, 1].map(function (t) {
				return { transform: transformAt(g, e.dir, t, v.still) };
			});
			if (!e.pan) {
				e.pan = img.animate(frames, { duration, easing: cfg.easing, fill: 'forwards' });
				syncPlayState(e);
				return;
			}
			// Keep the full easing curve and the same animation, even while paused.
			const effect = e.pan.effect;
			const progress = Math.min(1, e.pan.currentTime / effect.getTiming().duration);
			effect.setKeyframes(frames);
			effect.updateTiming({ duration });
			e.pan.currentTime = progress * duration;
		}

		function relayoutAll() {
			resizeFrame = 0;
			if (destroyed || !active.length) { return; }
			const v = measure();
			active.forEach(function (e) { layout(e, v); });
		}
		function onResize() {
			if (destroyed) { return; }
			if (!resizeFrame) { resizeFrame = window.requestAnimationFrame(relayoutAll); }
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(function () { resizeTimer = 0; relayoutAll(); }, RELAYOUT_DELAY);
		}

		/* --- lifecycle of one image --- */
		function removeEntry(e) {
			active.splice(active.indexOf(e), 1);
			if (e.pan) { e.pan.cancel(); }
			if (e.fade) { e.fade.cancel(); }
			e.img.remove();
		}

		async function fade(e, from, to, duration) {
			e.img.style.opacity = String(to);
			e.fade = e.img.animate([{ opacity: from }, { opacity: to }], { duration, fill: 'both' });
			syncPlayState(e);
			await e.fade.finished;
			e.fade.cancel();
			e.fade = null;
		}

		function startSlide(img, slide) {
			const e = { img, slide, dir: Math.round(Math.random()) };
			const view = measure();
			img.style.cssText = 'position:absolute;left:0;top:0;max-width:none;max-height:none;margin:0;padding:0;border:0;' +
				'opacity:0;z-index:0;display:block;transform-origin:50% 50%;backface-visibility:hidden;';
			container.appendChild(img);
			active.push(e);
			layout(e, view);
			return e;
		}

		/* --- loading: only the current and the next image --- */
		async function prepare(slide) {
			const img = new Image();
			img.decoding = 'async';
			img.alt = slide.alt || '';
			img.src = slide.src;
			try {
				await img.decode();
				if (img.naturalWidth) { return { img, slide }; }
			} catch (err) { /* broken image */ }
			if (!destroyed) { console.warn('Slideshowify: could not load image, skipping: ' + slide.src); }
			return null;
		}

		async function run() {
			let current = null, pending = null, failures = 0;
			while (!destroyed) {
				const candidate = slides[index];
				const next = await (pending && pending.slide === candidate ? pending.ready : prepare(candidate));
				pending = null;
				if (destroyed) { return; }
				// A remove or reorder may have changed the next slide during decoding.
				if (candidate !== slides[index]) { continue; }
				index = (index + 1) % slides.length;
				if (!next) {
					if (++failures >= slides.length) {
						console.warn('Slideshowify: none of the images could be loaded; stopping.');
						if (!current) { self.destroy(); }
						return;
					}
					continue;
				}
				failures = 0;

				// Keep the outgoing image in place until its replacement is decoded.
				if (current) {
					emit('beforeFadeOut', current.slide);
					if (destroyed) { return; }
					if (cfg.blend !== 'into') {
						await fade(current, 1, 0, cfg.fadeOutSpeed);
						if (destroyed) { return; }
						removeEntry(current);
						emit('afterFadeOut', current.slide);
						if (destroyed) { return; }
						current = null;
					}
				}

				if (!slides.includes(candidate)) { continue; }
				playing = candidate;
				tail = null;
				const incoming = startSlide(next.img, next.slide);
				emit('beforeFadeIn', incoming.slide);
				if (destroyed) { return; }
				// One opacity curve over an opaque image keeps the background out of the blend.
				const duration = current ? Math.max(cfg.fadeInSpeed, cfg.fadeOutSpeed) : cfg.fadeInSpeed;
				await fade(incoming, 0, 1, duration);
				if (destroyed) { return; }
				if (current) {
					removeEntry(current);
					emit('afterFadeOut', current.slide);
					if (destroyed) { return; }
				}
				current = incoming;
				emit('afterFadeIn', current.slide);
				if (destroyed) { return; }

				if (!slides.includes(playing)) { continue; }
				if (slides.length > 1 && !saveData()) {
					pending = { slide: slides[index], ready: prepare(slides[index]) };
				}
				// Removing the visible image advances without seeking its pan to the end.
				const skipped = new Promise(resolve => { advance = resolve; });
				await Promise.race([current.pan.finished, skipped]);
				advance = null;
			}
		}

		/* --- public API --- */
		// The array is the visible order. The cursor follows the playing slide across edits.
		self.getImages = function () {
			return slides.map(slide => ({ ...slide }));
		};
		self.currentIndex = function () {
			return destroyed ? -1 : slides.indexOf(playing);
		};
		self.addImages = function (list) {
			if (destroyed || !slides.length) { return 0; }
			const seen = new Set(slides.map(s => s.src));
			const added = [];
			for (const slide of normalise(list)) {
				if (seen.has(slide.src)) { continue; }
				seen.add(slide.src);
				added.push(slide);
			}
			if (!added.length) { return 0; }
			// Multiple imports during the same pan keep their submission order.
			const anchor = tail || playing || slides[index];
			const at = slides.indexOf(anchor) + 1;
			slides = slides.slice(0, at).concat(added, slides.slice(at));
			if (playing && !tail) { index = at; }
			tail = added[added.length - 1];
			return added.length;
		};
		function validIndex(i) {
			return !destroyed && Number.isInteger(i) && i >= 0 && i < slides.length;
		}
		self.moveImage = function (from, to) {
			if (!validIndex(from) || !validIndex(to)) { return false; }
			slides.splice(to, 0, slides.splice(from, 1)[0]);
			index = (self.currentIndex() + 1) % slides.length;
			tail = null;
			return true;
		};
		self.removeImage = function (at) {
			if (!validIndex(at)) { return false; }
			const removed = slides.splice(at, 1)[0];
			tail = null;
			if (!slides.length) { self.destroy(); return true; }
			if (at < index) { index--; }
			index %= slides.length;
			if (removed === playing && advance) { advance(); }
			return true;
		};
		self.pause = function () { userPaused = true; syncAll(); return self; };
		self.resume = function () { userPaused = false; syncAll(); return self; };
		self.destroy = function () {
			if (destroyed) { return; }
			destroyed = true;
			advance = null;
			abort.abort();
			if (resizeObserver) { resizeObserver.disconnect(); }
			if (intersectionObserver) { intersectionObserver.disconnect(); }
			if (resizeFrame) { window.cancelAnimationFrame(resizeFrame); }
			window.clearTimeout(resizeTimer);
			active.slice().forEach(removeEntry);
			if (container) { container.remove(); }
			sources.forEach(function (el, i) { el.style.display = savedDisplay[i]; registry.delete(el); });
		};

		/* --- init --- */
		if (opts.imgs) {
			slides = normalise(opts.imgs);
		} else {
			sources.forEach(function (el) {
				savedDisplay.push(el.style.display);
				slides.push({ src: el.getAttribute('src') || el.currentSrc || el.src, w: el.naturalWidth || el.width, h: el.naturalHeight || el.height, alt: el.alt || '' });
				el.style.display = 'none';
				registry.set(el, self);
			});
		}
		if (!slides.length) {
			console.warn('Slideshowify: no images found.');
			return;
		}
		if (cfg.randomize) {
			for (let i = slides.length - 1; i > 0; i--) { // Fisher-Yates
				const j = Math.floor(Math.random() * (i + 1));
				[slides[i], slides[j]] = [slides[j], slides[i]];
			}
		}

		container = document.createElement('div');
		container.id = 'slideshowify-' + (++counter);
		container.setAttribute('aria-hidden', 'true');
		container.style.cssText = 'position:fixed;overflow:hidden;z-index:0;left:0;top:0;right:0;bottom:0;width:100%;height:100%;pointer-events:none;';
		parent.appendChild(container);
		self.container = container;

		const sig = { signal: abort.signal, passive: true };
		if (typeof ResizeObserver === 'function') {
			resizeObserver = new ResizeObserver(onResize);
			resizeObserver.observe(container);
		} else {
			window.addEventListener('resize', onResize, sig);
		}
		document.addEventListener('visibilitychange', function () {
			hiddenPaused = document.hidden; syncAll();
		}, sig);
		if (typeof IntersectionObserver === 'function') {
			intersectionObserver = new IntersectionObserver(function (entries) {
				const last = entries[entries.length - 1];
				offscreen = !last.isIntersecting; syncAll();
			});
			intersectionObserver.observe(container);
		}
		hiddenPaused = document.hidden;

		run().catch(function (err) {
			if (destroyed) { return; } // destroy() cancels pending animations
			self.destroy();
			console.error('Slideshowify: slideshow stopped.', err);
		});
	}

	// Load the image list from a URL (fetch), then start.
	Slideshowify.load = function (cfg) {
		const c = Object.assign({ dataUrl: '', filterFn: function (d) { return d; } }, cfg);
		return fetch(c.dataUrl).then(function (r) {
			if (!r.ok) { throw new Error('HTTP ' + r.status); }
			return r.json();
		}).then(function (data) {
			c.imgs = c.filterFn(data);
			return new Slideshowify(null, c);
		}).catch(function (err) {
			console.warn('Slideshowify: could not load ' + c.dataUrl + ' (' + err.message + ')');
		});
	};

	return Slideshowify;
}));
