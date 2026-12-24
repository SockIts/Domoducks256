const collectionMetadata = {
  ordinals: new Map(),
  fractals: new Map()
};
const marketCollectionMetadata = new Map();
let collectionMetadataRequest;

function loadCollectionMetadata() {
  if (!collectionMetadataRequest) {
    const files = [
      ['ordinals', 'domoducks', './inscriptions.json'],
      ['ordinals', 'domoducks-serial-edition', './assets/metadata/serial-traits.json'],
      ['fractals', 'domoducks-indelibly', './assets/metadata/indelibly-traits.json']
    ];
    collectionMetadataRequest = Promise.allSettled(files.map(async ([chain, slug, path]) => {
      const response = await fetch(path, {signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Collection metadata unavailable');
      const records = await response.json();
      const catalog = new Map();
      for (const {id, meta} of records) {
        const attributes = (meta.attributes || []).map(({trait_type, value}) => ({
          trait_type: trait_type.trim(),
          value: value.trim()
        }));
        const entry = {name: meta.name.trim(), attributes};
        collectionMetadata[chain].set(id, entry);
        catalog.set(id, entry);
      }
      marketCollectionMetadata.set(slug, catalog);
    })).then(results => {
      if (results.some(result => result.status === 'rejected')) collectionMetadataRequest = undefined;
      return collectionMetadata;
    });
  }
  return collectionMetadataRequest;
}

function getCollectionMetadata(id, chain) {
  return collectionMetadata[chain]?.get(id);
}
