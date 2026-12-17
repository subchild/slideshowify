# Slideshowify 1.0.0

Ken Burns slideshow. Dependency-free core on the Web Animations API (no build step). Supports classic scripts, CommonJS and AMD.

## Add photos in the demo

Run `node server.mjs` with Node 20 or later, then open [the local demo](http://127.0.0.1:4177/). Open the lower-right photo button, select **Add photos**, paste `https://unsplash.com/` and press **Add**. The server reads the Unsplash homepage and returns public photo links, excluding Unsplash+ images. It listens on the local machine and only fetches that fixed homepage.

Direct image links, readable HTML galleries and JSON lists also work on a static host. Other websites must allow cross-origin reads for page imports. The importer reads the returned HTML without running the page’s scripts. If a gallery blocks access or loads images with JavaScript, try a direct image link.

For mixed pages and JSON lists, review the thumbnails and select the photos you want before choosing **Add selected**. The demo checks filenames, labels, dimensions and proportions. When the host allows pixel reads it also looks for transparency and large areas of flat color. These checks can miss graphics or exclude real photos. The Unsplash homepage and individual photo links skip the review grid.

Open **Rotation** to see thumbnails and the playing photo. Drag the grip or thumbnail to move a row. With the grip focused, use the up and down arrow keys. Escape cancels a drag. The trash button removes that photo. Removing the playing photo advances to the next one, and removing the last photo clears the screen. New photos play after the current slide. Edits last until reload. Press Escape, click outside the panel, or use the corner button to close it.

## Usage

```html
<script src="js/slideshowify.js"></script>
<script>
  const show = Slideshowify('img', { randomize: true });   // selector, element, NodeList or array
  Slideshowify(null, { imgs: ['a.jpg', {src: 'b.jpg', alt: '...'}] }); // from a list
  Slideshowify.load({ dataUrl: 'images.json', filterFn: d => d.images }); // fetch(), returns a Promise
  show.addImages(['new.jpg', { src: 'another.jpg', alt: 'Sunset' }]);
  show.pause(); show.resume(); show.destroy();
</script>
```

`show.addImages(list)` queues images without restarting the current animation and returns the number of new entries. It skips exact URL duplicates, including pending entries. Images that fail to decode are skipped during playback.

### Edit the rotation

- `show.getImages()` returns a snapshot in playback order.
- `show.currentIndex()` returns the playing image’s zero-based index or `-1` when none is selected.
- `show.moveImage(from, to)` moves an image using zero-based indices without restarting the current animation.
- `show.removeImage(index)` deletes an image. Removing the last one destroys the instance. Create a new instance to start another rotation.

Both edit methods return false for invalid indices. Filtering and review belong to the demo. The library accepts the images supplied by the caller.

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
