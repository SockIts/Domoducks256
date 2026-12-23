const artworkOrigins = new Set([
  'https://ordinals.com', 'https://fractal-static.unisat.io', 'https://fractal.unisat.io',
  'https://ordinals.fractalbitcoin.io', 'https://testnet.acme.pics', 'https://arweave.net',
  'https://placehold.co'
]);
const unavailableArtwork = 'https://placehold.co/150x150?text=Artwork+unavailable';
const bundledHtml = /^\.\/assets\/(?:[a-z0-9_-]+\/)+[a-f0-9]{64}i\d+\.html$/i;

function artworkUrl(value, base = location.href) {
  if (!value) return null;
  if (/^data:(?:image\/(?:png|gif|jpeg|webp|svg\+xml)|audio\/mpeg);base64,[a-z0-9+/=\s]+$/i.test(value)) return value;
  try {
    const url = new URL(value, base);
    if (url.username || url.password) return null;
    if (url.origin === location.origin && url.pathname.startsWith('/assets/')) return url.href;
    if (artworkOrigins.has(url.origin)) return url.href;
  } catch {}
  return null;
}

function artworkFrame(content, animated = false) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', '');
  frame.referrerPolicy = 'no-referrer';
  frame.title = 'Inscription artwork';
  frame.tabIndex = -1;
  if (bundledHtml.test(content)) {
    frame.dataset.artworkPath = content;
    frame.dataset.artworkAnimated = String(animated);
    renderBundledArtwork(frame);
  } else {
    const url = artworkUrl(content);
    if (url && !url.startsWith('data:')) frame.src = url;
  }
  return frame;
}

const artworkSourceCache = new Map();

function readArtwork(path) {
  if (!artworkSourceCache.has(path)) {
    if (artworkSourceCache.size >= 48) artworkSourceCache.delete(artworkSourceCache.keys().next().value);
    artworkSourceCache.set(path, fetch(`${path}.txt`).then(response => {
      if (!response.ok) throw new Error('Artwork unavailable');
      return response.text();
    }).catch(error => {
      artworkSourceCache.delete(path);
      throw error;
    }));
  }
  return artworkSourceCache.get(path);
}

const fractalPngCache = new Map();
const localFractalPng = /^\.\/assets\/fractal\/assets\/[a-f0-9]{64}i\d+\.png$/;

function embedFractalPng(path) {
  if (!fractalPngCache.has(path)) {
    if (fractalPngCache.size >= 64) fractalPngCache.delete(fractalPngCache.keys().next().value);
    const request = fetch(path, {signal: AbortSignal.timeout(8000)}).then(async response => {
      if (!response.ok) throw new Error('Fractal artwork unavailable');
      const bytes = new Uint8Array(await response.arrayBuffer());
      const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
      if (!pngSignature.every((value, index) => bytes[index] === value)) throw new Error('Invalid Fractal artwork');
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(new Blob([bytes], {type: 'image/png'}));
      });
    }).catch(error => {
      fractalPngCache.delete(path);
      throw error;
    });
    fractalPngCache.set(path, request);
  }
  return fractalPngCache.get(path);
}

async function fractalFrames(path, html, animated) {
  if (!path.startsWith('./assets/fractal/assets/') || !html.includes('recursiveInscriptions')) return null;
  const pattern = /\/content\/([a-f0-9]{64}i\d+)/gi;
  const ids = new Set(Array.from(html.matchAll(pattern), match => match[1].toLowerCase()));
  const paths = [...ids].map(id => LOCAL_FRACTAL_GRAPH?.nodes?.[id]?.local?.path)
    .filter(path => localFractalPng.test(path ?? ''));
  // The preview frame has an opaque origin. Embed verified local PNG bytes before it loads.
  if (animated) {
    const frames = await Promise.allSettled(paths.map(embedFractalPng));
    return frames.filter(result => result.status === 'fulfilled').map(result => result.value);
  }
  for (const source of paths) {
    const embedded = await embedFractalPng(source).catch(() => null);
    if (embedded) return [embedded];
  }
  return [];
}

const fractalPlaybackFrames = new WeakMap();

function setFractalPlayback(frame, mode) {
  const frames = fractalPlaybackFrames.get(frame);
  if (!frames?.length) return;
  frame.srcdoc = fractalAnimation(frames, mode);
}

function fractalAnimation(frames, mode) {
  const scene = document.createElement('div');
  const style = document.createElement('style');
  const milliseconds = 110;
  style.textContent = `
    html,body { margin:0; background:#fff; width:100vw; height:100vh; overflow:hidden }
    img { position:absolute; inset:0; width:100vw; height:100vh; object-fit:contain; image-rendering:pixelated }
    .animated { visibility:hidden; animation:cycle ${frames.length * milliseconds}ms steps(1,end) infinite }
    @keyframes cycle { 0% { visibility:visible } ${100 / frames.length}%, 100% { visibility:hidden } }
    ${mode === 'auto' ? `@media(prefers-reduced-motion:reduce) {
      img.animated { animation:none }
      img.animated:first-of-type { visibility:visible }
    }` : ''}`;
  scene.append(style);
  const visibleFrames = mode === 'pause' ? frames.slice(0, 1) : frames;
  visibleFrames.forEach((source, index) => {
    const image = document.createElement('img');
    image.alt = '';
    image.src = source;
    if (visibleFrames.length > 1) {
      image.className = 'animated';
      image.style.animationDelay = `-${(frames.length - index) * milliseconds}ms`;
    }
    scene.append(image);
  });
  return `<!doctype html>${scene.innerHTML}`;
}

async function renderBundledArtwork(frame) {
  const path = frame.dataset.artworkPath;
  if (!bundledHtml.test(path ?? '')) return;
  try {
    const html = await readArtwork(path);
    const frames = await fractalFrames(path, html, frame.dataset.artworkAnimated === 'true');
    if (frames !== null) {
      if (!frames.length) {
        frame.srcdoc = '<!doctype html>Artwork unavailable';
        return;
      }
      fractalPlaybackFrames.set(frame, frames);
      setFractalPlayback(frame, 'auto');
      if (frames.length > 1) frame.dispatchEvent(new Event('fractalpreviewready'));
      return;
    }

    const documentTemplate = document.createElement('template');
    documentTemplate.innerHTML = html;
    const contents = documentTemplate.content;
    contents.querySelectorAll('script, iframe, object, embed, base, meta, form, link, svg, math').forEach(element => element.remove());
    const base = new URL(path, location.href);
    for (const element of contents.querySelectorAll('*')) {
      for (const { name, value } of Array.from(element.attributes)) {
        if (name.startsWith('on') || ['srcdoc', 'autoplay', 'srcset', 'href', 'action'].includes(name)) {
          element.removeAttribute(name);
        } else if (name === 'src' || name === 'poster') {
          const url = artworkUrl(value, base);
          if (url) element.setAttribute(name, url);
          else element.removeAttribute(name);
        }
      }
    }
    contents.querySelector('#image1')?.classList.toggle('hidden', frame.dataset.mouthOpen === 'true');
    contents.querySelector('#image2')?.classList.toggle('hidden', frame.dataset.mouthOpen !== 'true');
    // The inert template drops the original body styles, including its margin reset.
    const imageLayout = contents.querySelector('img') ? `<style>
      html, body { margin: 0; width: 100vw; height: 100vh; overflow: hidden; }
      img { max-width: 100vw; max-height: 100vh; object-fit: contain; }
      .duck-container { inset: 0; width: 100vw; height: 100vh; min-height: 0; }
      .duck-image { inset: 0; width: 100vw; height: 100vh; min-height: 0; }
    </style>` : '';
    frame.srcdoc = `<!doctype html><html><head></head><body>${documentTemplate.innerHTML}${imageLayout}</body></html>`;
  } catch {
    frame.title = 'Inscription artwork unavailable';
  }
}

function animateDuck(frame) {
  if (!frame?.dataset.artworkPath || frame.dataset.mouthOpen === 'true') return false;
  frame.dataset.mouthOpen = 'true';
  renderBundledArtwork(frame);
  setTimeout(() => {
    delete frame.dataset.mouthOpen;
    if (frame.isConnected) renderBundledArtwork(frame);
  }, 350);
  return true;
}
