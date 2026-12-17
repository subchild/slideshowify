// Optional demo server. Only the fixed Unsplash homepage is fetched server-side.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
	['/', 'index.html'], ['/index.html', 'index.html'],
	['/js/slideshowify.js', 'js/slideshowify.js'],
	['/js/import.js', 'js/import.js'],
	['/js/slideshowify.min.js', 'js/slideshowify.min.js'],
	['/tests/transitions.html', 'tests/transitions.html']
]);

async function unsplashPhotos() {
	const response = await fetch('https://unsplash.com/', {
		redirect: 'error', signal: AbortSignal.timeout(12000)
	});
	if (!response.ok) throw new Error('Unsplash returned ' + response.status);
	const html = await response.text();
	const photos = new Set();
	// Match only public photo paths, excluding avatars, repeated sizes and Unsplash+.
	for (const match of html.matchAll(/<img\b[^>]*?\ssrc=["'](https:\/\/images\.unsplash\.com\/photo-[\w-]+)[?"']/gi)) {
		photos.add(match[1] + '?w=1920&q=75&fit=crop&auto=format');
	}
	if (!photos.size) throw new Error('No photos found');
	return [...photos];
}

const port = Number(process.env.PORT || 4177);
createServer(async (req, res) => {
	const path = req.url.split('?')[0];
	if (req.method !== 'GET') return res.writeHead(405).end();
	try {
		if (path === '/api/unsplash') {
			const photos = await unsplashPhotos();
			res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' });
			return res.end(JSON.stringify(photos));
		}
		if (!files.has(path)) return res.writeHead(404).end();
		const file = files.get(path);
		const data = await readFile(new URL(file, import.meta.url));
		res.writeHead(200, { 'Content-Type': (file.endsWith('.js') ? 'text/javascript' : 'text/html') + '; charset=utf-8' });
		res.end(data);
	} catch (error) {
		console.error(error.message);
		res.writeHead(502).end('Could not load this resource.');
	}
}).listen(port, '127.0.0.1', () => console.log('Slideshowify at http://127.0.0.1:' + port));
