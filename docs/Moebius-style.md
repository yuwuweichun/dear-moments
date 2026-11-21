# Moebius-style

## 2D UI

## 3D Scene

### Scene Composition
对 书桌、桌垫、日记本、沙发、墙面 重新建模
#### 书桌
难点在于形如'x'的左叉腿的建模，四曲线（左外缘、上叉口、右外缘和下叉口）

#### 资产形式
A：Three.js 程序化建模，资产本身就是 JavaScript / TypeScript 代码，通过 Geometry、Material、Mesh 等构建。
B：Blender 建模，导出 GLB，资产在 Blender 中完成几何、材质、UV、层级等制作，Three.js 负责加载和渲染。


### Rendering & Post-processing
[Three.js post-processing](https://blog.maximeheckel.com/posts/moebius-style-post-processing/)

可以参考这篇博客，但值得一提的是:

2024.03.26博客中这样写道
"Unfortunately @react-three/postprocessing does not allow for custom passes, so we'll need to go "vanilla" and use more Three.js flavored code for this part. You may be familiar with how Three.js projects set up their post-processing pipeline using effectcomposer and the many flags that we need to turn on for each pass to take effect, but thanks to @react-three/drei's Effects component, this entire setup is now a bit simpler..."
但是时至今日2026.11.17 ->
现在的 @react-three/postprocessing 已经支持自定义 Effect

所以这里可能面临两个方向：
1. @react-three/drei
2. @react-three/postprocessing
