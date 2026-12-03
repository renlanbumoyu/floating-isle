# 云海浮岛 · The Floating Isle

一座用代码搭出来的低多边形浮岛：岛上有亮灯的木屋、松林、一棵秋树、木桥和溪流。水从岩壁落入云海。场景不下载外部模型、图片或字体。

## 直接看（不用安装）

在文件资源管理器双击 **[`preview.html`](preview.html)**。这是和 Three.js 版共享场景数据、着色器、交互的独立 WebGL 2 预览，不需要服务器或联网。没有 WebGL 2 时会显示静态画面。

截图：[暮色](screenshots/dusk.webp) · [星夜](screenshots/night.webp)。

- 鼠标拖动环绕，滚轮缩放；触屏用单指拖动、双指缩放。
- 点木屋或点「飞近木屋」可切近景；「复位」回到开场全景。
- 「暮色 / 星夜」切换光照；底部可以自动环绕或暂停动效。
- 用 Tab 聚焦场景后，也可用方向键环绕、`+` / `-` 缩放、`Home` 复位。

## 运行 Three.js 版

如使用 Vite，建议 Node.js 22.12+（或 24）。在本目录运行：

```sh
npm install
npm run dev
```

然后打开终端显示的本机地址（默认 `http://localhost:5173/`）。首次安装需要联网。`npm run build` 输出 `dist/`。

`src/island.js` 定义岛、木屋和瀑布的几何；`src/atmosphere.js` 定义天空和水雾；`src/controls.js` 管理交互；`src/renderer-three.js` 是 Three.js 渲染入口。修改场景后，运行 `npm run make-preview` 可重新生成自包含的 `preview.html`。如需重新生成静态背景，需本机已有 Python、NumPy、Pillow，运行 `python scripts/render-stills.py` 再重新生成 HTML。

## License

MIT — 详见 [LICENSE](./LICENSE)。
