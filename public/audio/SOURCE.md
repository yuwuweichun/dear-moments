# Dear Moments audio assets

## Sticker peel and reappear

The board sticker peel does not add or redistribute a binary audio asset. Its
short noise grains and reappear chime are synthesized at runtime by
`src/audio/sticker-peel-audio.ts` with the Web Audio API. Cue timing and the
progress/velocity phase model are adapted under MIT from CatsJuice
`sticker-forge` commit `068caa49eef69745564a5debbc01bab3fcd31042`; the
upstream ElevenLabs MP3 and reappear WAV are deliberately not copied because
their independent redistribution rights are not documented in the upstream
third-party notices.

## Background music

The project owner provided the two background tracks on 2026-09-11. They are
shown in the product by mood rather than by filename. Public redistribution
rights remain unverified and must be documented before a public release.

| Mood | Project file | Original source | SHA-256 |
| --- | --- | --- | --- |
| 宁静 | `music/calm.mp3` | `Paper Drawer Loops.mp3` | `a57c0b81c1311c9b1313a002710b79db472e3a3aca61044cadd21615732d779b` |
| 愉悦 | `music/joyful.mp3` | `Sunny Desk Routines.mp3` | `bc3e94f12b8092512e303e712e31da23480fafc299024188b3973092a2db5ac6` |

## JokeBear jump sound effect

| Intended use | Project file | Original source | Upstream Git blob | SHA-256 | Processing |
| --- | --- | --- | --- | --- | --- |
| 沙发玩偶点击弹跳 | `jokebear-jump.ogg` | [`jokebear-park/sfx/jumpsfx.ogg`](https://github.com/yuwuweichun/jokebear-park/blob/main/sfx/jumpsfx.ogg) | `6c854fe57adf98142e843c10608e4356048b0902` | `61dd365693689296b99e102bbf21dc2c40359855286859e9358f7101131980f9` | 原样复制 OGG，未转码或调音 |

The upstream repository's [`LICENSE.md`](https://github.com/yuwuweichun/jokebear-park/blob/main/LICENSE.md) is MIT, copyright © 2025 Andrew Woan. Its complete text is preserved at [`licenses/jokebear-park-LICENSE.md`](licenses/jokebear-park-LICENSE.md) for redistribution with the audio file. The upstream README also thanks Andrew Woan's tutorial and links [`bellas-park`](https://github.com/andrewwoan/bellas-park); this source attribution is retained here.

These sound effects were provided by the project owner on 2026-08-25 and
explicitly approved for use in this project. The original download pages,
authors, and license names were not supplied. Public redistribution rights
therefore remain unverified and must be documented or the assets replaced
before a public release.

The source files remain outside the repository in `/Users/song/Downloads`.
They were processed with FFmpeg into 48 kHz stereo MP3 files at a nominal
128 kbps. All outputs use `loudnorm=I=-24:TP=-2:LRA=7` for restrained SFX
level matching.

## Source files

| Intended use | Source filename | SHA-256 |
| --- | --- | --- |
| Notebook close | `book-closing.mp3` | `b40f7ec40b9e8dd1f4317fabc0d6a997ce06373bff9238bab36219c6f4374886` |
| Drawer open and close | `drawer-opening-amp-closing.mp3` | `80a5b67fd3b4f7e266e8b4214e6224e327af1de04dc56b951257aaa840c699c5` |
| Journal page turn | `page-flip-smaller-page.mp3` | `53fcf01b5606ec8aadaa55229d75e3f72c8d9f6e7aa7528f11f15c59bd307fc1` |
| Notebook open page flutter | `paper-crumpling-and-book-foley-parchment-crinkle-movement.mp3` | `9e269343ccb9f37550f4f3950bd2ac02f5729d5b9e5c1aa29bc211fac9e794d6` |

## Outputs

| File | Processing | SHA-256 |
| --- | --- | --- |
| `notebook-open.mp3` | Loudness match only | `6331683d97510ac05feacd39a049f333fb489c5fbbbd059f416b4747a5d8f369` |
| `notebook-close.mp3` | Loudness match only | `1a20aa709d3f8bff87786c7ead4b3d5e67cd670c575b9f8bf588b2dbe8b7b9d1` |
| `page-turn.mp3` | Loudness match only | `1bb7ed14178f36a5c1ff57351ec971466a23f8254bd95d31c0a4fd1b2f208b19` |
| `drawer-open.mp3` | Trim `0.44s..1.48s`, `atempo=2.3`, 10 ms fade-in, 40 ms fade-out | `b1eaf2ab4e50cc9805d2d39e489af878739bb0bb665b52bf7c193d5c4875fdea` |
| `drawer-close.mp3` | Trim `1.84s..3.42s`, `atempo=2`, then `atempo=1.65`, 10 ms fade-in, 40 ms fade-out | `8c0a01d65a059d580ac4f2aca24b1ae67a9e47c0dc72b9080e904dfa0fa387ba` |

The drawer split uses the source track's silent interval at approximately
`1.43s..1.90s`. The time compression keeps the audible motion close to the
existing 300 ms drawer animation while retaining a short natural tail.
