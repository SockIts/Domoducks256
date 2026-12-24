(() => {
  const dialog = document.getElementById('market-dialog');
  const tabs = [...dialog.querySelectorAll('[data-market]')];
  const views = [...dialog.querySelectorAll('[data-market-view]')];
  const sourceLink = document.getElementById('market-source');
  const status = document.getElementById('market-status');
  const entries = document.getElementById('market-entries');
  const more = document.getElementById('market-more');
  const traits = document.getElementById('market-traits');
  const traitGroups = document.getElementById('market-trait-groups');
  const traitCount = document.getElementById('market-trait-count');
  const clearTraits = document.getElementById('market-clear-traits');
  const traitSelections = new Map();
  const expandedTraits = new Map();
  if (matchMedia('(max-width: 640px)').matches) traits.open = false;
  let renderedFacets;
  let renderedCollection;
  const fractalCollection = 'domoducks-indelibly';
  const pageSize = 20;
  const ttl = 60_000;
  const cache = new Map();
  const orderBooks = new Map();
  const amount = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' });
  const activityLabels = { sale: 'Sold', offer: 'Offer accepted', listing: 'Listed', update: 'Price updated', cancel: 'Delisted' };
  const unisatEvents = { Sold: 'sale', Listed: 'listing', Updated: 'update', Cancel: 'cancel' };
  const inscriptionPattern = /^[a-f0-9]{64}i\d+$/i;
  const txPattern = /^[a-f0-9]{64}$/i;
  let selected = tabs[0];
  let view = 'items';

  const satflowCollection = slug => `https://www.satflow.com/ordinals/${slug}`;
  const unisatCollection = view => `https://fractal.unisat.io/market/collection?collectionId=${fractalCollection}&tab=${view === 'activity' ? 4 : 1}`;

  function readSocket(url, onOpen, onMessage) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(fail, 12_000);
      function finish(result) {
        clearTimeout(timer);
        if (socket.readyState < WebSocket.CLOSING) socket.close();
        resolve(result);
      }
      function fail() {
        clearTimeout(timer);
        if (socket.readyState < WebSocket.CLOSING) socket.close();
        reject(new Error('Marketplace connection unavailable'));
      }
      const send = message => socket.send(JSON.stringify(message));
      socket.addEventListener('open', () => onOpen(send));
      socket.addEventListener('message', event => {
        if (typeof event.data !== 'string') return;
        try {
          onMessage(JSON.parse(event.data), send, finish, fail);
        } catch {
          fail();
        }
      });
      socket.addEventListener('error', fail);
      socket.addEventListener('close', fail);
    });
  }

  function satflowListings(slug) {
    const orders = [];
    const requestId = crypto.randomUUID();
    return readSocket(
      'wss://backend.satflow.com',
      send => send({
        action: 'filter-orders',
        data: { 'filter-orders': {
          viewerWalletAddress: null, orderType: ['ask'], inscriptionType: ['collectionItem'],
          collectionSlug: [slug], attributes: {}, cursors: {}, sort: { key: 'price', direction: 'asc' }
        } }
      }),
      (message, send, finish, fail) => {
        if (message.error) return fail();
        if (message['filter-orders']) send({ action: 'init', data: { requestId } });
        if (message.init?.requestId !== requestId) return;
        if (Array.isArray(message.orders)) orders.push(...message.orders);
        if (message.init.message?.endsWith(' complete') && !message.init.hasPromise) {
          finish({ rows: orders, complete: message.init.endReached === true });
        }
      }
    );
  }

  function satflowSales(slug) {
    return readSocket(
      'wss://memflow.satflow.com/api/v1/ws',
      send => send({ 'query-events': { metaType: 'ordinals', ordType: 'sale', query: 'collection', collection: slug, size: 50 } }),
      (message, _send, finish) => {
        const result = message['query-events'];
        if (result?.query?.collection === slug && Array.isArray(result.data)) finish(result.data);
      }
    );
  }

  async function unisatPage(activity, start = 0) {
    const filter = { collectionId: fractalCollection, nftType: 'collection' };
    const request = activity
      ? { filter, start, limit: 100 }
      : { filter: { ...filter, nftConfirm: true, isEnd: false }, sort: { initPrice: 1 }, start, limit: 100 };
    const response = await fetch(`https://open-api-fractal.unisat.io/v3/market/collection/auction/${activity ? 'actions' : 'list'}`, {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request), signal: AbortSignal.timeout(12_000)
    });
    if (!response.ok) throw new Error('UniSat request failed');
    const result = await response.json();
    if (result.code !== 0 || !Array.isArray(result.data?.list)) throw new Error('UniSat data unavailable');
    return result.data;
  }

  async function unisatListings() {
    const first = await unisatPage(false);
    const rows = [...first.list];
    while (rows.length < first.total) {
      const page = await unisatPage(false, rows.length);
      if (page.total !== first.total || !page.list.length) return { rows, complete: false };
      rows.push(...page.list);
    }
    return {
      rows,
      complete: rows.length === first.total && new Set(rows.map(row => row.auctionId)).size === rows.length
    };
  }

  function listingItem(row, slug) {
    const inscription = row?.inscription;
    const metadata = inscription?.metadata?.meta;
    if (row?.orderType !== 'ask' || metadata?.collection?.id !== slug) return;
    return {
      id: inscription.id, name: metadata.token?.name, number: metadata.token?.inscription_number,
      price: row.price, lotSize: row.lotSize, orderId: row._id,
      event: 'listing', from: row.seller, timestamp: row.firstSeen * 1000
    };
  }

  function saleItem(row, slug) {
    if (row?.type !== 'sale' || row.collection !== slug || row.marketplace !== 'satflow'
      || !Number.isSafeInteger(row.height) || row.height < 1) return;
    const match = row.ord?.sales?.find(sale => sale.inscription?.id === row.inscriptionId);
    return {
      id: row.inscriptionId, name: match?.inscription?.metadata?.meta?.token?.name, number: row.inscriptionNumber,
      price: row.price, txid: row.txid, timestamp: row.firstSeen * 1000,
      event: match?.direction === 'bid' ? 'offer' : 'sale', from: row.seller, to: row.buyer
    };
  }

  function fractalItem(row) {
    if (row?.collectionId !== fractalCollection) return;
    return {
      id: row.inscriptionId, name: row.collectionItemName, number: row.inscriptionNumber, price: row.price,
      txid: row.txid, timestamp: row.timestamp, contentType: row.contentType,
      event: unisatEvents[row.event], from: row.from, to: row.to, orderId: row.auctionId
    };
  }

  const hasId = item => inscriptionPattern.test(item?.id ?? '');
  const hasPrice = item => Number.isSafeInteger(item.price) && item.price > 0;

  function listings(slug) {
    const cached = orderBooks.get(slug);
    if (cached?.pending || Date.now() - (cached?.checked ?? 0) < ttl) return cached.request;
    const fractal = slug === fractalCollection;
    const entry = { pending: true };
    entry.request = (fractal ? unisatListings() : satflowListings(slug))
      .then(({ rows, complete }) => ({
        rows: rows.map(row => fractal ? {
          ...fractalItem(row), event: 'listing', from: row.address, timestamp: row.onSaleTime
        } : listingItem(row, slug)).filter(hasId),
        complete
      }))
      .finally(() => {
        entry.pending = false;
        entry.checked = Date.now();
      });
    orderBooks.set(slug, entry);
    return entry.request;
  }

  async function catalog(slug) {
    await Promise.all([
      loadCollectionMetadata(),
      (slug === fractalCollection ? loadFractalGraph() : loadOrdinalGraph()).catch(() => {})
    ]);
    const records = marketCollectionMetadata.get(slug);
    if (!records?.size) throw new Error('Collection catalog unavailable');
    return records;
  }

  async function loadItems(slug) {
    const [book, collection] = await Promise.allSettled([listings(slug), catalog(slug)]);
    if (book.status === 'rejected' && collection.status === 'rejected') throw new Error('Market data unavailable');
    const records = collection.value ?? new Map();
    const offers = new Map();
    const pricedOffers = (book.value?.rows ?? []).filter(hasPrice).sort((a, b) => a.price - b.price);
    for (const item of pricedOffers) {
      if (!offers.has(item.id)) offers.set(item.id, item);
    }
    const unpriced = new Set(book.value?.rows.filter(item => !hasPrice(item)).map(item => item.id));
    const items = [...offers.values()].map(item => ({ ...item, attributes: records.get(item.id)?.attributes }));
    for (const [id, {name, attributes}] of records) {
      if (offers.has(id)) continue;
      items.push({ id, name, attributes, unlisted: book.value?.complete === true && !unpriced.has(id) });
    }
    return {
      items, facets: traitFloors(records, pricedOffers),
      floorsAvailable: book.value?.complete === true && unpriced.size === 0,
      incomplete: !book.value?.complete || collection.status === 'rejected'
    };
  }

  function traitFloors(records, offers) {
    const prices = new Map();
    for (const { id, price, lotSize } of offers) {
      if (!(lotSize > 1) && !prices.has(id)) prices.set(id, price);
    }
    const groups = new Map();
    for (const [id, { attributes }] of records) {
      for (const { trait_type: type, value } of attributes) {
        if (!type || !value) continue;
        if (!groups.has(type)) groups.set(type, new Map());
        const options = groups.get(type);
        const floor = options.get(value) ?? Infinity;
        options.set(value, Math.min(floor, prices.get(id) ?? Infinity));
      }
    }
    return groups;
  }

  async function loadActivity(slug) {
    const fractal = slug === fractalCollection;
    const [history, book] = await Promise.allSettled([
      fractal ? unisatPage(true) : satflowSales(slug),
      fractal ? null : listings(slug)
    ]);
    if (history.status === 'rejected' && (fractal || book.status === 'rejected')) throw new Error('Activity unavailable');
    const events = fractal
      ? (history.value?.list ?? []).filter(row => row.event !== 'Sold' || row.height > 0).map(fractalItem)
      : [...(history.value ?? []).map(row => saleItem(row, slug)), ...(book.value?.rows ?? [])];
    const seen = new Set();
    const items = events.filter(item => {
      if (!hasId(item) || !Object.hasOwn(activityLabels, item.event) || !Number.isSafeInteger(item.timestamp)
        || item.timestamp <= 0 || item.timestamp > 8.64e15) return false;
      if (['sale', 'offer'].includes(item.event) && (!txPattern.test(item.txid ?? '') || !hasPrice(item))) return false;
      const key = `${item.event}:${item.txid || item.orderId || ''}:${item.id}:${item.timestamp}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => b.timestamp - a.timestamp);
    return { items, incomplete: history.status === 'rejected' || (!fractal && !book.value?.complete) };
  }

  function textSpan(text, className) {
    const element = document.createElement('span');
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function marketPrice(item, fractal) {
    return `${amount.format(item.price / 100_000_000)} ${fractal ? 'FB' : 'BTC'}`;
  }

  async function nativeDuckThumbnail(path) {
    const template = document.createElement('template');
    template.innerHTML = await readArtwork(path);
    const image = template.content.querySelector('img#image1, img.duck-image');
    const source = artworkUrl(image?.getAttribute('src'), new URL(path, location.href));
    const style = template.content.querySelector('style')?.textContent;
    // Keep the backdrop authored for the portrait so it fills the square as it does in Collection.
    const background = style?.match(/\.duck-container\s*\{[^}]*background-color\s*:\s*(#[0-9a-f]{6})\s*;/i)?.[1];
    return { source, background };
  }

  function makeArtwork(item, fractal, compact) {
    const artwork = document.createElement('span');
    artwork.className = 'market-art';
    const graph = fractal ? LOCAL_FRACTAL_GRAPH : LOCAL_ORDINAL_GRAPH;
    const local = graph?.nodes?.[item.id]?.local;
    const localImage = local?.type === 'image-content' && artworkUrl(local.path);
    if (fractal && !compact && local?.type === 'html-content') {
      const frame = artworkFrame(local.path, true);
      frame.loading = 'lazy';
      frame.setAttribute('aria-hidden', 'true');
      artwork.append(frame);
      return artwork;
    }
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    const fallback = fractal ? `${FRACTAL_CONTENT_URL}/${item.id}`
      : `https://renders.satflow.com/v3/i/${item.id}/400.webp`;
    artwork.classList.toggle('market-pixel-art', !fractal);
    image.addEventListener('load', () => {
      if (Math.max(image.naturalWidth, image.naturalHeight) <= 128) artwork.classList.add('market-pixel-art');
    });
    image.addEventListener('error', () => {
      if (image.src !== fallback) {
        image.src = fallback;
        return;
      }
      artwork.replaceChildren();
      if (!compact) artwork.textContent = 'Artwork unavailable';
    });
    artwork.append(image);
    if (!fractal && bundledHtml.test(local?.path ?? '') && local.type === 'html-content') {
      nativeDuckThumbnail(local.path).then(({ source, background }) => {
        if (source && background) artwork.style.backgroundColor = background;
        image.src = source || fallback;
      }).catch(() => { image.src = fallback; });
    } else {
      image.src = localImage || fallback;
    }
    return artwork;
  }

  function activityAge(timestamp) {
    const hours = Math.floor((Date.now() - timestamp) / 3_600_000);
    if (hours < 1) return 'Just now';
    if (hours < 24) return relativeTime.format(-hours, 'hour');
    return relativeTime.format(-Math.floor(hours / 24), 'day');
  }

  function activityDetails(link, item, fractal, title) {
    const time = document.createElement('time');
    time.dateTime = new Date(item.timestamp).toISOString();
    time.title = date.format(item.timestamp);
    time.textContent = activityAge(item.timestamp);
    const kind = textSpan(activityLabels[item.event], 'market-event');
    kind.dataset.event = item.event;
    const price = textSpan(hasPrice(item) ? marketPrice(item, fractal) : '—', 'market-price');
    const parties = document.createElement('span');
    parties.className = 'market-parties';
    for (const [index, address] of [item.from, item.to].entries()) {
      if (typeof address !== 'string' || !address) continue;
      if (index && parties.childElementCount) parties.append(textSpan(' → '));
      const short = textSpan(`${address.slice(0, 3)}…${address.slice(-3)}`);
      short.title = address;
      short.setAttribute('aria-label', `${index ? 'Buyer' : 'Seller'} ${address}`);
      parties.append(short);
    }
    link.append(time, makeArtwork(item, fractal, true), title, kind, price, parties);
  }

  function card(item, fractal, activity) {
    const listItem = document.createElement('li');
    const link = document.createElement('a');
    link.className = activity ? 'market-activity-row' : 'market-card';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (activity && txPattern.test(item.txid ?? '')) {
      link.href = `https://${fractal ? 'mempool.fractalbitcoin.io' : 'mempool.space'}/tx/${item.txid}`;
    } else {
      link.href = fractal ? `${FRACTAL_EXPLORER_URL}/${item.id}` : `https://www.satflow.com/ordinal/${item.id}`;
    }
    const title = document.createElement('strong');
    title.className = 'market-item-name';
    title.textContent = (typeof item.name === 'string' && item.name.trim())
      || getCollectionMetadata(item.id, fractal ? 'fractals' : 'ordinals')?.name
      || `#${item.number ?? item.id.slice(0, 8)}`;
    if (activity) {
      activityDetails(link, item, fractal, title);
    } else {
      const meta = document.createElement('span');
      meta.className = 'market-card-meta';
      const label = hasPrice(item) ? marketPrice(item, fractal) : item.unlisted ? 'Unlisted' : 'Listing status unavailable';
      const price = textSpan(label, hasPrice(item) ? 'market-price' : 'market-unlisted');
      meta.append(title, price);
      if (item.lotSize > 1) meta.append(textSpan(`Lot of ${item.lotSize} items`, 'market-unlisted'));
      link.append(makeArtwork(item, fractal, false), meta);
    }
    listItem.append(link);
    return listItem;
  }

  function selection(slug) {
    if (!traitSelections.has(slug)) traitSelections.set(slug, new Map());
    return traitSelections.get(slug);
  }

  function filterItems(items, picked) {
    if (!items || !picked.size) return items;
    return items.filter(item => [...picked].every(([type, values]) =>
      item.attributes?.some(trait => trait.trait_type === type && values.has(trait.value))));
  }

  function renderTraits(slug, data, activity, picked) {
    traits.hidden = activity || !data?.facets?.size;
    if (traits.hidden) return;
    const count = [...picked.values()].reduce((total, values) => total + values.size, 0);
    traitCount.textContent = count ? `(${count})` : '';
    clearTraits.hidden = count === 0;
    if (renderedFacets === data.facets && renderedCollection === slug) return;
    if (renderedCollection) {
      expandedTraits.set(renderedCollection, new Set([...traitGroups.querySelectorAll('details[open]')]
        .map(group => group.dataset.trait)));
    }
    renderedFacets = data.facets;
    renderedCollection = slug;
    const expanded = expandedTraits.get(slug) ?? new Set();
    traitGroups.replaceChildren();
    for (const [type, values] of data.facets) {
      const group = document.createElement('details');
      group.className = 'wallet-trait-group';
      group.dataset.trait = type;
      group.open = expanded.has(type) || picked.has(type);
      const summary = document.createElement('summary');
      summary.textContent = type;
      const options = document.createElement('div');
      for (const [value, floor] of [...values].sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))) {
        const label = document.createElement('label');
        label.className = 'wallet-trait-option market-trait-option';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = picked.get(type)?.has(value) ?? false;
        const floorLabel = !data.floorsAvailable ? 'Unavailable'
          : Number.isFinite(floor) ? marketPrice({price: floor}, slug === fractalCollection) : 'No listings';
        const quote = textSpan(floorLabel, 'market-trait-floor');
        quote.classList.toggle('has-floor', data.floorsAvailable && Number.isFinite(floor));
        checkbox.addEventListener('change', () => {
          const values = picked.get(type) ?? new Set();
          if (checkbox.checked) values.add(value);
          else values.delete(value);
          if (values.size) picked.set(type, values);
          else picked.delete(type);
          cache.get(`${slug}:items`).visible = pageSize;
          render();
        });
        label.append(checkbox, textSpan(value), quote);
        options.append(label);
      }
      group.append(summary, options);
      traitGroups.append(group);
    }
  }

  function render() {
    const slug = selected.dataset.market;
    const fractal = slug === fractalCollection;
    const source = fractal ? 'UniSat' : 'Satflow';
    const activity = view === 'activity';
    const state = cache.get(`${slug}:${view}`);
    const picked = selection(slug);
    const items = activity ? state?.data?.items : filterItems(state?.data?.items, picked);
    renderTraits(slug, state?.data, activity, picked);
    sourceLink.href = fractal ? unisatCollection(view) : satflowCollection(slug);
    sourceLink.textContent = `Open ${source}`;
    entries.setAttribute('aria-label', activity ? 'Market activity feed' : 'Collection items');
    entries.classList.toggle('market-grid', !activity);
    entries.classList.toggle('market-feed', activity);
    const visibleItems = items?.slice(0, state.visible ?? pageSize) ?? [];
    entries.replaceChildren(...visibleItems.map(item => card(item, fractal, activity)));
    more.hidden = !items || visibleItems.length >= items.length;
    const count = more.hidden ? items?.length : `${visibleItems.length} of ${items.length}`;
    status.textContent = !items
      ? (state?.error ? `${source} data unavailable. Open the marketplace to check directly.` : `Loading from ${source}…`)
      : items.length === 0
        ? (!activity && picked.size ? 'No items match these traits.' : `No ${activity ? 'activity' : 'items'} available from ${source}.`)
        : `${source} · ${count} ${activity ? 'events · newest first' : 'items · listed first'}`;
    if (state?.data?.incomplete) status.textContent += ' · Some market data is unavailable';
    if (items && state.error) status.textContent += ` · Last checked ${date.format(state.checked)} · refresh unavailable`;
  }

  function refresh() {
    const slug = selected.dataset.market;
    const requestedView = view;
    const key = `${slug}:${requestedView}`;
    const state = cache.get(key) ?? {};
    cache.set(key, state);
    if (!state.pending && Date.now() - (state.checked ?? 0) >= ttl) {
      const request = requestedView === 'activity' ? loadActivity(slug) : loadItems(slug);
      state.pending = request
        .then(data => {
          if (!data.incomplete || !state.data) state.data = data;
          state.checked = Date.now();
          state.error = data.incomplete && !state.data.incomplete;
        })
        .catch(() => { state.error = true; })
        .finally(() => {
          state.pending = null;
          if (dialog.open && selected.dataset.market === slug && view === requestedView) render();
        });
    }
    render();
  }

  function select(tab) {
    selected = tab;
    tabs.forEach(candidate => {
      candidate.setAttribute('aria-selected', String(candidate === selected));
      candidate.tabIndex = candidate === selected ? 0 : -1;
    });
    document.getElementById('market-panel').setAttribute('aria-labelledby', tab.id);
    refresh();
  }

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', event => {
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(tabs[next]);
      tabs[next].focus();
    });
  }
  views.forEach(button => button.addEventListener('click', () => {
    view = button.dataset.marketView;
    views.forEach(candidate => candidate.setAttribute('aria-pressed', String(candidate === button)));
    refresh();
  }));
  clearTraits.addEventListener('click', () => {
    const slug = selected.dataset.market;
    selection(slug).clear();
    cache.get(`${slug}:items`).visible = pageSize;
    for (const checkbox of traitGroups.querySelectorAll('input:checked')) checkbox.checked = false;
    traits.querySelector('summary').focus();
    render();
  });
  more.addEventListener('click', () => {
    const state = cache.get(`${selected.dataset.market}:${view}`);
    const firstNewItem = state.visible ?? pageSize;
    state.visible = firstNewItem + pageSize;
    render();
    entries.children[firstNewItem]?.firstElementChild.focus();
  });
  document.getElementById('market-trigger').addEventListener('click', () => {
    dialog.showModal();
    refresh();
  });
})();
