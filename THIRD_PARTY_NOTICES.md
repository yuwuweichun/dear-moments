# Third-party notices

## `page-flip`

Dear Moments uses [`page-flip`](https://github.com/Nodlik/StPageFlip) version 2.0.7 for the journal's isolated DOM page-fold rendering.

- Copyright: 2020 Nodlik
- License: MIT
- License text: included in the installed package as `node_modules/page-flip/LICENSE`
- Use in Dear Moments: button-triggered rendering of temporary, noninteractive page snapshots; business state and the real React pages remain outside the library

Dear Moments adds its own lifecycle adapter to stop the upstream render loop and release temporary browser resources when a page turn unmounts. That adapter is project code and does not modify the upstream package.

## 2D Clouds

Dear Moments uses [2D Clouds](https://www.shadertoy.com/view/4tdSWr) by drift (2016). DD-20261113-005 restores this implementation after the temporary Warm Paper sky experiment.

- Author: drift (2016).
- Permission: in the original shader page's comment dated 2024-06-25, drift explicitly permits anyone to use the shader for any purpose and requests optional credit. The permission was checked on the original page when adopting it.
- Adapted source: `src/scene/models/procedural-sky.ts`.
- Adaptations: Three.js plane UV/aspect ratio, the existing animation time uniform, and sRGB/linear output conversion. The original cloud algorithm, palette and default constants are retained.

## Day at the Lake

- Author: nimitz (2020, @stormoid).
- Source: https://www.shadertoy.com/view/wl3czN
- License: Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported (https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Original Common, Buffer A, Buffer B and Image source headers are retained in `src/scene/models/lake/`.
- Adaptation: Three.js offscreen passes and planar UVs; fixed mouse coordinates for a consistent camera between passes; shared time and reduced-motion freeze; bounded 640-pixel buffer width; output color conversion for Three.js. The original terrain, cloud, blur and water algorithms are retained. The local Lake preview is rendered from this adaptation.
- This shader and its adaptation require attribution, noncommercial use and share-alike distribution. Commercial use needs separate permission from the author; this notice does not relicense unrelated application code.
