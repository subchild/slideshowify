# Slideshowify 1.1

Ken Burns slideshow. Dependency-free core on the Web Animations API (no build step). Supports classic scripts, CommonJS and AMD.

## Usage

```html
<script src="js/slideshowify.js"></script>
<script>
  const show = Slideshowify('img', { randomize: true });   // selector, element, NodeList or array
  Slideshowify(null, { imgs: ['a.jpg', {src: 'b.jpg', alt: '...'}] }); // from a list
  Slideshowify.load({ dataUrl: 'images.json', filterFn: d => d.images }); // fetch(), returns a Promise
  show.pause(); show.resume(); show.destroy();
</script>
```


## Options

| option | default | notes |
|---|---|---|
| parentEl | `'body'` | selector/element holding the container |
| blend | `'into'` | `'into'` crossfade over previous, `'toBg'` replace everything |
| randomize | false | shuffle (Fisher-Yates) |
| fadeInSpeed / fadeOutSpeed | 1500 | ms |
| aniSpeedMin | 9000 | ms, minimum per image |
| maxPanSpeed | 30 | px/s ceiling; > 0 |
| easing | `'linear'` | CSS easing for pan/zoom |
| zoom | 1.2 | zoom factor when the image nearly fits |
| imgs | null | `[url]` or `[{src, w, h, alt}]` instead of DOM images |
| dataUrl, filterFn | - | for `Slideshowify.load()` |

`aniSpeedMax`, `async`, `dataType` are accepted and ignored.

Callbacks `beforeFadeIn`, `afterFadeIn`, `beforeFadeOut`, `afterFadeOut(slide)`; also dispatched on `parentEl` as `CustomEvent`s (`detail` = slide).

## Behavior

- Only the current and next image are loaded/decoded; the next preload is skipped under Save-Data / 2G.
- Relayout on container resize (ResizeObserver, window `resize` fallback): next frame and again 150 ms later; animation continues from its progress.
- Pauses when the tab is hidden or the container is off-screen (IntersectionObserver). `prefers-reduced-motion` gives crossfade only.
- Failed images are skipped; `destroy()` aborts listeners and observers.

## Browser support

Evergreen Chrome, Edge, Firefox, Safari. Requires `Element.animate`; ResizeObserver and IntersectionObserver are used when present.
