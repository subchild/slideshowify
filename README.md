# Slideshowify 1.1.1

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
| blend | `'into'` | `'into'` crossfades over the previous slide, `'toBg'` fades out before fading in |
| randomize | false | shuffle (Fisher-Yates) |
| fadeInSpeed / fadeOutSpeed | 1500 | milliseconds for each fade. A shared crossfade uses the longer duration. |
| aniSpeedMin | 9000 | ms, minimum per image |
| maxPanSpeed | 30 | px/s ceiling; > 0 |
| easing | `'linear'` | CSS easing for pan/zoom, with a linear fallback for invalid values |
| zoom | 1.2 | zoom factor when the image nearly fits |
| imgs | null | `[url]` or `[{src, w, h, alt}]` instead of DOM images |
| dataUrl, filterFn | - | for `Slideshowify.load()` |

`aniSpeedMax`, `async`, `dataType` are accepted and ignored.

Callbacks `beforeFadeIn`, `afterFadeIn`, `beforeFadeOut`, `afterFadeOut(slide)`; also dispatched on `parentEl` as `CustomEvent`s (`detail` = slide).

## Behavior

- The outgoing slide holds its final position until the next image has decoded. In `into` mode it stays opaque underneath the incoming image until the crossfade finishes.
- After fade-in, Slideshowify fetches and decodes one slide ahead unless Save-Data or a 2G connection is detected. For HTML sources, use `loading="lazy"` on hidden images to avoid eager browser requests.
- Resizing preserves progress along the easing curve. Unchanged dimensions skip animation updates.
- Pauses when the tab is hidden or the container is off-screen (IntersectionObserver). `prefers-reduced-motion` gives crossfade only.
- Failed images are skipped. Playback stops after a full pass without a usable image. Animation errors stop playback and clean up the slideshow. `destroy()` removes listeners and observers.

## Browser support

Evergreen Chrome, Edge, Firefox, Safari. Requires `Element.animate`; ResizeObserver and IntersectionObserver are used when present.

## Regression tests

Open `tests/transitions.html` from the repository root in a foreground browser tab and wait for `PASS`. The page uses generated images and simulates failures, so image and easing warnings are expected.
