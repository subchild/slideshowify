/**
 * Slideshowify 1.1.0 - Ken Burns style image slideshow.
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
		cfg.fadeInSpeed = Math.max(0, Number(cfg.fadeInSpeed) || 0);
		cfg.fadeOutSpeed = Math.max(0, Number(cfg.fadeOutSpeed) || 0);

		const parent = resolveParent(cfg.parentEl);
		const abort = new AbortController();
		const active = [];
		const savedDisplay = [];
		let slides = [], container = null;
		let index = -1, failures = 0, nextPreload = null;
		let userPaused = false, hiddenPaused = false, offscreen = false, destroyed = false, stopped = false;
		let resizeFrame = 0, resizeTimer = 0, resizeObserver = null, intersectionObserver = null;

		self.elements = sources;

		if (typeof Element === 'undefined' || !Element.prototype.animate) {
			console.warn('Slideshowify: the Web Animations API is not available; slideshow not started.');
			self.pause = self.resume = self.destroy = function () { return self; };
			return;
		}

		function emit(name, slide) {
			if (typeof cfg[name] === 'function') { try { cfg[name](slide); } catch (err) { console.error(err); } }
			parent.dispatchEvent(new CustomEvent(name, { detail: slide }));
		}

		/* --- progress / pause --- */
		function progressOf(e) {
			if (e.done) { return 1; }
			if (!e.pan) { return e.p0; }
			return Math.min(1, Math.max(0, e.p0 + (e.pan.currentTime || 0) / e.duration));
		}
		function isPaused() { return userPaused || hiddenPaused || offscreen; }
		function syncPlayState(e) {
			[e.pan, e.fade].forEach(function (a) {
				if (!a) { return; }
				try { if (isPaused()) { a.pause(); } else { a.play(); } } catch (err) { /* finished or cancelled */ }
			});
		}
		function syncAll() { active.forEach(syncPlayState); }

		/* --- layout: reads first, then writes --- */
		function measure() {
			const r = container.getBoundingClientRect();
			return {
				w: r.width || parent.clientWidth || window.innerWidth,
				h: r.height || parent.clientHeight || window.innerHeight
			};
		}

		function applyGeometry(e, v, still) {
			const img = e.img;
			const natW = img.naturalWidth || e.slide.w || 1, natH = img.naturalHeight || e.slide.h || 1;
			e.geo = computeGeometry(v.w, v.h, natW, natH, cfg.zoom);
			img.style.width = e.geo.width + 'px';
			img.style.height = e.geo.height + 'px';
			e.still = still;
			e.duration = still ? cfg.aniSpeedMin : Math.max(cfg.aniSpeedMin, e.geo.margin * 1000 / cfg.maxPanSpeed);
		}

		function startPan(e, progress) {
			const remaining = Math.max(e.duration * (1 - progress), 50), token = ++e.token;
			if (e.pan) { e.pan.cancel(); }
			e.p0 = progress;
			const from = transformAt(e.geo, e.dir, progress, e.still);
			e.img.style.transform = from;
			e.img.style.willChange = 'transform, opacity';
			e.pan = e.img.animate([{ transform: from }, { transform: transformAt(e.geo, e.dir, 1, e.still) }],
				{ duration: remaining, easing: cfg.easing, fill: 'forwards' });
			syncPlayState(e);
			e.pan.finished.then(function () {
				if (token === e.token && !e.done && !destroyed) { onPanEnd(e); }
			}, function () { /* cancelled by relayout or destroy */ });
		}

		function layout(e, progress, v, still) {
			applyGeometry(e, v, still);
			if (e.done) { // fading out: park at the end for the new size
				e.token++;
				if (e.pan) { e.pan.cancel(); e.pan = null; }
				e.img.style.transform = transformAt(e.geo, e.dir, 1, e.still);
			} else {
				startPan(e, progress);
			}
		}

		function relayoutAll() {
			resizeFrame = 0;
			if (destroyed || !active.length) { return; }
			const v = measure(), still = reducedMotion();           // reads
			const snap = active.map(function (e) { return [e, progressOf(e)]; });
			snap.forEach(function (s) { layout(s[0], s[1], v, still); }); // writes
		}
		function onResize() {
			if (destroyed) { return; }
			if (!resizeFrame) { resizeFrame = window.requestAnimationFrame(relayoutAll); }
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(function () { resizeTimer = 0; relayoutAll(); }, RELAYOUT_DELAY);
		}

		/* --- lifecycle of one image --- */
		function removeEntry(e) {
			const i = active.indexOf(e);
			if (i > -1) { active.splice(i, 1); }
			e.token++;
			[e.pan, e.fade].forEach(function (a) { if (a) { try { a.cancel(); } catch (err) { /* noop */ } } });
			e.pan = e.fade = null;
			e.img.style.willChange = '';
			e.img.remove();
		}

		function onPanEnd(e) {
			e.done = true;
			emit('beforeFadeOut', e.slide);
			if (e.fade) { e.fade.cancel(); }
			e.img.style.opacity = '1';
			e.fade = e.img.animate([{ opacity: 1 }, { opacity: 0 }],
				{ duration: cfg.fadeOutSpeed, easing: 'linear', fill: 'forwards' });
			syncPlayState(e);
			e.fade.finished.then(function () {
				if (destroyed) { return; }
				removeEntry(e);
				emit('afterFadeOut', e.slide);
			}, function () { /* cancelled */ });
			loadNext();
		}

		function show(img, slide) {
			if (destroyed) { return; }
			const e = { img: img, slide: slide, dir: Math.round(Math.random()), token: 0, done: false, p0: 0, pan: null, fade: null };
			if (cfg.blend !== 'into') { active.slice().forEach(removeEntry); }
			img.style.cssText = 'position:absolute;left:0;top:0;max-width:none;max-height:none;margin:0;padding:0;border:0;' +
				'opacity:0;z-index:0;display:block;transform-origin:50% 50%;backface-visibility:hidden;';
			container.appendChild(img);
			active.push(e);
			layout(e, 0, measure(), reducedMotion());

			emit('beforeFadeIn', slide);
			e.fade = img.animate([{ opacity: 0 }, { opacity: 1 }],
				{ duration: cfg.fadeInSpeed, easing: 'linear', fill: 'forwards' });
			img.style.opacity = '1'; // fallback: the animation overrides it while running
			syncPlayState(e);
			e.fade.finished.then(function () {
				if (destroyed || e.done) { return; }
				img.style.opacity = '1';
				e.fade.cancel(); e.fade = null;
				img.style.zIndex = '1';
				emit('afterFadeIn', slide);
			}, function () { /* cancelled */ });
		}

		/* --- loading: only the current and the next image --- */
		function decoded(img) {
			return typeof img.decode === 'function' ? img.decode() : Promise.resolve();
		}

		function preloadNext() {
			if (slides.length < 2 || saveData()) { return; }
			const i = (index + 1) % slides.length;
			if (nextPreload && nextPreload.i === i) { return; }
			const p = new Image();
			p.decoding = 'async';
			p.src = slides[i].src;
			nextPreload = { i: i, img: p }; // only the single next image is held
		}

		function loadNext() {
			if (destroyed || stopped) { return; }
			if (failures >= slides.length) {
				stopped = true;
				console.warn('Slideshowify: none of the images could be loaded; stopping.');
				return;
			}
			index = (index + 1) % slides.length;
			const slide = slides[index];
			let img;
			if (nextPreload && nextPreload.i === index) { img = nextPreload.img; nextPreload = null; }
			else { img = new Image(); img.decoding = 'async'; img.src = slide.src; }
			img.alt = slide.alt || '';
			decoded(img).then(function () {
				if (destroyed) { return; }
				if (!img.naturalWidth) { throw new Error('empty image'); }
				failures = 0;
				show(img, slide);
				preloadNext();
			}).catch(function () {
				if (destroyed) { return; }
				failures++;
				console.warn('Slideshowify: could not load image, skipping: ' + slide.src);
				loadNext();
			});
		}

		/* --- public API --- */
		self.pause = function () { userPaused = true; syncAll(); return self; };
		self.resume = function () { userPaused = false; syncAll(); return self; };
		self.destroy = function () {
			if (destroyed) { return; }
			destroyed = true;
			abort.abort();
			if (resizeObserver) { resizeObserver.disconnect(); }
			if (intersectionObserver) { intersectionObserver.disconnect(); }
			if (resizeFrame) { window.cancelAnimationFrame(resizeFrame); }
			window.clearTimeout(resizeTimer);
			active.slice().forEach(removeEntry);
			nextPreload = null;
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

		loadNext();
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
