const SATOSHI_IDS = ['84defb5e7db11f047b4bc58685b65654980be4a55e254a510048a71e0e43e532i0','3f409c1e27eb0ef45b2f5c0e099cd2320f055ec9fd60c5becbb9830533fb155bi0','212957fe226d237522049fa2d3cf47337ae8bc6d2e90ca21ca4a188e2933bdb2i0','5564e0402cd25efb8339715598946bb11d62120923b98be7bc4ed73d82928bf8i0','895060f4d9347d6f07be07cf4c0b9990abe8b2fb97db750b85eee240e07de1adi0'];
const INSCRIPTIONS_PER_PAGE = 8;
const DEFAULT_ORDINALS_ID = '593015b9a76a11554f0a05c3b77a4723c6baaefb8bdd4175712a7320714b8ea8i0';
const DEFAULT_FRACTALS_ID = 'a8c39053a557f72619115be77dfeb7bd8506c4d23dee7ddb86d5bc2aea421eeei0';
const DEFAULT_ACME_ID = 'DUCKMEMES';
const ACME_API_BASE = 'https://testnet.acme.pics/api';
let treeBuildVersion = 0;
let network = 'ordinals';
const DEFAULT_META = { txid: 'N/A', inscriptionNumber: 'N/A', contentType: 'N/A', contentLength: 'N/A', genesisBlock: 'N/A', address: 'N/A' };
const LOCAL_ORDINAL_IMAGE_MAP_URL = './assets/github-ducks/serial-map.json';
const LOCAL_ORDINAL_HTML_MAP_URL = './assets/github-ducks/domoducks-256-html/map.json';
const LOCAL_ORDINAL_GRAPH_URL = './assets/graph/ordinals-local-graph-trimmed.json';
const LOCAL_FRACTAL_GRAPH_URL = './assets/fractal/fractal-5050-graph.json';
const FRACTAL_CONTENT_URL = 'https://fractal-static.unisat.io/content';
const FRACTAL_EXPLORER_URL = 'https://uniscan.network/fractal/inscription';
let LOCAL_ORDINAL_IMAGE_MAP = null;
let LOCAL_ORDINAL_HTML_MAP = null;
let LOCAL_ORDINAL_GRAPH = null;
let LOCAL_FRACTAL_GRAPH = null;
function createGraphLoader(url, save) {
  let request;
  return () => {
    if (!request) {
      request = fetch(url)
        .then(response => {
          if (!response.ok) throw new Error('The Domoducks collection index is unavailable.');
          return response.json();
        })
        .then(save)
        .catch(error => {
          request = null;
          throw error;
        });
    }
    return request;
  };
}
const loadOrdinalGraph = createGraphLoader(LOCAL_ORDINAL_GRAPH_URL, graph => (LOCAL_ORDINAL_GRAPH = graph));
const loadFractalGraph = createGraphLoader(LOCAL_FRACTAL_GRAPH_URL, graph => (LOCAL_FRACTAL_GRAPH = graph));
async function ensureLocalMapsLoaded() {
  if (LOCAL_ORDINAL_IMAGE_MAP && LOCAL_ORDINAL_HTML_MAP && LOCAL_ORDINAL_GRAPH && LOCAL_FRACTAL_GRAPH) {
    await loadCollectionMetadata();
    return;
  }
  try {
    const [imgRes, htmlRes] = await Promise.all([
      fetch(LOCAL_ORDINAL_IMAGE_MAP_URL),
      fetch(LOCAL_ORDINAL_HTML_MAP_URL),
      loadOrdinalGraph().catch(() => { LOCAL_ORDINAL_GRAPH ??= { nodes: {}, collections: {} }; }),
      loadFractalGraph().catch(() => { LOCAL_FRACTAL_GRAPH ??= { nodes: {} }; }),
      loadCollectionMetadata()
    ]);
    LOCAL_ORDINAL_IMAGE_MAP = imgRes.ok ? await imgRes.json() : {};
    LOCAL_ORDINAL_HTML_MAP = htmlRes.ok ? await htmlRes.json() : {};
  } catch {
    LOCAL_ORDINAL_IMAGE_MAP = {};
    LOCAL_ORDINAL_HTML_MAP = {};
  }
}
const FORCE_IMAGE_IDS = new Set([
  '84defb5e7db11f047b4bc58685b65654980be4a55e254a510048a71e0e43e532i0',
  '19f504c44f0388c738ca92796b940617e60eb6239f27433b2e4c136191090954i0',
  'a1066105531b7cc234085e83c352e08405e147fc468f072762a13dc87204ac2di0',
  'f5fb1f3b1d35a8fef29c12755a05b33ca9713a20e289b1219554842c56860974i0'
]);
const FORCE_FRACTAL_HTML_IDS = new Set(['3767228845']);
const FIXED_LOCAL_IMAGE_OVERRIDES = {
  'a1066105531b7cc234085e83c352e08405e147fc468f072762a13dc87204ac2di0': './assets/github-ducks/fixed-html/a1066105531b7cc234085e83c352e08405e147fc468f072762a13dc87204ac2di0.html',
  'f5fb1f3b1d35a8fef29c12755a05b33ca9713a20e289b1219554842c56860974i0': './assets/github-ducks/fixed-html/f5fb1f3b1d35a8fef29c12755a05b33ca9713a20e289b1219554842c56860974i0.html'
};
function resolveLocalOrdinalsContent(id) {
  const img = LOCAL_ORDINAL_IMAGE_MAP?.[id];
  const html = LOCAL_ORDINAL_HTML_MAP?.[id];
  if (FORCE_IMAGE_IDS.has(id)) {
    if (FIXED_LOCAL_IMAGE_OVERRIDES[id]) {
      return { content: FIXED_LOCAL_IMAGE_OVERRIDES[id], isImage: false, isHtml: true, source: 'fixed-local-html' };
    }
    return { content: `https://ordinals.com/preview/${id}`, isImage: true, isHtml: false, source: 'forced-preview-image' };
  }
  if (html?.file) return { content: `./assets/github-ducks/domoducks-256-html/${html.file}`, isImage: false, isHtml: true, source: 'local-html' };
  if (img?.file) return { content: `./assets/github-ducks/serial-ducks-2560/${img.file}`, isImage: true, isHtml: false, source: 'local-image' };
  return null;
}
function getActiveGraph() {
  return network === 'fractals' ? LOCAL_FRACTAL_GRAPH : LOCAL_ORDINAL_GRAPH;
}
function getParentsFromLocalGraph(id) {
  const activeGraph = getActiveGraph();
  if (!activeGraph?.nodes) return [];
  const confirmed = relationCache.get(relationKey(id));
  if (confirmed?.parentsComplete) return confirmed.parents;
  const node = activeGraph.nodes[id];
  if (Array.isArray(node?.parents)) return node.parents;
  const parents = [];
  for (const [pid, pnode] of Object.entries(activeGraph.nodes)) {
    if (Array.isArray(pnode?.children) && pnode.children.includes(id)) parents.push(pid);
  }
  return parents;
}
function findLineagePathToRoot(startId, rootId) {
  const seen = new Set();
  function dfs(currentId, path) {
    if (currentId === rootId) return path;
    if (seen.has(currentId)) return null;
    seen.add(currentId);
    const parents = getParentsFromLocalGraph(currentId) || [];
    for (const p of parents) {
      const found = dfs(p, [...path, p]);
      if (found) return found;
    }
    return null;
  }
  return dfs(startId, []);
}
function validateInscriptionId(id) {
  if (network === 'acme') return typeof id === 'string' && id.length > 0;
  return /^[0-9a-fA-F]{64}i\d+$/.test(id);
}
function truncate(str, length = 20) {
  if (typeof str !== 'string' || str === 'N/A') return 'N/A';
  return str.length > length ? str.slice(0, length) + '...' : str;
}
async function fetchInscriptionData(id, depth = 0, visited = new Set()) {
  const chain = network;
  let data = await fetchInscriptionContent(id, depth, visited);
  const saved = chain === network ? getActiveGraph()?.nodes?.[id] : null;
  if (data && saved?.relationshipsVerifiedAt) data = {...data, parentsComplete: true, childrenComplete: true};
  if (data && depth === 0) data = applyRelationships(data, await loadRelationships(id, chain));
  if (data && chain === network) familyRecords.set(id, data);
  return data;
}
async function fetchInscriptionContent(id, depth = 0, visited = new Set()) {
  await ensureLocalMapsLoaded();

  if (visited.has(id)) {
    return { id, content: 'https://placehold.co/150x150?text=Self-Ref', isImage: true, isHtml: false, number: 'N/A', meta: { ...DEFAULT_META }, parents: [], grandparents: [], greatGrandparents: [], children: [] };
  }
  visited.add(id);
  if (!validateInscriptionId(id)) {
    return { id, content: 'https://placehold.co/150x150?text=Invalid+ID', isImage: true, isHtml: false, number: 'N/A', meta: { ...DEFAULT_META }, parents: [], grandparents: [], greatGrandparents: [], children: [] };
  }
  const isFractal = network === 'fractals';
  const isAcme = network === 'acme';
  const baseUrl = isFractal ? 'https://ordinals.fractalbitcoin.io' : 'https://ordinals.com';
  const graphNode = isFractal ? LOCAL_FRACTAL_GRAPH?.nodes?.[id] : LOCAL_ORDINAL_GRAPH?.nodes?.[id];
  if (isAcme) {
    try {
      const safeId = encodeURIComponent(id);
      const [assetRes, itemsRes, contentMetaRes, cortexRes, tagsRes] = await Promise.all([
        fetch(`${ACME_API_BASE}/assets/${safeId}`),
        depth === 0 ? fetch(`${ACME_API_BASE}/cortex/collections/${safeId}/items?limit=500`) : Promise.resolve({ ok: false }),
        fetch(`${ACME_API_BASE}/assets/${safeId}/content/metadata`).catch(() => ({ ok: false })),
        fetch(`${ACME_API_BASE}/assets/${safeId}/cortex`).catch(() => ({ ok: false })),
        fetch(`${ACME_API_BASE}/assets/${safeId}/tags`).catch(() => ({ ok: false }))
      ]);
      const assetJson = assetRes.ok ? await assetRes.json() : {};
      const assetData = assetJson?.result || assetJson || {};
      const contentMetaJson = contentMetaRes.ok ? await contentMetaRes.json() : {};
      const contentMeta = contentMetaJson?.result || contentMetaJson || {};
      const cortexJson = cortexRes.ok ? await cortexRes.json() : {};
      const cortexData = cortexJson?.result || cortexJson || {};
      const tagsJson = tagsRes.ok ? await tagsRes.json() : {};
      const tagsData = tagsJson?.result || [];
      const itemsJson = (depth === 0 && itemsRes.ok) ? await itemsRes.json() : { result: [] };
      const children = Array.isArray(itemsJson?.result)
        ? itemsJson.result.map(a => a?.reference || a?.asset || a?.asset_name).filter(Boolean)
        : [];
      return {
        id,
        content: `${ACME_API_BASE}/assets/${safeId}/content`,
        isImage: true,
        isHtml: false,
        number: assetData?.asset_name || id,
        meta: {
          txid: assetData?.asset_longname || assetData?.asset_name || id,
          inscriptionNumber: assetData?.asset_name || id,
          contentType: contentMeta?.mime_type || assetData?.mime_type || assetData?.content_type || 'N/A',
          contentLength: contentMeta?.content_size || assetData?.content_size || 'N/A',
          genesisBlock: assetData?.first_issuance_block_index ?? assetData?.block_index ?? 'N/A',
          address: assetData?.issuer || 'N/A',
          acmeType: contentMeta?.mime_type || assetData?.mime_type || 'N/A',
          acmeStorage: contentMeta?.storage_type || 'N/A',
          acmeUaid: (assetData?.first_issuance_block_index != null && assetData?.first_issuance_tx_index != null)
            ? `${assetData.first_issuance_block_index}|${assetData.first_issuance_tx_index}`
            : (assetData?.asset_id ?? 'N/A'),
          acmeTags: (Array.isArray(tagsData) && tagsData.length)
            ? [...new Set(tagsData.map(t => (t?.tag || t?.name || '').toString().trim().toLowerCase()).filter(Boolean))].join(', ')
            : extractAcmeTags(assetData, cortexData),
          acmeName: assetData?.asset_name || id,
          acmeContentUrl: `${ACME_API_BASE}/assets/${safeId}/content`,
          acmeArweaveUrl: contentMeta?.arweave_url || ''
        },
        parents: id === DEFAULT_ACME_ID ? [] : [DEFAULT_ACME_ID],
        grandparents: [],
        greatGrandparents: [],
        children
      };
    } catch (err) {
      console.error('ACME fetch error for', id, err);
      return { id, content: 'https://placehold.co/150x150?text=ACME+Error', isImage: true, isHtml: false, number: id, meta: { ...DEFAULT_META }, parents: [], grandparents: [], greatGrandparents: [], children: [] };
    }
  }
  const previewBaseUrl = isFractal ? 'https://fractal-static.unisat.io/preview' : 'https://ordinals.com/preview';
  const contentBaseUrl = isFractal ? FRACTAL_CONTENT_URL : 'https://ordinals.com/content';
  const inscriptionUrl = isFractal ? `https://open-api-fractal.unisat.io/v1/indexer/inscription/info/${id}` : `https://ordinals.com/r/inscription/${id}`;
  let content = `${previewBaseUrl}/${id}`;
  let isImage = true;
  let isHtml = false;
  if (isFractal && FORCE_FRACTAL_HTML_IDS.has(String(id))) {
    content = `${contentBaseUrl}/${id}`;
    isImage = false;
    isHtml = true;
  }
  const localOverride = network === 'ordinals' ? resolveLocalOrdinalsContent(id) : null;
  if (localOverride) {
    content = localOverride.content;
    isImage = localOverride.isImage;
    isHtml = localOverride.isHtml;
  }
  let number = 'N/A';
  const meta = { ...DEFAULT_META };

  if (graphNode) {
    meta.txid = graphNode.txid || 'N/A';
    meta.inscriptionNumber = graphNode.number ?? 'N/A';
    meta.contentType = graphNode.contentType || 'N/A';
    meta.contentLength = graphNode.contentLength || 'N/A';
    meta.genesisBlock = graphNode.genesisBlock ?? 'N/A';
    meta.address = graphNode.address || 'N/A';
    number = graphNode.number ?? 'N/A';

    if (!graphNode.local?.path && !String(meta.contentType).startsWith('image/')) {
      content = `${contentBaseUrl}/${id}`;
      isImage = false;
      isHtml = true;
    }
    if (graphNode.local?.path) {
      content = graphNode.local.path;
      isImage = graphNode.local.type === 'image-content';
      isHtml = !isImage;
    }

    const filteredParents = getParentsFromLocalGraph(id);
    const children = Array.isArray(graphNode.children) ? graphNode.children : [];

    let grandparents = [];
    if (filteredParents.length > 0) {
      const gpIds = [...new Set(filteredParents.flatMap(p => getParentsFromLocalGraph(p)))];
      grandparents = gpIds.map(gp => {
        const activeGraph = getActiveGraph();
        const gpNode = activeGraph?.nodes?.[gp] || {};
        const local = isFractal ? gpNode.local : (gpNode.local || resolveLocalOrdinalsContent(gp));
        return {
          id: gp,
          content: local?.path || `${contentBaseUrl}/${gp}`,
          isImage: local ? local.type === 'image-content' : String(gpNode.contentType).startsWith('image/'),
          isHtml: local ? local.type !== 'image-content' : !String(gpNode.contentType).startsWith('image/'),
          number: gpNode.number ?? 'N/A',
          meta: {
            txid: gpNode.txid || 'N/A',
            inscriptionNumber: gpNode.number ?? 'N/A',
            contentType: gpNode.contentType || 'N/A',
            contentLength: gpNode.contentLength || 'N/A',
            genesisBlock: gpNode.genesisBlock ?? 'N/A',
            address: gpNode.address || 'N/A'
          }
        };
      });
    }

    return { id, content, isImage, isHtml, number, meta, parents: filteredParents, grandparents, greatGrandparents: [], children };
  }
  try {
    const inscriptionResponse = await fetch(inscriptionUrl);
    if (inscriptionResponse.ok) {
      const json = await inscriptionResponse.json();
      if (isFractal) {
        meta.txid = json.data?.inscriptionId || 'N/A';
        meta.inscriptionNumber = json.data?.inscriptionNumber ?? 'N/A';
        meta.contentType = json.data?.contentType || 'N/A';
        meta.contentLength = json.data?.contentLength || 'N/A';
        meta.genesisBlock = json.data?.height || 'N/A';
        meta.address = json.data?.address || 'N/A';
        number = json.data?.inscriptionNumber ?? 'N/A';
      } else {
        meta.txid = json.id || 'N/A';
        meta.inscriptionNumber = json.number ?? 'N/A';
        meta.contentType = json.content_type || 'N/A';
        meta.contentLength = json.content_length || 'N/A';
        meta.genesisBlock = json.height ?? 'N/A';
        meta.address = json.address || 'N/A';
        number = json.number ?? 'N/A';
      }
    }
    try {
      if (!localOverride) {
        const head = await fetch(content, { method: 'HEAD' });
        const type = head.headers.get('content-type') || '';
        if (head.status >= 400 || !type.startsWith('image/')) {
          content = `${contentBaseUrl}/${id}`;
          const head2 = await fetch(content, { method: 'HEAD' });
          const type2 = head2.headers.get('content-type') || '';
          if (!type2.startsWith('image/')) { isImage = false; isHtml = true; }
        }
      }
    } catch { if (!localOverride) content = 'https://placehold.co/150x150?text=Error'; }
    const [parentsRes, childrenRes] = await Promise.all([
      fetch(`${baseUrl}/r/parents/${id}`).catch(() => ({ ok: false })),
      depth === 0 ? fetch(`${baseUrl}/r/children/${id}`).catch(() => ({ ok: false })) : { ok: false }
    ]);
    const parentsData = parentsRes.ok ? await parentsRes.json() : { ids: [] };
    const childrenData = depth === 0 && childrenRes.ok ? await childrenRes.json() : { ids: [] };
    const filteredParents = (parentsData.ids || []);
    const filteredChildren = (childrenData.ids || []);
    let grandparents = [], greatGrandparents = [];
    if (depth < 1 && filteredParents.length > 0) {
      const gpMap = new Map();
      for (const p of filteredParents) {
        const pData = await fetchInscriptionData(p, depth + 1, visited);
        if (pData) {
          for (const gp of pData.parents) {
            if (!gpMap.has(gp)) {
              const ggData = await fetchInscriptionData(gp, depth + 2, visited);
              if (ggData) {
                gpMap.set(gp, ggData);
              }
            }
          }
        }
      }
      grandparents = Array.from(gpMap.values());
    }
    return { id, content, isImage, isHtml, number, meta, parents: filteredParents, grandparents, greatGrandparents, children: filteredChildren };
  } catch (err) {
    console.error('Fetch error for', id, err);
    return { id, content: 'https://placehold.co/150x150?text=Error', isImage: true, isHtml: false, number: 'N/A', meta: { ...DEFAULT_META }, parents: [], grandparents: [], greatGrandparents: [], children: [] };
  }
}
function extractAcmeTags(assetData = {}, cortexData = {}) {
  const tags = [];
  const fromArray = (arr) => Array.isArray(arr) ? arr : [];
  const pushTag = (t) => {
    if (!t) return;
    if (typeof t === 'string') return tags.push(t);
    tags.push(t?.name || t?.value || t?.tag || t?.label || '');
  };
  fromArray(assetData.tags).forEach(pushTag);
  fromArray(assetData.cortex_tags).forEach(pushTag);
  fromArray(assetData.cortex?.tags).forEach(pushTag);
  fromArray(cortexData.tags).forEach(pushTag);
  fromArray(cortexData?.result?.tags).forEach(pushTag);
  fromArray(cortexData?.result?.metadata?.tags).forEach(pushTag);
  return [...new Set(tags.map(t => (t || '').toString().trim().toLowerCase()).filter(Boolean))].join(', ') || 'N/A';
}
function createNode(id, content, isHtml, isImage, levelType, index, number, meta = { ...DEFAULT_META }) {

  const node = document.createElement('div');
  node.className = 'node';
  node.dataset.role = levelType;
  node.dataset.id = id;
  const label = levelType === 'great-grandparent' ? `Great-Grandparent #${index + 1}` :
                levelType === 'grandparent' ? `Grandparent #${index + 1}` :
                levelType === 'parent' ? `Parent #${index + 1}` :
                levelType === 'main' ? 'Focused inscription' :
                levelType === 'sibling' ? `Sibling #${index + 1}` : `Child #${index + 1}`;
  const isAcme = network === 'acme';
  const satoshiText = SATOSHI_IDS.includes(id) ? '<div class="satoshi-text">(Sent to Satoshi)</div>' : '';
  const rawDuckName = getCollectionMetadata(id, network)?.name || '';
  const duckName = rawDuckName === 'Logo' ? '' : rawDuckName;
  const quackEnabled = isHtml && /^\.\/assets\/github-ducks\/(?:domoducks-256-html|domoduck-gen2)\/[0-9a-f]{64}i\d+\.html$/i.test(content);
  node.setAttribute('role', 'button');
  node.tabIndex = 0;
  const nodeAction = levelType === 'main' && quackEnabled ? 'Quack.' : 'Show descendants.';
  node.setAttribute('aria-label', `${label}, inscription ${number}. ${nodeAction}`);
  node.innerHTML = `<div class="card-front"><div class="card-art"></div><div class="node-text"><button type="button" class="number" title="${levelType === 'main' && quackEnabled ? 'Quack' : 'Explore this inscription'}">#${escapeHTML(number)}</button><div class="label">${duckName ? escapeHTML(duckName) : label}</div>${satoshiText}</div></div>`;
  const artwork = {id, number, content, isImage, meta, quackEnabled};
  node.querySelector('.card-art').append(createInscriptionArtwork(artwork, network === 'fractals'));
  node.inscriptionRecord = {...artwork, duckName};
  const select = (restoreFocus) => {
    if (levelType !== 'main') {
      const peerContext = levelType === 'sibling' ? {
        page: pages.siblings.page,
        order: Array.from(node.parentElement.querySelectorAll('.node'), peer => peer.dataset.id)
      } : null;
      buildTree(id, { restoreFocus, preserveView: true, peerContext });
    } else if (quackEnabled) {
      quackSelectedDuck();
    }
  };
  node.querySelector('.number').onclick = (event) => {
    event.stopPropagation();
    select(event.detail === 0);
  };
  node.addEventListener('click', () => select(false));
  node.addEventListener('keydown', (event) => {
    if (event.target !== node || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    select(true);
  });
  return node;
}

function createInscriptionArtwork({id, number, content, isImage, meta, quackEnabled}, animated = false) {
  const isAcme = network === 'acme';
  const contentType = (meta.contentType || '').toLowerCase();
  const isLikelyVideoAsset = isAcme && /world|video|mp4/.test((id || '').toLowerCase());
  const isVideo = contentType.startsWith('video/') || contentType.includes('mp4') || isLikelyVideoAsset;
  const isFractalReinscriptionText = network === 'fractals' && (String(id) === '3767228845' || String(number) === '3767228845');
  const mediaUrl = isAcme ? (meta.acmeContentUrl || content) : content;
  const mediaAltUrl = isAcme ? (meta.acmeArweaveUrl || '') : '';
  if (quackEnabled) {
    const duck = document.createElement('div');
    duck.className = 'duck-visual';
    duck.append(artworkFrame(content));
    return duck;
  }
  if (isFractalReinscriptionText) {
    const note = document.createElement('div');
    note.className = 'inscription-notation';
    note.textContent = 'Reinscriptions';
    return note;
  }
  if (isVideo) return createArtworkVideo(mediaUrl, mediaAltUrl);
  if (!isImage) return artworkFrame(content, animated);
  const image = document.createElement('img');
  image.alt = 'Inscription';
  image.addEventListener('error', () => { image.src = unavailableArtwork; }, { once: true });
  image.src = artworkUrl(content) || unavailableArtwork;
  return image;
}

function quackSelectedDuck() {
  const graphAnimated = animateDuck(document.querySelector('#tree .node[data-role="main"] .duck-visual iframe'));
  const detailAnimated = animateDuck(document.querySelector('#details-panel .duck-visual iframe'));
  if (graphAnimated || detailAnimated) playQuack();
}

function createArtworkVideo(primary, fallback) {
  const video = document.createElement('video');
  video.autoplay = true;
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.controls = true;
  video.preload = 'metadata';
  video.className = 'inscription-video';
  video.src = artworkUrl(primary) || '';
  video.dataset.acmePrimary = video.src;
  const alternative = artworkUrl(fallback);
  if (alternative) video.dataset.acmeFallback = alternative;
  video.addEventListener('error', () => {
    if (alternative) video.src = alternative;
    else video.replaceWith(artworkFrame(primary));
  }, { once: true });
  return video;
}

function playQuack() {
  const audio = document.getElementById('duckSound');
  if (!audio) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
function openAcmeModalFromNode(node) {
  const modal = document.getElementById('acme-modal');
  const inner = document.getElementById('acme-modal-inner');
  if (!modal || !inner) return;
  const media = node.querySelector('img, video, iframe');
  if (!media) return;
  if (media.tagName === 'VIDEO') {
    inner.replaceChildren(createArtworkVideo(media.dataset.acmePrimary || media.src, media.dataset.acmeFallback));
  } else {
    inner.replaceChildren(media.cloneNode(false));
  }
  modal.classList.add('open');
}
document.getElementById('acme-modal').addEventListener('click', event => {
  const modal = event.currentTarget;
  if (event.target !== modal) return;
  modal.classList.remove('open');
  document.getElementById('acme-modal-inner').replaceChildren();
});
const pages = {
  siblings: { label: 'Siblings', role: 'sibling', ids: [], page: 1, focusRow: 0, loading: false },
  children: { label: 'Children', role: 'child', ids: [], page: 1, loading: false, complete: false }
};

for (const [group, pager] of Object.entries(pages)) {
  pager.navigation = document.getElementById(`${group}-pagination`);
  pager.previous = document.getElementById(`${group}-prev`);
  pager.next = document.getElementById(`${group}-next`);
  pager.status = document.getElementById(`${group}-page`);
  pager.previous.onclick = () => changePage(group, -1);
  pager.next.onclick = () => changePage(group, 1);
}

function updatePagination(building = false) {
  for (const pager of Object.values(pages)) {
    const count = Math.ceil(pager.ids.length / INSCRIPTIONS_PER_PAGE);
    pager.navigation.hidden = count <= 1;
    pager.previous.disabled = building || pager.loading || pager.page <= 1;
    pager.next.disabled = building || pager.loading || pager.page >= count;
    pager.status.textContent = count > 1 ? `${pager.label} ${pager.page} / ${count}` : '';
  }
}

async function getSiblingPage(inscription, peerContext) {
  const parentChildren = await Promise.all(inscription.parents.map(async id => {
    const known = relativesFor(id);
    if (known.childrenComplete) return known.children;
    const live = await loadRelationships(id);
    return live.children ?? known.children;
  }));
  const peers = [...new Set(parentChildren.flat())];
  const index = Math.max(0, peers.indexOf(inscription.id));
  const ids = peers.filter(id => id !== inscription.id);
  const lastPage = Math.max(1, Math.ceil(ids.length / INSCRIPTIONS_PER_PAGE));
  if (!peerContext) {
    return {ids, page: Math.min(lastPage, Math.floor(index / INSCRIPTIONS_PER_PAGE) + 1), focusRow: 0};
  }

  const siblingIds = new Set(ids);
  const visible = peerContext.order.filter(id => id === inscription.id || siblingIds.has(id));
  const visibleSiblings = new Set(visible.filter(id => id !== inscription.id));
  const orderedIds = ids.filter(id => !visibleSiblings.has(id));
  const page = Math.min(lastPage, peerContext.page);
  orderedIds.splice((page - 1) * INSCRIPTIONS_PER_PAGE, 0, ...visibleSiblings);
  return {ids: orderedIds, page, focusRow: Math.max(0, visible.indexOf(inscription.id))};
}

async function loadPageNodes({ids, role, page, complete}, version) {
  const nodes = document.createDocumentFragment();
  const start = (page - 1) * INSCRIPTIONS_PER_PAGE;
  const results = await Promise.allSettled(ids.slice(start, start + INSCRIPTIONS_PER_PAGE).map(id => fetchInscriptionData(id, 1)));
  if (version !== treeBuildVersion) return null;

  results.forEach((result, index) => {
    if (result.status !== 'fulfilled' || !result.value) return;
    const {id, content, isHtml, isImage, number, meta} = result.value;
    nodes.appendChild(createNode(id, content, isHtml, isImage, role, start + index, number, meta));
  });
  if (!nodes.childElementCount && (role === 'child' || ids.length)) {
    const message = document.createElement('div');
    message.className = 'no-items';
    message.textContent = ids.length ? 'Could not load inscriptions on this page'
      : complete ? 'No children recorded' : 'Child links not verified';
    nodes.appendChild(message);
  }
  return nodes;
}

function collectNodeRecords() {
  nodeRecords.clear();
  for (const node of treeCanvas.querySelectorAll('.node')) {
    nodeRecords.set(node.dataset.id, node.inscriptionRecord);
  }
}

async function changePage(group, offset) {
  const pager = pages[group];
  const level = document.getElementById(`${group}-level`);
  if (!level || pager.loading) return;
  const page = pager.page + offset;
  if (page < 1 || page > Math.ceil(pager.ids.length / INSCRIPTIONS_PER_PAGE)) return;

  const version = treeBuildVersion;
  pager.loading = true;
  updatePagination();
  try {
    const nodes = await loadPageNodes({...pager, page}, version);
    if (!nodes) return;
    level.querySelectorAll(`.node[data-role="${pager.role}"], .no-items`).forEach(node => node.remove());
    if (group === 'siblings') {
      const selected = level.querySelector('[data-role="main"]');
      selected.before(...Array.from(nodes.querySelectorAll('.node')).slice(0, pager.focusRow));
    }
    level.insertBefore(nodes, pager.navigation);
    pager.page = page;
    collectNodeRecords();
    decorateTree();
  } finally {
    pager.loading = false;
    if (version === treeBuildVersion) updatePagination();
  }
}

async function buildTree(inscriptionId, { restoreFocus = false, preserveView = false, peerContext = null } = {}) {
  await ensureLocalMapsLoaded();
  const raw = String(inscriptionId).trim();
  const linked = raw.match(/^https:\/\/(?:ord\.net|ordinals\.com)\/inscription\/([^/?#]+)\/?$/i);
  const query = linked ? linked[1] : raw.replace(/^#/, '');
  if (/^\d+$/.test(query)) {
    const match = Object.values(getActiveGraph()?.nodes || {}).find(item => String(item.number) === query);
    if (match) inscriptionId = match.id;
  } else inscriptionId = query;
  const tree = document.createDocumentFragment();
  const errorDiv = document.getElementById('error');
  const loadingDiv = document.getElementById('loading');
  if (!validateInscriptionId(inscriptionId)) { errorDiv.textContent = 'Enter a valid inscription ID: a transaction hash followed by i and its index.'; return; }
  const version = ++treeBuildVersion;
  document.getElementById('inscription-id').value = inscriptionId;
  errorDiv.textContent = '';
  loadingDiv.hidden = false;
  document.getElementById('fetch-btn').disabled = true;
  updatePagination(true);
  let mainData = null;
  try {
    mainData = await fetchInscriptionData(inscriptionId);
    if (version !== treeBuildVersion) return;
    if (!mainData) {
      throw new Error('This inscription is excluded or could not be loaded.');
    }
  } catch (err) {
    if (version !== treeBuildVersion) return;
    errorDiv.textContent = 'Error loading main inscription: ' + (err.message || 'Unknown error');
    loadingDiv.hidden = true;
    document.getElementById('fetch-btn').disabled = false;
    updatePagination();
    return;
  }
  try {
    familyRecords.set(mainData.id, mainData);
    const isStartRoot = (network === 'ordinals' && inscriptionId === DEFAULT_ORDINALS_ID)
      || (network === 'fractals' && inscriptionId === DEFAULT_FRACTALS_ID)
      || (network === 'acme' && inscriptionId === DEFAULT_ACME_ID);

    let renderedLineage = false;
    if (network === 'ordinals' && !isStartRoot && mainData.parents.length === 1) {
      const lineage = findLineagePathToRoot(inscriptionId, DEFAULT_ORDINALS_ID);
      if (Array.isArray(lineage) && lineage.length) {
        const topDown = lineage.slice().reverse();
        for (let i = 0; i < topDown.length; i++) {
          const ancestorId = topDown[i];
          const ancestorData = await fetchInscriptionData(ancestorId, 1);
          if (version !== treeBuildVersion) return;
          if (!ancestorData) continue;
          const level = document.createElement('div');
          level.className = 'level';
          const levelType = i === 0 ? 'great-grandparent' : 'parent';
          const node = createNode(ancestorId, ancestorData.content, ancestorData.isHtml, ancestorData.isImage, levelType, 0, ancestorData.number, ancestorData.meta);
          if (node) {
            const labelEl = node.querySelector('.label');
            if (labelEl) {
              const distance = topDown.length - i;
              labelEl.textContent = i === 0 ? 'Root #256' : distance === 1 ? 'Parent' : distance === 2 ? 'Grandparent' : distance === 3 ? 'Great-grandparent' : `${distance} generations back`;
            }
            level.appendChild(node);
            tree.appendChild(level);
          }
        }
        renderedLineage = true;
      }
    }

    if (!renderedLineage && !isStartRoot) {
      ['greatGrandparents', 'grandparents'].forEach(type => {
        const items = mainData[type] || [];
        if (!items.length) return;
        const level = document.createElement('div');
        level.className = 'level';
        if (items.length > 1) level.innerHTML = '<div class="horizontal-line"></div>';
        items.forEach((item, i) => {
          const levelName = type === 'greatGrandparents' ? 'great-grandparent' : 'grandparent';
          const node = createNode(item.id, item.content, item.isHtml, item.isImage, levelName, i, item.number, item.meta);
          if (node) level.appendChild(node);
        });
        tree.appendChild(level);
      });
    }

    if (!isStartRoot && mainData.parents.length > 1) {
      const parentLevel = document.createElement('div');
      parentLevel.className = 'level';
      parentLevel.innerHTML = '<div class="horizontal-line"></div>';
      for (let i = 0; i < mainData.parents.length; i++) {
        const parentId = mainData.parents[i];
        try {
          const parentData = await fetchInscriptionData(parentId, 1);
          if (version !== treeBuildVersion) return;
          if (parentData) {
            const node = createNode(parentId, parentData.content, parentData.isHtml, parentData.isImage, 'parent', i, parentData.number, parentData.meta);
            if (node) parentLevel.appendChild(node);
          }
        } catch (e) {
          console.warn('Failed to load parent', parentId);
        }
      }
      tree.appendChild(parentLevel);
    } else if (!renderedLineage && !isStartRoot) {
      const parentLevel = document.createElement('div');
      parentLevel.className = 'level';
      if (mainData.parents.length === 1) {
        try {
          const parentData = await fetchInscriptionData(mainData.parents[0], 1);
          if (version !== treeBuildVersion) return;
          if (parentData) {
            const node = createNode(mainData.parents[0], parentData.content, parentData.isHtml, parentData.isImage, 'parent', 0, parentData.number, parentData.meta);
            if (node) parentLevel.appendChild(node);
          }
        } catch (e) {
          console.warn('Failed to load parent', mainData.parents[0]);
        }
      } else {
        parentLevel.innerHTML = `<div class="no-items">${mainData.parentsComplete ? 'No parents recorded' : 'Parent links not verified'}</div>`;
      }
      tree.appendChild(parentLevel);
    }
    const mainLevel = document.createElement('div');
    mainLevel.className = 'level';
    mainLevel.id = 'siblings-level';
    const mainNode = createNode(inscriptionId, mainData.content, mainData.isHtml, mainData.isImage, 'main', 0, mainData.number, mainData.meta);
    tree.appendChild(mainLevel);
    const childrenLevel = document.createElement('div');
    childrenLevel.className = 'level children';
    childrenLevel.id = 'children-level';
    tree.appendChild(childrenLevel);
    const childPage = {ids: mainData.children, page: 1, complete: mainData.childrenComplete};
    const [siblings, childNodes] = await Promise.all([
      getSiblingPage(mainData, peerContext),
      loadPageNodes({...pages.children, ...childPage}, version)
    ]);
    if (version !== treeBuildVersion) return;
    const siblingNodes = await loadPageNodes({...pages.siblings, ...siblings}, version);
    if (!siblingNodes || !childNodes) return;

    siblingNodes.insertBefore(mainNode, siblingNodes.querySelectorAll('.node')[siblings.focusRow] ?? null);
    mainLevel.append(siblingNodes, pages.siblings.navigation);
    childrenLevel.append(childNodes, pages.children.navigation);
    Object.assign(pages.siblings, siblings);
    Object.assign(pages.children, childPage);
    const previousPosition = [treeViewport.scrollLeft, treeViewport.scrollTop];
    treeCanvas.replaceChildren(tree);
    collectNodeRecords();
    if (preserveView) {
      treeViewport.scrollTo(...previousPosition);
    } else {
      setTreeZoom(1);
      treeViewport.scrollTo(0, 0);
    }
    renderDetails(inscriptionId);
    renderLineageBreadcrumb(inscriptionId);
    decorateTree();
    focusGraphNode();
    if (restoreFocus) mainNode?.focus({ preventScroll: true });
  } catch (err) {
    if (version !== treeBuildVersion) return;
    console.error('Error rendering tree:', err);
    errorDiv.textContent = 'Could not load the selected lineage.';
  } finally {
    if (version === treeBuildVersion) {
      loadingDiv.hidden = true;
      document.getElementById('fetch-btn').disabled = false;
      updatePagination();
    }
  }
}
document.getElementById('search-form').onsubmit = (event) => {
  event.preventDefault();
  const id = document.getElementById('inscription-id').value.trim();
  if (id) buildTree(id);
};
document.getElementById('reset-btn').onclick = () => {
  const defaultId = network === 'fractals' ? DEFAULT_FRACTALS_ID : (network === 'acme' ? DEFAULT_ACME_ID : DEFAULT_ORDINALS_ID);
  document.getElementById('inscription-id').value = defaultId;
  buildTree(defaultId);
};
document.getElementById('network-toggle').onchange = (e) => {
  network = e.target.value;
  familyRecords.clear();
  const acmeNote = document.getElementById('acme-note');
  if (acmeNote) acmeNote.style.display = network === 'acme' ? 'block' : 'none';
  const defaultId = network === 'fractals' ? DEFAULT_FRACTALS_ID : (network === 'acme' ? DEFAULT_ACME_ID : DEFAULT_ORDINALS_ID);
  document.getElementById('inscription-id').value = defaultId;
  buildTree(defaultId);
};
window.onload = () => {
  const acmeNote = document.getElementById('acme-note');
  if (acmeNote) acmeNote.style.display = network === 'acme' ? 'block' : 'none';
  buildTree(new URLSearchParams(location.search).get('inscription') || document.getElementById('inscription-id').value.trim());
};
