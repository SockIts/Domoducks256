# Domoducks inscription backup

This branch preserves the artwork, HTML, and other inscription bodies documented by the Domoducks site. It covers 4,167 Bitcoin lineage records, four additional Bitcoin dependencies, 294 Fractal lineage records, and the 255 catalogued Fractal Commemoratives that were absent from the repository. The remaining Commemorative, Fractal #5050, was already present. The manifest covers 4,720 distinct network and inscription ID pairs.

| Network | Records | Existing Git assets | Added or recovered in archives |
| --- | ---: | ---: | ---: |
| Bitcoin | 4,171 | 2,884 | 1,287 |
| Fractal Bitcoin | 549 | 284 | 265 |

The ZIPs contain the missing files and exact on-chain bodies for 12 assets previously represented by modified site files. The manifest points to the existing Git path for each other record. The baseline branch commit is recorded in the manifest. The full branch checkout is the backup.

## Verify and restore

From a checkout of this branch, run the following with Python 3 and no external packages.

```sh
python3 restore-domoducks-backup.py
python3 restore-domoducks-backup.py --output ../domoducks-restored
```

The script verifies archive and asset SHA-256 checksums, file sizes, and the presence of listed inscription dependencies. The optional restore keeps the preserved bytes in `originals/` and writes separate `offline/` copies with known recursive artwork references pointed at local files.

To view an HTML inscription offline, serve the restored offline directory using a loopback-only web server.

```sh
python3 -m http.server --bind 127.0.0.1 --directory ../domoducks-restored/offline 8765
```

For example, open Fractal Glitch Stamp #2932834194 at `http://127.0.0.1:8765/fractal/3805155a62bc2564a0108b530c8040683bf95e3128416bce6df0faefd605ab1di0.html`.

## Coverage

The backup covers the repository's indexed lineage and the complete 256-item on-chain Indelibly Commemorative catalog. The recovered Bitcoin files and revised Fractal HTML came from their confirmed reveal transactions. The remaining Commemorative PNGs came from UniSat's Fractal content host. The index records file integrity and content locations. It is a snapshot of inscription content and does not provide live ownership, token balances, or post-snapshot indexing.
