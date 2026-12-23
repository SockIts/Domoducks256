const collectionMetadata = {
  ordinals: new Map(),
  fractals: new Map()
};
let collectionMetadataRequest;

function loadCollectionMetadata() {
  if (!collectionMetadataRequest) {
    const files = [
      ['ordinals', './inscriptions.json'],
      ['ordinals', './assets/metadata/serial-traits.json'],
      ['fractals', './assets/metadata/indelibly-traits.json']
    ];
    collectionMetadataRequest = Promise.allSettled(files.map(async ([chain, path]) => {
      const response = await fetch(path, {signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Collection metadata unavailable');
      const records = await response.json();
      for (const {id, meta} of records) {
        const attributes = (meta.attributes || []).map(({trait_type, value}) => ({
          trait_type: trait_type.trim(),
          value: value.trim()
        }));
        collectionMetadata[chain].set(id, {name: meta.name.trim(), attributes});
      }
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
