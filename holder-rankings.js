(() => {
  const byId = id => document.getElementById('holder-' + id);
  const dialog = byId('dialog');
  const tabs = Array.from(byId('tabs').querySelectorAll('[role="tab"]'));
  const walletPattern = /^(?:bc1[0-9a-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
  const quaqEndpoint = 'https://open-api.unisat.io/v1/indexer/brc20/quaq/holders?start=0&limit=25';
  const quaqSupply = Number(document.getElementById('quaq-supply').dataset.supply);
  const sliceColors = ['#ff9b72', '#84b8f5', '#6fcea9', '#e6bf69', '#be9aeb', '#f08cab', '#5ec9d1', '#b4cb79'];
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
  const integer = new Intl.NumberFormat();
  const balance = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  let selected = tabs[0];
  let snapshot;
  let live;
  let quaqRequest;

  function makeAddressButton(address, label = address) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'holder-address';
    button.title = address;
    button.setAttribute('aria-label', `Look up ${address}`);
    button.textContent = label;
    button.addEventListener('click', async () => {
      if (!dialog.open) return;
      const collection = selected.dataset.holders;
      dialog.close();
      await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
      document.getElementById('wallet-lookup').dispatchEvent(new CustomEvent('lookup-holder', {
        detail: {address, collection}
      }));
    });
    return button;
  }

  function renderDistribution(data, isToken) {
    const distribution = byId('distribution');
    distribution.hidden = true;
    if (!data?.rows?.length) return;

    const supply = isToken ? quaqSupply : data.indexedItems;
    const leaders = data.rows.slice(0, sliceColors.length).map(({ address, amount }, index) => ({
      label: `${address.slice(0, 8)}…${address.slice(-6)}`,
      title: address,
      amount: Number(amount),
      color: sliceColors[index]
    }));
    const topAmount = leaders.reduce((total, entry) => total + entry.amount, 0);
    const unranked = Number((isToken ? data.programBalance : data.unassigned) || 0);
    const remainder = supply - topAmount - unranked;
    if (!Number.isFinite(remainder) || supply <= 0 || remainder < -0.000001) return;

    const slices = [...leaders];
    if (unranked > 0) {
      slices.push({ label: isToken ? 'BRC2.0 deposits' : 'No holder address', color: '#a18cab', amount: unranked });
    }
    if (remainder > 0) {
      slices.push({ label: isToken ? 'Other supply' : 'Other holders', color: '#535d6e', amount: remainder });
    }

    byId('distribution-title').textContent = `Top ${leaders.length} holders account for ${percent.format(topAmount / supply)} of supply`;
    const legend = byId('legend');
    legend.replaceChildren();
    let position = 0;
    const stops = slices.map(entry => {
      const start = position;
      position += entry.amount / supply * 100;
      const share = percent.format(entry.amount / supply);
      const item = document.createElement('li');
      const marker = document.createElement('span');
      marker.className = 'holder-legend-mark';
      marker.style.backgroundColor = entry.color;
      const label = entry.title
        ? makeAddressButton(entry.title, entry.label)
        : document.createElement('span');
      label.classList.add('holder-legend-label');
      if (!entry.title) label.textContent = entry.label;
      const value = document.createElement('span');
      value.className = 'holder-legend-share';
      value.textContent = share;
      item.append(marker, label, value);
      legend.append(item);
      return `${entry.color} ${start}% ${Math.min(position, 100)}%`;
    });
    byId('donut').style.backgroundImage = `conic-gradient(${stops.join(', ')})`;
    distribution.hidden = false;
  }

  function render() {
    const key = selected.dataset.holders;
    const isToken = key === 'quaq';
    const data = isToken && live ? live : snapshot?.[key];
    byId('unit').textContent = isToken ? 'Balance' : 'Inscriptions';
    byId('table-wrap').hidden = !data?.rows?.length;
    byId('rows').replaceChildren();
    renderDistribution(data, isToken);

    if (!data) {
      byId('status').textContent = snapshot == null ? 'Loading holder rankings…' : 'Holder rankings are unavailable.';
      return;
    }

    const metadata = [
      data === live ? 'UniSat live lookup' : 'UniSat saved snapshot',
      `${data === live ? 'Checked' : 'Captured'} ${timestamp.format(new Date(data.asOf))}`,
      data.height ? `Bitcoin block ${integer.format(data.height)}` : '',
      isToken ? '' : `${integer.format(data.holders)} holder addresses`
    ];
    if (data.programBalance) metadata.push(`${balance.format(data.programBalance)} QUAQ in BRC2.0 deposits excluded`);
    if (data.indexedItems) metadata.push(`${integer.format(data.indexedItems)} inscriptions checked`);
    if (data.unassigned) metadata.push(`${integer.format(data.unassigned)} without a holder address`);
    byId('status').textContent = metadata.filter(Boolean).join(' · ');

    for (const [index, { address, amount }] of data.rows.entries()) {
      const row = byId('rows').insertRow();
      row.insertCell().textContent = String(index + 1);
      const owner = makeAddressButton(address, '');
      const start = document.createElement('span');
      start.className = 'holder-address-start';
      start.textContent = address.slice(0, -6);
      const end = document.createElement('span');
      end.className = 'holder-address-end';
      end.textContent = address.slice(-6);
      owner.append(start, end);
      row.insertCell().append(owner);
      const value = row.insertCell();
      value.textContent = (isToken ? balance : integer).format(amount);
      if (isToken) value.title = `${amount} QUAQ`;
    }
  }

  function loadSnapshot() {
    if (snapshot !== undefined) return;
    // Reserve the request while it is in flight so repeated opens reuse it.
    snapshot = null;
    fetch('holders-snapshot.json', { signal: AbortSignal.timeout(8_000) })
      .then(response => {
        if (!response.ok) throw new Error('Snapshot unavailable');
        return response.json();
      })
      .then(data => { snapshot = data; })
      .catch(() => { snapshot = {}; })
      .finally(render);
  }

  function refreshQuaq() {
    if (quaqRequest || (live && Date.now() - Date.parse(live.asOf) < 60_000)) return;
    quaqRequest = fetch(quaqEndpoint, { credentials: 'omit', signal: AbortSignal.timeout(8_000) })
      .then(response => {
        if (!response.ok) throw new Error('QUAQ index unavailable');
        return response.json();
      })
      .then(result => {
        const data = result.data;
        if (result.code !== 0 || !Array.isArray(data?.detail)
          || !Number.isSafeInteger(data.height) || !Number.isSafeInteger(data.total)) return;
        const records = data.detail.map(({ address, overallBalance }) => ({ address, amount: overallBalance }));
        const rows = records.filter(row => walletPattern.test(row.address)).slice(0, 20);
        const programBalance = records.find(row => row.address === '6a09425243323050524f47')?.amount;
        if (rows.length !== 20 || new Set(rows.map(row => row.address)).size !== 20
          || rows.some(row => !/^\d+(\.\d+)?$/.test(row.amount))) return;
        live = { rows, programBalance, height: data.height, asOf: new Date().toISOString() };
      })
      .catch(() => {})
      .finally(() => { quaqRequest = null; render(); });
  }

  function select(tab) {
    selected = tab;
    for (const candidate of tabs) {
      candidate.setAttribute('aria-selected', String(candidate === tab));
      candidate.tabIndex = candidate === tab ? 0 : -1;
    }
    byId('panel').setAttribute('aria-labelledby', tab.id);
    render();
    if (tab === tabs[0]) refreshQuaq();
  }

  byId('trigger').addEventListener('click', () => {
    dialog.showModal();
    render();
    loadSnapshot();
    if (selected === tabs[0]) refreshQuaq();
  });
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', event => {
      const index = tabs.indexOf(tab);
      const nextIndex = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1
      }[event.key];
      if (!Number.isInteger(nextIndex)) return;
      event.preventDefault();
      select(tabs[nextIndex]);
      tabs[nextIndex].focus();
    });
  }
})();
