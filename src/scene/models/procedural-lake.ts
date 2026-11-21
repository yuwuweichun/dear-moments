import * as THREE from 'three'
import common from './lake/common.glsl?raw'
import bufferA from './lake/buffer-a.glsl?raw'
import bufferB from './lake/buffer-b.glsl?raw'
import image from './lake/image.glsl?raw'

// Day at the Lake by nimitz, CC BY-NC-SA 3.0. See THIRD_PARTY_NOTICES.md.
export function createProceduralLake(aspect: number) {
  // shortcut: buffers are 640px wide; use adaptive sizing if larger windows need finer detail.
  const width = 640
  const height = Math.max(1, Math.round(width / aspect))
  const resolution = new THREE.Vector3(width, height, 1)
  const time = { value: 0 }
  const uniforms = {
    iTime: time,
    iResolution: { value: resolution },
    iMouse: { value: new THREE.Vector4(width * 0.4, height * 0.17, 0, 0) },
  }
  const createTarget = () =>
    new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    })
  const targetA = createTarget()
  const targetB = createTarget()
  const vertexShader = `out vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
  const createPass = (source: string, shared: boolean, display: boolean) =>
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...uniforms,
        iChannel0: { value: targetA.texture },
        iChannel1: { value: targetB.texture },
      },
      vertexShader,
      fragmentShader: `uniform float iTime;
      uniform vec3 iResolution;
      uniform vec4 iMouse;
      uniform sampler2D iChannel0;
      uniform sampler2D iChannel1;
      in vec2 vUv;
      out vec4 lakeColor;
      ${shared ? common : ''}
      ${source}
      void main() {
        mainImage(lakeColor, vUv * iResolution.xy);
        ${display ? 'lakeColor = sRGBTransferEOTF(lakeColor);\n#define gl_FragColor lakeColor\n#include <colorspace_fragment>' : ''}
      }`,
      toneMapped: false,
      side: THREE.DoubleSide,
      depthTest: display,
      depthWrite: display,
    })
  const passA = createPass(bufferA, true, false)
  const passB = createPass(bufferB, false, false)
  const material = createPass(image, true, true)
  material.name = 'study-room-window-lake'
  const geometry = new THREE.PlaneGeometry(2, 2)
  const quad = new THREE.Mesh(geometry, passA)
  const scene = new THREE.Scene()
  scene.add(quad)
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  camera.position.z = 1
  let rendered = false
  let disposed = false
  const savedViewport = new THREE.Vector4()
  const savedScissor = new THREE.Vector4()

  return {
    material,
    update(renderer: THREE.WebGLRenderer, delta: number, reducedMotion: boolean) {
      if (disposed || (rendered && reducedMotion)) return
      if (!renderer.extensions.has('EXT_color_buffer_float'))
        throw new Error('Lake needs floating-point color buffers')
      if (!reducedMotion) time.value += Math.min(delta, 0.05)
      const target = renderer.getRenderTarget()
      const cubeFace = renderer.getActiveCubeFace()
      const mipLevel = renderer.getActiveMipmapLevel()
      renderer.getViewport(savedViewport)
      renderer.getScissor(savedScissor)
      const scissorTest = renderer.getScissorTest()
      const autoClear = renderer.autoClear
      try {
        renderer.autoClear = true
        renderer.setScissorTest(false)
        quad.material = passA
        renderer.setRenderTarget(targetA)
        renderer.render(scene, camera)
        quad.material = passB
        renderer.setRenderTarget(targetB)
        renderer.render(scene, camera)
        rendered = true
      } finally {
        renderer.setRenderTarget(target, cubeFace, mipLevel)
        renderer.setViewport(savedViewport)
        renderer.setScissor(savedScissor)
        renderer.setScissorTest(scissorTest)
        renderer.autoClear = autoClear
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      targetA.dispose()
      targetB.dispose()
      passA.dispose()
      passB.dispose()
      material.dispose()
      geometry.dispose()
    },
  }
}
