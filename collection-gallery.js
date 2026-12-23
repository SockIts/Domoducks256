(() => {
  const PAGE_SIZE = 20;
  const WALLET_PAGE_SIZE = 50;
  const PUBLIC_PAGE_SIZE = 500;
  const BITCOIN = 'BITCOIN_MAINNET';
  const FRACTAL = 'FRACTAL_BITCOIN_MAINNET';
  const bitcoinAddress = /^(?:bc1[0-9a-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
  const publicAddressPattern = /^(?:bc1[023456789acdefghjklmnpqrstuvwxyz]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
  const indexers = {
    [BITCOIN]: 'https://open-api.unisat.io',
    [FRACTAL]: 'https://open-api-fractal.unisat.io'
  };
  const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const balanceFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
  const chainNames = {
    [BITCOIN]: 'Bitcoin Mainnet',
    [FRACTAL]: 'Fractal Bitcoin Mainnet'
  };
  const byId = id => document.getElementById('wallet-' + id);
  const dialog = byId('dialog');
  const trigger = byId('trigger');
  const status = byId('status');
  const connectButton = byId('connect');
  const refreshButton = byId('refresh');
  const switchButton = byId('switch');
  const grid = byId('grid');
  const search = byId('search');
  const traitsPanel = byId('traits');
  const selectedTraits = new Map();
  const galleryCatalogs = new Map();
  const catalogRequests = new Map();
  const catalogErrors = new Set();
  if (matchMedia('(max-width: 640px)').matches) traitsPanel.open = false;
  const lookup = byId('lookup');
  const lookupInput = byId('lookup-input');
  const filterButtons = Array.from(byId('filters').querySelectorAll('button'));
  const tabs = Array.from(byId('tabs').querySelectorAll('[role="tab"]'), button => ({
    button,
    key: button.dataset.collection,
    label: button.textContent,
    chain: button.dataset.collection === 'indelibly' ? FRACTAL : BITCOIN
  }));

  let activeTab = tabs[0];
  let choseTab = false;
  let provider;
  let address = '';
  let publicAddress = '';
  let lookupRequest;
  let walletChain;
  let holdings = new Map();
  let catalog = [];
  let filter = 'all';
  let page = 0;
  let revision = 0;
  let connecting = false;
  let switching = false;
  let ready = false;
  let message = 'Connect UniSat to see your holdings.';
  let switchNotice = '';
  let balanceRequest;
  let quaqBalance;
  let balanceUnavailable = false;
  let balanceCheckedAt;

  const compareDucks = (a, b) =>
    (a.node.number ?? Infinity) - (b.node.number ?? Infinity) || (a.label || '').localeCompare(b.label || '');
  function collectionDucks() {
    if (filter === 'all') {
      return (galleryCatalogs.get(activeTab.chain) ?? []).filter(duck => duck.collection === activeTab.key && duck.checklist !== false);
    }
    if (!ready || walletChain !== activeTab.chain) return [];
    const source = filter === 'owned' ? holdings.values() : catalog;
    return [...source].filter(duck => duck.collection === activeTab.key &&
      (filter === 'owned' || (duck.checklist !== false && !holdings.has(duck.id))));
  }

  function ensureGalleryCatalog(chain) {
    if (galleryCatalogs.has(chain) || catalogRequests.has(chain)) return;
    catalogErrors.delete(chain);
    const request = loadCollectionIndex(chain).then(index => {
      galleryCatalogs.set(chain, [...index.values()].sort(compareDucks));
    }).catch(() => {
      catalogErrors.add(chain);
    }).finally(() => {
      catalogRequests.delete(chain);
      if (dialog.open && activeTab.chain === chain) render();
    });
    catalogRequests.set(chain, request);
  }

  function matchesFilters(duck) {
    const query = search.value.trim().toLowerCase();
    if (query && ![duck.metadata?.name, duck.label, duck.node.number, duck.id]
      .some(value => String(value ?? '').toLowerCase().includes(query.replace(/^#/, '')))) return false;
    const attributes = duck.metadata?.attributes ?? [];
    for (const [trait, values] of selectedTraits) {
      if (!attributes.some(attribute => attribute.trait_type === trait && values.has(attribute.value))) return false;
    }
    return true;
  }

  function renderTraitFilters() {
    const groups = byId('trait-groups');
    const expanded = new Set([...groups.querySelectorAll('details[open]')].map(group => group.dataset.trait));
    const facets = new Map();
    for (const duck of collectionDucks()) {
      for (const {trait_type, value} of duck.metadata?.attributes ?? []) {
        if (!facets.has(trait_type)) facets.set(trait_type, new Map());
        const values = facets.get(trait_type);
        values.set(value, (values.get(value) ?? 0) + 1);
      }
    }
    groups.replaceChildren();
    const active = [...selectedTraits.values()].reduce((sum, values) => sum + values.size, 0);
    byId('trait-count').textContent = active ? `(${active})` : '';
    byId('clear-traits').hidden = active === 0 && !search.value;
    if (!facets.size) {
      groups.textContent = gridReady() ? 'No traits available for these inscriptions.' : '';
      return;
    }
    for (const [trait, values] of facets) {
      const group = document.createElement('details');
      group.className = 'wallet-trait-group';
      group.dataset.trait = trait;
      group.open = expanded.has(trait) || selectedTraits.has(trait);
      const summary = document.createElement('summary');
      summary.textContent = trait;
      const options = document.createElement('div');
      for (const [value, count] of [...values].sort(([a], [b]) => a.localeCompare(b, undefined, {numeric: true}))) {
        const label = document.createElement('label');
        label.className = 'wallet-trait-option';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = selectedTraits.get(trait)?.has(value) ?? false;
        input.addEventListener('change', () => {
          const picked = selectedTraits.get(trait) ?? new Set();
          if (input.checked) picked.add(value);
          else picked.delete(value);
          if (picked.size) selectedTraits.set(trait, picked);
          else selectedTraits.delete(trait);
          page = 0;
          renderPage();
        });
        const name = document.createElement('span');
        name.textContent = value;
        const amount = document.createElement('small');
        amount.textContent = count.toLocaleString();
        label.append(input, name, amount);
        options.append(label);
      }
      group.append(summary, options);
      groups.append(group);
    }
  }

  function gridReady() {
    return filter === 'all' ? galleryCatalogs.has(activeTab.chain) : ready && walletChain === activeTab.chain;
  }

  function renderPage() {
    grid.replaceChildren();
    const source = collectionDucks();
    const visible = source.filter(matchesFilters);
    const scoped = selectedTraits.size > 0 || search.value.trim() !== '';
    const active = [...selectedTraits.values()].reduce((sum, values) => sum + values.size, 0);
    byId('trait-count').textContent = active ? `(${active})` : '';
    byId('clear-traits').hidden = !scoped;
    const viewLabel = {all: 'Collection inscriptions', owned: 'Owned inscriptions', missing: 'Missing inscriptions'};
    grid.setAttribute('aria-label', viewLabel[filter]);
    if (gridReady()) {
      const count = visible.length.toLocaleString();
      status.textContent = scoped ? `${count} of ${source.length.toLocaleString()} inscriptions match your filters`
        : filter === 'all' ? `${count} inscriptions`
          : filter === 'missing' ? `${count} missing from this address in the indexed collection`
            : visible.length ? `${count} ${visible.length === 1 ? 'inscription' : 'inscriptions'} held by this address`
              : 'This address holds no inscriptions in this collection.';
    }
    const start = page * PAGE_SIZE;
    for (const duck of visible.slice(start, start + PAGE_SIZE)) {
      const item = document.createElement('li');
      const card = document.createElement('button');
      card.className = 'wallet-card';
      card.type = 'button';
      card.addEventListener('click', () => {
        dialog.close();
        const target = duck.collection === 'indelibly' ? 'fractals' : 'ordinals';
        document.getElementById('network-toggle').value = target;
        if (network !== target) {
          network = target;
          familyRecords.clear();
        }
        buildTree(duck.id, { restoreFocus: true });
      });

      const art = document.createElement('span');
      art.className = 'wallet-art';
      const html = duck.node.local?.type === 'html-content';
      const base = duck.collection === 'indelibly' ? FRACTAL_CONTENT_URL : 'https://ordinals.com/content';
      const source = duck.node.local?.path || `${base}/${duck.id}`;
      const media = html ? artworkFrame(source, true) : document.createElement('img');
      media.loading = 'lazy';
      if (html) {
        media.setAttribute('aria-hidden', 'true');
      } else {
        media.alt = '';
        media.src = artworkUrl(source) || unavailableArtwork;
      }
      art.append(media);

      const details = document.createElement('span');
      details.className = 'wallet-card-details';
      const title = document.createElement('strong');
      const number = duck.node.number == null ? '' : `#${duck.node.number}`;
      title.textContent = duck.metadata?.name || duck.label || number || `${duck.id.slice(0, 10)}…`;
      details.append(title);
      if (number && title.textContent !== number) {
        const subtitle = document.createElement('small');
        subtitle.textContent = number;
        details.append(subtitle);
      }
      card.append(art, details);
      item.append(card);
      grid.append(item);
    }

    const pages = Math.ceil(visible.length / PAGE_SIZE);
    byId('pagination').hidden = pages <= 1;
    byId('page').textContent = pages > 1 ? `Page ${page + 1} of ${pages}` : '';
    byId('prev').disabled = page === 0;
    byId('next').disabled = page >= pages - 1;
  }

  function renderWalletButton() {
    const connected = Boolean(address);
    const label = byId('trigger-label');
    byId('trigger-disconnect').hidden = !connected;
    trigger.toggleAttribute('data-connected', connected);
    if (!connected) {
      label.textContent = 'Connect UniSat';
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-controls', dialog.id);
      trigger.removeAttribute('aria-label');
      trigger.removeAttribute('title');
      return;
    }
    const hasBalance = quaqBalance !== undefined;
    label.textContent = balanceLabel();
    trigger.removeAttribute('aria-haspopup');
    trigger.removeAttribute('aria-controls');
    const description = hasBalance ? `${quaqBalance} QUAQ on Bitcoin Mainnet` : label.textContent;
    trigger.setAttribute('aria-label', `Disconnect wallet (${description})`);
    trigger.title = description;
  }

  function balanceLabel() {
    if (quaqBalance === undefined) return balanceUnavailable ? '$QUAQ unavailable' : 'Loading $QUAQ…';
    const amount = Number(quaqBalance) > 0 && Number(quaqBalance) < 0.0001
      ? '<0.0001' : balanceFormat.format(quaqBalance);
    return `${amount} $QUAQ`;
  }

  function renderBalance() {
    renderWalletButton();
    const balanceStatus = byId('balance-status');
    const checked = balanceCheckedAt
      ? `${balanceUnavailable ? 'Last checked' : 'UniSat checked'} ${timestamp.format(balanceCheckedAt)}`
      : '';
    balanceStatus.textContent = [balanceLabel(), 'Bitcoin Mainnet', checked,
      balanceUnavailable && checked ? 'Refresh unavailable' : ''].filter(Boolean).join(' · ');
  }

  function resetQuaqBalance() {
    balanceRequest?.abort();
    balanceRequest = undefined;
    balanceCheckedAt = undefined;
    quaqBalance = undefined;
    balanceUnavailable = false;
  }

  async function refreshQuaqBalance(account) {
    if (balanceRequest) return;
    if (!bitcoinAddress.test(account)) {
      balanceUnavailable = true;
      renderBalance();
      return;
    }
    const controller = new AbortController();
    balanceRequest = controller;
    try {
      const url = `https://open-api.unisat.io/v1/indexer/address/${encodeURIComponent(account)}/brc20/quaq/info`;
      const response = await fetch(url, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)])
      });
      if (!response.ok) throw new Error('QUAQ balance lookup unavailable');
      const result = await response.json();
      const total = String(result.data?.overallBalance);
      if (result.code !== 0 || !/^\d+(\.\d+)?$/.test(total)) throw new Error('Invalid QUAQ balance');
      if (balanceRequest === controller) {
        quaqBalance = total;
        balanceCheckedAt = new Date();
        balanceUnavailable = false;
      }
    } catch {
      if (balanceRequest === controller) balanceUnavailable = true;
    } finally {
      if (balanceRequest === controller) {
        balanceRequest = undefined;
        renderBalance();
      }
    }
  }

  function render(nextMessage = message) {
    message = nextMessage;
    const account = address || publicAddress;
    const wrongChain = Boolean(filter !== 'all' && address && walletChain && walletChain !== activeTab.chain);
    renderBalance();
    lookup.hidden = Boolean(address);
    byId('lookup-submit').disabled = connecting;
    byId('account').hidden = !account;
    byId('address').textContent = account;
    byId('network').textContent = publicAddress
      ? `Public lookup · ${chainNames[activeTab.chain]}`
      : chainNames[walletChain] || 'UniSat address';
    byId('disconnect').hidden = !address;
    byId('clear-lookup').hidden = !publicAddress;
    traitsPanel.hidden = !gridReady();
    search.disabled = !gridReady();
    for (const button of filterButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.walletFilter === filter));
      button.hidden = button.dataset.walletFilter !== 'all' && !account;
    }
    switchButton.hidden = !wrongChain || typeof provider?.switchChain !== 'function';
    switchButton.disabled = switching;
    switchButton.textContent = `Switch to ${chainNames[activeTab.chain]}`;

    for (const tab of tabs) {
      const selected = tab === activeTab;
      const count = [...holdings.values()].filter(duck => duck.collection === tab.key).length;
      tab.button.textContent = ready && tab.chain === walletChain ? `${tab.label} (${count})` : tab.label;
      tab.button.setAttribute('aria-selected', String(selected));
      tab.button.tabIndex = selected ? 0 : -1;
    }
    byId('panel').setAttribute('aria-labelledby', activeTab.button.id);
    if (wrongChain) {
      status.textContent = switchNotice || `Switch UniSat to ${chainNames[activeTab.chain]} to view ${activeTab.label}.`;
    } else if (filter === 'all' && !gridReady()) {
      status.textContent = catalogErrors.has(activeTab.chain)
        ? 'The collection is unavailable. Reopen the drawer to retry.' : 'Loading the collection…';
    } else if (!gridReady()) {
      status.textContent = message;
    }
    renderTraitFilters();
    renderPage();
  }

  function selectTab(tab) {
    choseTab = true;
    const chainChanged = activeTab.chain !== tab.chain;
    activeTab = tab;
    page = 0;
    switchNotice = '';
    selectedTraits.clear();
    search.value = '';
    if (filter === 'all') ensureGalleryCatalog(tab.chain);
    if (filter !== 'all' && publicAddress && chainChanged) loadHoldings(publicAddress, tab.chain);
    else render();
  }

  function clearHoldings() {
    holdings = new Map();
    catalog = [];
    page = 0;
    walletChain = undefined;
    switchNotice = '';
    ready = false;
  }

  function disconnect() {
    revision++;
    provider?.removeListener?.('accountsChanged', handleAccountsChanged);
    provider?.removeListener?.('networkChanged', handleNetworkChanged);
    provider?.removeListener?.('chainChanged', handleNetworkChanged);
    provider = undefined;
    address = '';
    filter = 'all';
    selectedTraits.clear();
    search.value = '';
    if (dialog.open) ensureGalleryCatalog(activeTab.chain);
    resetQuaqBalance();
    clearHoldings();
    refreshButton.disabled = false;
    connectButton.hidden = false;
    render('Connect UniSat to see your holdings.');
  }

  function handleAccountsChanged(accounts) {
    if (accounts?.[0]) loadHoldings(accounts[0]);
    else disconnect();
  }

  function handleNetworkChanged() {
    refresh();
  }

  async function getWalletChain(wallet) {
    if (typeof wallet.getChain === 'function') return (await wallet.getChain())?.enum || 'unsupported';
    return (await wallet.getNetwork()) === 'livenet' ? BITCOIN : 'unsupported';
  }

  async function loadCollectionIndex(chain) {
    const index = new Map();
    await loadCollectionMetadata();
    if (chain === FRACTAL) {
      const graph = await loadFractalGraph();
      const root = graph.nodes?.[graph.roots?.inscription5050];
      const catalogId = graph.roots?.commemorativeCatalog;
      if (!root?.children?.includes(catalogId)) {
        throw new Error('The Indelibly index is missing its catalog.');
      }
      const catalogIds = new Set(root.children);
      for (const [id, node] of Object.entries(graph.nodes)) {
        if (catalogIds.has(id)) continue;
        const label = node.commemorativeEdition ? `Commemorative ${node.commemorativeEdition}/256` : '';
        const metadata = getCollectionMetadata(id, 'fractals');
        index.set(id, { id, node, collection: 'indelibly', label, metadata, checklist: Boolean(metadata || node.commemorativeEdition) });
      }
      return index;
    }

    const graph = await loadOrdinalGraph();
    const origin = graph.nodes?.[DEFAULT_ORDINALS_ID];
    if (origin?.number === 256) {
      index.set(DEFAULT_ORDINALS_ID, { id: DEFAULT_ORDINALS_ID, node: origin, collection: 'domoducks', label: 'Origin duck', metadata: getCollectionMetadata(DEFAULT_ORDINALS_ID, 'ordinals'), checklist: false });
    }
    for (const { key } of tabs.filter(tab => tab.chain === BITCOIN)) {
      const ids = graph.collections?.[key];
      if (!Array.isArray(ids) || !ids.length) throw new Error('The collection index is incomplete.');
      for (const id of ids) {
        const node = graph.nodes?.[id];
        if (!node) throw new Error('The collection index is incomplete.');
        index.set(id, { id, node, collection: key, metadata: getCollectionMetadata(id, 'ordinals') });
      }
    }
    return index;
  }

  async function readOwnedInscriptions(readPage, collectionIndex, walletAddress, current) {
    const owned = new Map();
    const seen = new Set();
    let cursor = 0;
    let reportedTotal;
    while (current()) {
      const { list, total } = await readPage(cursor);
      if (!current()) return owned;
      if (!Array.isArray(list) || !Number.isSafeInteger(total) || total < 0 ||
          (reportedTotal !== undefined && reportedTotal !== total) || cursor + list.length > total ||
          (!list.length && cursor < total)) {
        throw new Error('UniSat returned an incomplete inscription list.');
      }
      reportedTotal = total;
      for (const inscription of list) {
        const id = inscription?.inscriptionId?.toLowerCase();
        if (!id || seen.has(id) || (inscription.address && inscription.address !== walletAddress)) {
          throw new Error('UniSat returned an inconsistent inscription list.');
        }
        seen.add(id);
        const duck = collectionIndex.get(id);
        if (!duck) continue;
        const number = inscription.inscriptionNumber;
        if (duck.node.commemorativeOnly && duck.node.number == null && /^-?\d+$/.test(String(number))) {
          duck.node.number = Number(number);
        }
        owned.set(id, duck);
      }
      cursor += list.length;
      if (cursor >= total) return owned;
    }
    return owned;
  }

  async function readPublicPage(account, chain, cursor, signal) {
    const url = `${indexers[chain]}/v1/indexer/address/${encodeURIComponent(account)}/inscription-data?cursor=${cursor}&size=${PUBLIC_PAGE_SIZE}`;
    const request = () => fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)])
    });
    let response = await request();
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const delay = !retryAfter ? 1500 : /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      if (Number.isFinite(delay) && delay <= 5000) {
        await new Promise(resolve => setTimeout(resolve, Math.max(delay, 500)));
        signal.throwIfAborted();
        response = await request();
      }
    }
    if (!response.ok) throw new Error('UniSat index unavailable');
    const { code, data } = await response.json();
    if (code !== 0 || data?.cursor !== cursor) throw new Error('Invalid inscription index page');
    return { list: data.inscription, total: data.total };
  }

  async function loadHoldings(account, publicChain) {
    const request = ++revision;
    const current = () => request === revision;
    const wallet = provider;
    lookupRequest?.abort();
    lookupRequest = publicChain ? new AbortController() : undefined;
    const signal = lookupRequest?.signal;
    if (!publicChain) {
      if (address !== account) resetQuaqBalance();
      address = account;
      connectButton.hidden = true;
    }
    refreshQuaqBalance(account);
    clearHoldings();
    refreshButton.disabled = true;
    render(publicChain ? 'Looking up inscriptions…' : 'Looking up your holdings…');
    try {
      const chain = publicChain || await getWalletChain(wallet);
      if (!current()) return;
      walletChain = chain;
      if (!chainNames[chain]) {
        render('Select Bitcoin Mainnet or Fractal Bitcoin Mainnet in UniSat.');
        return;
      }
      if (!publicChain && !choseTab && chain === FRACTAL) activeTab = tabs.find(tab => tab.chain === FRACTAL);
      render();
      const collectionIndex = await loadCollectionIndex(chain);
      const readPage = publicChain
        ? cursor => readPublicPage(account, chain, cursor, signal)
        : cursor => wallet.getInscriptions(cursor, WALLET_PAGE_SIZE);
      const owned = await readOwnedInscriptions(readPage, collectionIndex, account, current);
      if (!current()) return;
      if (!publicChain) {
        const [accounts, latestChain] = await Promise.all([wallet.getAccounts(), getWalletChain(wallet)]);
        if (!current()) return;
        if (accounts?.[0] !== account || latestChain !== chain) {
          handleAccountsChanged(accounts);
          return;
        }
      }
      catalog = [...collectionIndex.values()].sort(compareDucks);
      holdings = new Map([...owned.values()].sort(compareDucks).map(duck => [duck.id, duck]));
      ready = true;
      render();
    } catch {
      if (current()) render(publicChain
        ? 'UniSat could not complete this address lookup. Select Refresh to try again.'
        : 'Could not load your holdings. Select Refresh to try again.');
    } finally {
      if (current()) refreshButton.disabled = false;
    }
  }

  async function refresh() {
    if (publicAddress) return loadHoldings(publicAddress, activeTab.chain);
    const wallet = provider;
    const request = ++revision;
    clearHoldings();
    refreshButton.disabled = true;
    render('Looking up your holdings…');
    try {
      const accounts = await wallet.getAccounts();
      if (request === revision) handleAccountsChanged(accounts);
    } catch {
      if (request === revision) {
        render('Could not read your UniSat account. Select Refresh to try again.');
        refreshButton.disabled = false;
      }
    }
  }

  async function connect() {
    if (connecting || address) return;
    const wallet = window.unisat;
    connectButton.hidden = true;
    byId('install').hidden = true;
    if (!wallet) {
      render('Install or open the UniSat browser extension, then try again.');
      byId('install').hidden = false;
      connectButton.hidden = false;
      return;
    }

    connecting = true;
    render('Allow UniSat to share your public wallet address.');
    try {
      const accounts = await wallet.requestAccounts();
      if (!accounts?.[0]) throw new Error('No UniSat account selected.');
      publicAddress = '';
      lookupInput.value = '';
      filter = 'owned';
      selectedTraits.clear();
      search.value = '';
      provider = wallet;
      wallet.on?.('accountsChanged', handleAccountsChanged);
      wallet.on?.('networkChanged', handleNetworkChanged);
      wallet.on?.('chainChanged', handleNetworkChanged);
      handleAccountsChanged(accounts);
    } catch (error) {
      if (!publicAddress) disconnect();
      connectButton.hidden = false;
      render(error?.code === 4001
        ? 'Connection declined. Select Connect UniSat to try again.'
        : 'Could not connect to UniSat. Unlock the extension and try again.');
    } finally {
      connecting = false;
      render();
    }
  }

  function openDrawer() {
    if (!dialog.open) dialog.showModal();
  }

  byId('collection').addEventListener('click', () => {
    openDrawer();
    if (filter === 'all') ensureGalleryCatalog(activeTab.chain);
    if (address && filter !== 'all') refresh();
    else render();
  });
  trigger.addEventListener('click', () => {
    if (address) {
      disconnectWallet();
    } else {
      openDrawer();
      connect();
    }
  });
  dialog.addEventListener('close', async () => {
    // Keep the artwork visible until the drawer finishes sliding out.
    await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
    if (!dialog.open) grid.replaceChildren();
  });
  if (!('closedBy' in dialog)) {
    dialog.addEventListener('click', event => {
      if (event.target === dialog && event.clientX > dialog.getBoundingClientRect().right) dialog.close();
    });
  }
  for (const tab of tabs) {
    tab.button.addEventListener('click', () => selectTab(tab));
    tab.button.addEventListener('keydown', event => {
      const index = tabs.indexOf(tab);
      const destinations = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1
      };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      const next = tabs[destinations[event.key]];
      selectTab(next);
      next.button.focus();
    });
  }
  switchButton.addEventListener('click', async () => {
    if (switching) return;
    const wallet = provider;
    const { chain } = activeTab;
    switching = true;
    switchNotice = 'Approve the network switch in UniSat.';
    render();
    try {
      await wallet.switchChain(chain);
      if (provider === wallet) await refresh();
    } catch {
      if (provider === wallet && activeTab.chain === chain) {
        switchNotice = `Switch to ${chainNames[chain]} in UniSat, then select Refresh.`;
      }
    } finally {
      switching = false;
      render();
    }
  });
  window.addEventListener('focus', () => {
    if (!address || switching || connecting) return;
    if (dialog.open && !refreshButton.disabled) refresh();
    else refreshQuaqBalance(address);
  });
  lookupInput.addEventListener('input', () => lookupInput.setCustomValidity(''));
  lookup.addEventListener('submit', event => {
    event.preventDefault();
    if (address || connecting) return;
    const value = lookupInput.value.trim();
    const account = value.startsWith('BC1') && value === value.toUpperCase() ? value.toLowerCase() : value;
    if (!publicAddressPattern.test(account)) {
      lookupInput.setCustomValidity('Enter a public Bitcoin or Fractal mainnet address.');
      lookupInput.reportValidity();
      return;
    }
    if (publicAddress !== account) resetQuaqBalance();
    lookupInput.value = account;
    publicAddress = account;
    filter = 'owned';
    selectedTraits.clear();
    search.value = '';
    loadHoldings(account, activeTab.chain);
  });
  byId('clear-lookup').addEventListener('click', () => {
    revision++;
    lookupRequest?.abort();
    lookupRequest = undefined;
    publicAddress = '';
    lookupInput.value = '';
    filter = 'all';
    selectedTraits.clear();
    search.value = '';
    ensureGalleryCatalog(activeTab.chain);
    resetQuaqBalance();
    clearHoldings();
    render('Connect UniSat to see your holdings.');
    lookupInput.focus();
  });
  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      filter = button.dataset.walletFilter;
      page = 0;
      selectedTraits.clear();
      if (filter === 'all') ensureGalleryCatalog(activeTab.chain);
      if (filter !== 'all' && publicAddress && walletChain !== activeTab.chain) loadHoldings(publicAddress, activeTab.chain);
      else render();
    });
  }
  search.addEventListener('input', () => { page = 0; renderPage(); });
  byId('clear-traits').addEventListener('click', () => {
    selectedTraits.clear();
    search.value = '';
    page = 0;
    renderTraitFilters();
    renderPage();
    search.focus();
  });
  connectButton.addEventListener('click', connect);
  refreshButton.addEventListener('click', refresh);
  async function disconnectWallet() {
    const wallet = provider;
    disconnect();
    if (typeof wallet?.disconnect === 'function') {
      connecting = true;
      connectButton.disabled = true;
      try {
        await wallet.disconnect();
      } catch {
        render('Disconnected from My collection. Manage site access in the UniSat extension.');
      } finally {
        connecting = false;
        connectButton.disabled = false;
      }
    }
    if (dialog.open) connectButton.focus();
  }
  byId('disconnect').addEventListener('click', disconnectWallet);
  byId('prev').addEventListener('click', () => { page--; renderPage(); });
  byId('next').addEventListener('click', () => { page++; renderPage(); });
})();
