'use strict';

function setupPhotoImport(show) {
	const byId = id => document.getElementById(id);
	const form = byId('photos');
	const input = form.elements.url;
	const button = form.querySelector('button[type="submit"]');
	const status = byId('status');
	const toggle = byId('toggle');
	const panel = byId('panel');
	const rotation = byId('rotation');
	const list = byId('list');
	const review = byId('review');
	const choices = byId('choices');
	const hint = 'Start node server.mjs and open its local address to import Unsplash.';
	let clearMessage;
	let drag;

	function images() {
		return show.container?.isConnected ? show.getImages() : [];
	}
	function selectView(manage) {
		rotation.hidden = !manage;
		byId('importer').hidden = manage;
		byId('manage').setAttribute('aria-pressed', String(manage));
		byId('add').setAttribute('aria-pressed', String(!manage));
		render();
	}
	function openPanel(open) {
		panel.hidden = !open;
		toggle.setAttribute('aria-expanded', String(open));
		toggle.title = open ? 'Close photo controls' : 'Manage photos';
		toggle.setAttribute('aria-label', toggle.title);
		if (open) {
			render();
			byId(rotation.hidden ? 'add' : 'manage').focus();
		} else {
			toggle.focus({ preventScroll: true });
		}
	}
	toggle.onclick = () => openPanel(panel.hidden);
	byId('add').onclick = () => selectView(false);
	byId('manage').onclick = () => selectView(true);
	document.addEventListener('keydown', event => {
		if (event.key !== 'Escape') return;
		if (drag) endDrag(false);
		else if (!panel.hidden) openPanel(false);
	});
	document.addEventListener('pointerdown', event => {
		if (!panel.hidden && !toggle.parentElement.contains(event.target)) openPanel(false);
	});

	function thumbnail(src) {
		const url = new URL(src);
		if (url.hostname === 'images.unsplash.com') {
			url.searchParams.set('w', '160');
			url.searchParams.set('q', '65');
		}
		return url.href;
	}
	function markPlaying() {
		const current = show.currentIndex();
		Array.from(list.children).forEach((row, i) => {
			row.setAttribute('aria-current', String(i === current));
			row.querySelector('small').textContent = i === current ? 'Playing' : row.dataset.host;
		});
	}
	document.body.addEventListener('beforeFadeIn', markPlaying);
	function render() {
		if (drag) return endDrag(false);
		const photos = images();
		byId('count').textContent = photos.length;
		if (rotation.hidden || panel.hidden) return;
		byId('empty').hidden = photos.length !== 0;
		const rows = photos.map(({src, alt}, i) => {
			const row = byId('row').content.firstElementChild.cloneNode(true);
			const label = alt || 'Photo ' + String(i + 1).padStart(2, '0');
			row.dataset.host = new URL(src).hostname.replace(/^images\./, '');
			row.querySelector('img').src = thumbnail(src);
			row.querySelector('b').textContent = label;
			for (const control of row.querySelectorAll('button')) {
				control.setAttribute('aria-label', control.title + ' ' + label);
			}
			return row;
		});
		list.replaceChildren(...rows);
		markPlaying();
	}
	function indexOf(row) { return Array.prototype.indexOf.call(list.children, row); }
	list.onclick = event => {
		const control = event.target.closest('[data-action=remove]');
		if (!control || drag) return;
		const from = indexOf(control.closest('li'));
		show.removeImage(from);
		render();
		const row = list.children[Math.min(from, list.children.length - 1)];
		(row?.querySelector('[data-action=remove]') || byId('add')).focus();
	};
	list.onkeydown = event => {
		if (drag || !event.target.closest('.grip') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
		event.preventDefault();
		const from = indexOf(event.target.closest('li'));
		const to = from + (event.key === 'ArrowUp' ? -1 : 1);
		if (show.moveImage(from, to)) {
			render();
			list.children[to].querySelector('.grip').focus();
		}
	};

	// Keep the underlying order stable until release. Move the empty slot and
	// neighboring rows by one row height while a lifted copy follows the pointer.
	function positionDrag() {
		const { from, height, offset, y, preview } = drag;
		const bounds = list.getBoundingClientRect();
		const top = Math.max(bounds.top, Math.min(bounds.bottom - height, y - offset));
		preview.style.top = top + 'px';
		const to = Math.round((top - bounds.top + list.scrollTop) / height);
		if (to === drag.to) return;
		drag.to = to;
		Array.from(list.children).forEach((row, i) => {
			let shift = 0;
			if (i === from) shift = to - from;
			else if (from < i && i <= to) shift = -1;
			else if (to <= i && i < from) shift = 1;
			row.style.transform = 'translateY(' + shift * height + 'px)';
		});
	}
	function scrollDrag() {
		const bounds = list.getBoundingClientRect();
		const speed = Math.max(0, drag.y - bounds.bottom + 32) - Math.max(0, bounds.top + 32 - drag.y);
		const before = list.scrollTop;
		list.scrollTop += Math.max(-12, Math.min(12, speed / 3));
		if (before !== list.scrollTop) positionDrag();
		drag.frame = requestAnimationFrame(scrollDrag);
	}
	function endDrag(commit) {
		const { from, to, preview, frame, id } = drag;
		drag = null;
		cancelAnimationFrame(frame);
		if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
		preview.remove();
		list.classList.remove('sorting');
		if (commit && from !== to) show.moveImage(from, to);
		render();
	}
	list.onpointerdown = event => {
		if (!event.target.closest('.grip, img') || event.button !== 0 || drag || list.childElementCount < 2) return;
		event.preventDefault();
		const row = event.target.closest('li');
		const rect = row.getBoundingClientRect();
		const preview = row.cloneNode(true);
		preview.className = 'lifted';
		preview.inert = true;
		preview.querySelector('img').loading = 'eager';
		preview.style.left = rect.left + 'px';
		preview.style.width = (rect.width - row.querySelector('[data-action=remove]').offsetWidth) + 'px';
		panel.after(preview);
		list.setPointerCapture(event.pointerId);
		drag = { preview, id: event.pointerId, from: indexOf(row), height: rect.height,
			offset: event.clientY - rect.top, y: event.clientY };
		row.classList.add('slot');
		list.classList.add('sorting');
		positionDrag();
	};
	list.onpointermove = event => {
		if (!drag || drag.id !== event.pointerId) return;
		drag.y = event.clientY;
		if (!drag.frame) drag.frame = requestAnimationFrame(scrollDrag);
		positionDrag();
	};
	list.onpointerup = list.onlostpointercapture = list.onpointercancel = event => {
		if (drag && drag.id === event.pointerId) endDrag(event.type === 'pointerup');
	};

	function photoURL(value, base) {
		if (!value || typeof value !== 'string') return null;
		try {
			const url = new URL(value, base);
			if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
			if (url.hostname === 'plus.unsplash.com') return null;
			return url.href;
		} catch { return null; }
	}

	// Exclude common site furniture before requesting any candidate image.
	const graphic = /(?:^|[^a-z0-9])(logos?|favicons?|icons?|sprites?|badges?|avatars?|emoji|banners?|buttons?|placeholders?|spacers?|tracking|pixels?|watermarks?|charts?|graphs?|graphics?|plots?|diagrams?|infographics?|illustrations?|screenshots?|advertisements?|ads?)(?:[^a-z0-9]|$)/i;

	function candidate(value, base, description = '') {
		const src = photoURL(value, base);
		if (!src) return null;
		const url = new URL(src);
		if (/\.(svgz?|ico|gif|bmp|pdf)$/i.test(url.pathname)) return null;
		if (url.hostname === 'images.unsplash.com' && !url.pathname.startsWith('/photo-')) return null;
		let path = url.pathname;
		try { path = decodeURIComponent(path); } catch { /* keep the literal path */ }
		const metadata = (path + ' ' + description).replace(/([a-z])([A-Z])/g, '$1 $2');
		if (graphic.test(metadata)) return null;
		return src;
	}

	function pagePhotos(html, base) {
		// Parse inertly, never inserting another site's markup into the document.
		const template = document.createElement('template');
		template.innerHTML = html;
		const page = template.content;
		base = photoURL(page.querySelector('base[href]')?.getAttribute('href'), base) || base;
		const photos = [];
		for (const img of page.querySelectorAll('img')) {
			if (img.closest('nav,footer,[role="navigation"]')) continue;
			const width = Number(img.getAttribute('width')), height = Number(img.getAttribute('height'));
			if ((width && width < 100) || (height && height < 100)) continue;
			const src = img.dataset.src || img.dataset.original || img.getAttribute('src');
			const url = candidate(src, base, [img.alt, img.title, img.className, img.id].join(' '));
			if (url) photos.push(url);
		}
		if (!photos.length) {
			const cover = candidate(page.querySelector('meta[property="og:image"]')?.content, base);
			if (cover) photos.push(cover);
		}
		return photos;
	}

	function looksLikePhoto(img) {
		const w = img.naturalWidth, h = img.naturalHeight;
		if (Math.min(w, h) < 240 || Math.max(w, h) < 480 || Math.max(w / h, h / w) > 4) return false;
		// Flat, transparent or very low-detail images are usually graphics.
		// Pixel reads are unavailable on hosts that only permit embedding.
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 48;
		const ctx = canvas.getContext('2d');
		ctx.drawImage(img, 0, 0, 48, 48);
		let data;
		try { data = ctx.getImageData(0, 0, 48, 48).data; }
		catch { return true; }
		const colors = new Map();
		let transparent = 0;
		for (let i = 0; i < data.length; i += 4) {
			if (data[i + 3] < 240) transparent++;
			const color = (data[i] >> 3) * 1024 + (data[i + 1] >> 3) * 32 + (data[i + 2] >> 3);
			colors.set(color, (colors.get(color) || 0) + 1);
		}
		return transparent < 230 && colors.size >= 18 && Math.max(...colors.values()) < 1550;
	}

	async function inspect(src, signal) {
		const img = new Image();
		img.referrerPolicy = 'no-referrer';
		const cancel = () => img.removeAttribute('src');
		signal.addEventListener('abort', cancel, { once: true });
		try {
			img.crossOrigin = 'anonymous';
			img.src = src;
			try { await img.decode(); }
			catch (error) {
				if (signal.aborted) throw error;
				img.removeAttribute('crossorigin');
				img.src = src;
				await img.decode();
			}
			return looksLikePhoto(img) ? img : null;
		} catch {
			throw new Error('We couldn’t load photos from this link. Try copying the image address directly from a photo and pasting it here.');
		} finally {
			signal.removeEventListener('abort', cancel);
		}
	}

	async function directImage(url, signal) {
		const src = candidate(url.href);
		if (!src || !await inspect(src, signal)) return [];
		return [src];
	}

	async function findPhotos(url, signal) {
		if (['unsplash.com', 'www.unsplash.com'].includes(url.hostname) && url.pathname === '/') {
			if (location.protocol === 'file:') throw new Error(hint);
			const response = await fetch('/api/unsplash', { signal });
			if (response.status === 502) throw new Error('Unsplash is unavailable. Try again later.');
			if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error(hint);
			return response.json();
		}
		if (/\.(avif|gif|jpe?g|png|svg|webp|ico)$/i.test(url.pathname)) return directImage(url, signal);
		let response;
		try {
			response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
		} catch (error) {
			if (signal.aborted) throw error;
			return directImage(url, signal);
		}
		if (!response.ok) throw new Error('Could not load this URL (HTTP ' + response.status + ').');
		const type = response.headers.get('content-type') || '';
		if (type.startsWith('image/')) return directImage(url, signal);
		if (type.includes('json')) {
			const data = await response.json();
			const entries = Array.isArray(data) ? data : data?.images;
			if (!Array.isArray(entries)) return [];
			return { review: entries.map(item => candidate(item?.src || item, response.url, item?.alt)).filter(Boolean) };
		}
		return { review: pagePhotos(await response.text(), response.url) };
	}

	function addPhotos(photos) {
		let count;
		if (!show.container?.isConnected) {
			show = Slideshowify(null, { imgs: photos });
			count = photos.length;
		} else {
			count = show.addImages(photos);
		}
		status.textContent = count ? 'Added ' + count + (count === 1 ? ' photo.' : ' photos.') : 'Already in the rotation.';
		if (count) { input.value = ''; syncPrefix(); }
		clearMessage = setTimeout(() => { status.textContent = ''; }, 5000);
		render();
	}
	function selected() {
		return Array.from(choices.querySelectorAll('[aria-pressed=true] img'), img => img.src);
	}
	function updateSelection() {
		const count = selected().length;
		byId('confirm').textContent = 'Add selected (' + count + ')';
		byId('confirm').disabled = !count;
	}
	function closeReview() {
		review.hidden = true;
		form.hidden = false;
		choices.replaceChildren();
		status.textContent = '';
	}
	byId('cancel').onclick = closeReview;
	byId('confirm').onclick = () => {
		const photos = selected();
		closeReview();
		addPhotos(photos);
	};
	async function reviewPhotos(photos, signal) {
		if (!photos.length) return;
		status.textContent = 'Checking images…';
		// Limit concurrent full-size decodes when a gallery contains many photos.
		for (let i = 0; i < photos.length && !signal.aborted; i += 4) {
			const batch = await Promise.all(photos.slice(i, i + 4).map(src => inspect(src, signal).catch(() => null)));
			for (const img of batch.filter(Boolean)) {
				const choice = document.createElement('button');
				choice.setAttribute('aria-label', 'Photo ' + (choices.childElementCount + 1));
				choice.setAttribute('aria-pressed', 'false');
				choice.append(img);
				choice.onclick = () => {
					choice.setAttribute('aria-pressed', String(choice.getAttribute('aria-pressed') === 'false'));
					updateSelection();
				};
				choices.append(choice);
			}
		}
		if (choices.childElementCount) {
			status.textContent = 'Select the photos you want to add.';
			review.hidden = false;
			form.hidden = true;
			updateSelection();
		}
	}

	// Keep pasted links intact and show the default scheme only for bare addresses.
	function syncPrefix() {
		byId('prefix').hidden = /^https?:/i.test(input.value.trimStart());
	}
	input.addEventListener('input', syncPrefix);
	syncPrefix();

	form.onsubmit = async event => {
		event.preventDefault();
		if (button.disabled) return;
		const value = input.value.trim();
		clearTimeout(clearMessage);
		if (/^(?:https?:\/\/)?plus\.unsplash\.com\//i.test(value)) {
			status.textContent = 'Unsplash+ photos are excluded. Try a free photo or the Unsplash homepage.';
			return;
		}
		const href = photoURL(/^[\w+.-]+:/.test(value) ? value : 'https://' + value);
		if (!href) {
			status.textContent = 'Enter a valid HTTP or HTTPS URL for a page or image.';
			return;
		}
		button.disabled = true;
		input.readOnly = true;
		status.textContent = 'Looking for photos…';
		const signal = AbortSignal.timeout(16000);
		try {
			const found = await findPhotos(new URL(href), signal);
			const existing = new Set(images().map(slide => slide.src));
			const candidates = found.review || found;
			const photos = [...new Set(candidates)].filter(src => !existing.has(src));
			if (candidates.length && !photos.length) {
				status.textContent = 'Already in the rotation.';
				return;
			}
			if (found.review) await reviewPhotos(photos, signal);
			else if (photos.length) return addPhotos(photos);
			if (review.hidden) status.textContent = signal.aborted ? 'This request timed out. Try again.' : 'No suitable photos found. Try a larger photo or a different page.';
		} catch (error) {
			status.textContent = signal.aborted ? 'This request timed out. Try again.' : error.message;
		} finally {
			input.readOnly = false;
			button.disabled = false;
		}
	};
}
