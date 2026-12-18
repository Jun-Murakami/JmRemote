# Standard licence texts

`../generate-licenses.ts` uses these only for a dependency whose published package has no licence
file of its own: the notice then gives the standard text of the licence its manifest declares,
after a copyright line built from the manifest's authors. The texts come unchanged from published
crates (copyright lines left out):

| File               | Source                                         |
| :----------------- | :--------------------------------------------- |
| `MIT.txt`          | `servo_arc` 0.5.0, `LICENSE-MIT`               |
| `BSD-3-Clause.txt` | `ed25519-dalek` 2.2.0, `LICENSE` (from line 3) |
| `MPL-2.0.txt`      | `cssparser` 0.38.0, `LICENSE`                  |
