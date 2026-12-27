# PixelDoodle

门店集成版请查看 [PixDol V2.1.1 熊仔版](pixdol-platform/docs/V2.1.1.md)。[下载运行包](https://github.com/TerryHank/PixelDoodle/releases/tag/pixdol-v2.1.1-bear)

PixelDoodle（像素豆绘）是一个“图片转拼豆图 + ESP32 点阵显示”的完整项目，包含：

**Version: 14.0.4**

- Web 前端（上传、裁剪、生成、导出、扫码）
- Taro 多端前端（`frontend-taro/`，支持 H5 / 微信小程序 / RN Android）
- Python/FastAPI 后端（调色、量化、导出、串口接口）
- ESP32 固件（BLE 接收图像、设备 UUID、二维码配对页）

Tauri 2 Android 调试 APK 的一键构建与验收信息见
[frontend-taro/ANDROID_TAURI_BUILD.md](./frontend-taro/ANDROID_TAURI_BUILD.md)。

版本边界：v11 保留为此前的 Android 稳定基线；v12.0.1 保留上一版 Tauri 2 Android 调试
基线；v13 完成“创物集 DIY 拼豆”视觉升级、移动端校准与应用图标；v14.0.4 将应用名统一为
“DIY拼豆”，区分像素画图纸导入与照片量化导入，完成选图、网格校准、裁剪、本地识别、固定画框结果预览、色号校对和进入编辑的完整流程；豆子数量直接决定分辨率，预览画框尺寸不随钉板变化，图案按比例居中并自动留白，不拉伸、不溢出。同时保留配色方案/颜色套餐/六种钉板常驻设置、底栏激活着色、素材移动端双列铺满预览，以及 Android WebView 无法 `fetch(blob:)` 时的离线生成修复。V14 内置
1,200 条离线素材，并按本期要求移除万相/通义生成入口与运行时初始化；相关适配器源码保留，
后续需要时可重新接回。

拼豆屏 BLE V1.4 的 PDF 转写、原文歧义和上位机协议层实现见
[docs/protocols/拼豆屏BLE通信协议V1.4.md](./docs/protocols/拼豆屏BLE通信协议V1.4.md)。当前已完成
纯协议编解码与测试，待下位机联调后再切换现有生产 BLE 适配器。

两个开发任务合并后的唯一最新版状态、冲突处理和后续开发规则见
[docs/LATEST_BASELINE.md](./docs/LATEST_BASELINE.md)。

---

## 1. 当前能力概览

- 图片生成拼豆图（颜色统计、坐标、导出 PNG/PDF/JSON）
- 本地图片像素量化并自动转换为拼豆图（V14 不调用万相/通义云生成）
- ESP32 64x64 点阵 BLE 显示
- 每台 ESP32 有唯一设备码（UUID，12 位 HEX）
- 前端支持：
  - 上传图片 / 示例图生成
  - 浏览器内直接 BLE 连接已授权设备
  - PNG / PDF / JSON 导出
  - 本地生成与 Rust 服务端结果 parity 对照

---

## 2. 目录结构

```text
PixelDoodle/
├─ main.py                    # FastAPI 入口
├─ frontend-taro/             # Taro 多端前端（H5 / 微信小程序 / RN Android）
├─ requirements.txt
├─ core/                      # 图像处理、串口/BLE 后端能力
├─ static/                    # 前端 JS/CSS
├─ templates/                 # HTML 模板
├─ data/                      # 颜色数据
├─ certs/                     # 本地 HTTPS 证书（可选）
├─ docs/
├─ tools/parity/              # Rust/Python 一致性对照脚本
└─ firmware/                  # ESP32 固件（PlatformIO）
   ├─ src/main.cpp
   ├─ lib/beadcraft-receiver/
   ├─ lib/ble-receiver/
   └─ platformio.ini
```

---

## 3. 环境要求

### 后端

- Rust stable toolchain
- Windows/macOS/Linux
- Python 3.10+（仅 parity 测试与回溯使用）

### Taro 前端

- Node.js 18+
- npm 9+
- 微信开发者工具（调试小程序时）
- JDK（Android / RN 构建）
- Android SDK（Android / RN 构建）
- adb（设备调试）
- Android Studio（打开 `frontend-taro/android`）

### 固件

- PlatformIO（CLI）
- ESP32 开发板（当前配置：`esp32doit-devkit-v1`）
- HUB75 64x64 LED 点阵

### 浏览器（Web Bluetooth）

- 推荐：Chrome / Edge（桌面）
- 需 `HTTPS` 或 `localhost`
- Safari/iOS 对 Web Bluetooth 支持受限

---

## 4. Taro 前端开发

在项目根目录执行：

```bash
cd frontend-taro
npm install
npm run dev:h5
# 或
npm run dev:weapp
# 或
npm run dev:rn
```

构建命令：

```bash
cd frontend-taro
npm run build:h5
npm run build:weapp
npm run build:rn
npm run apk:debug
npm run apk:release
npm run test:cloudfunctions
```

说明：

- `frontend-taro/` 是当前主线前端，目标端为 H5、微信小程序和 RN Android。
- Taro RN Android 调试命令可直接执行：`cd frontend-taro && npm install && npm run dev:rn`。
- Android Studio 请直接打开 `frontend-taro/android`。
- APK 构建命令为 `npm run apk:debug` 和 `npm run apk:release`。
- 当前 `npm run apk:release` 仍复用 `debug.keystore`，只用于本地开发链路验证，不能作为正式发布包直接分发。
- v12 的微信小程序、H5 和 Tauri Android 共用 CloudBase 云函数异步调用万相；默认使用
  本地像素化，只有显式选择万相风格才触发云端。部署步骤见
  [frontend-taro/WANXIANG_CLOUDBASE.md](./frontend-taro/WANXIANG_CLOUDBASE.md)。
- 项目根目录下 `static/` 与 `templates/` 中的旧网页前端可作为迁移对照，但不再是新的主开发入口。
- Taro 前端依赖项目根目录的 FastAPI 服务提供 `/api/palette`、`/api/generate`、`/api/export/*`、`/api/wifi/*` 等接口。

## 5. 本地启动（FastAPI）

在项目根目录执行：

```bash
pip install -r requirements.txt
python main.py
```

FastAPI 仍运行在项目根目录，供 Taro H5 和微信小程序共用：

```bash
pip install -r requirements.txt
python main.py
```

默认监听：

- `http://0.0.0.0:8765`

可选环境变量：

- `PORT`（默认 `8765`）
- `HOST`（默认 `0.0.0.0`）
- `SSL_CERTFILE`
- `SSL_KEYFILE`
- `DASHSCOPE_API_KEY`：DashScope 服务端 API Key，仅配置在 FastAPI 后端或 CloudBase 云函数环境变量中，严禁写入前端、小程序包或 Git。
- `DASHSCOPE_API_BASE_URL`：可选的 `/api/v1` 根地址；北京地域可配置业务空间专属地址。

FastAPI 兼容链路会将图生图参考图转换为 Base64 Data URL，再提交给 DashScope
`wanx-style-repaint-v1`，不需要配置公网图片地址。

本地 PowerShell 示例：

```powershell
$env:DASHSCOPE_API_KEY = 'your-key'
python main.py
```

v12 多端前端使用独立的 CloudBase 异步链路：前端上传参考图，调用
`submitStyleTransfer` 提交任务，再调用 `queryStyleTransfer` 轮询并取得云存储结果。
微信小程序使用 `Taro.cloud`，H5/Tauri Android 使用 CloudBase Web SDK；该链路不经过
FastAPI，也不会在前端保存 DashScope 密钥。现有 FastAPI `POST /api/ai/generate` 保留为
后端兼容链路，两条链路不要混淆。

---

## 6. 固件编译与烧录

进入固件目录：

```bash
cd firmware
pio run -t upload --upload-port COM4
```

串口查看日志：

```bash
pio device monitor -b 115200 -p COM4
```

当前固件内关键配置在 [platformio.ini](./firmware/platformio.ini)：

- `PAIRING_BASE_URL` 已配置为：
  - `https://10.39.251.173:8765/`

设备二维码最终形如：

```text
https://10.39.251.173:8765/?u=F42DC97179B4
```

---

## 7. 配对与发送流程（推荐）

1. ESP32 上电，显示二维码和设备 UUID。
2. 前端点击扫码，或手动输入 UUID。
3. 页面锁定目标设备（`?u=...`）。
4. 前端立即尝试 BLE 连接该设备。
5. 连接成功后，生成图案并发送到 ESP32。

说明：

- 浏览器安全策略下，`requestDevice()` 可能需要用户手势。
- 若自动连接被拦截，前端会弹出简化确认层，让用户“一键连接当前设备”。

---

## 8. API 速览

核心接口在 [main.py](./main.py)：

支付、设备锁、用户私有云与分润的生产接入边界和适配器契约见 [支付设备锁私有云分润接口接入说明.md](./支付设备锁私有云分润接口接入说明.md)。

- `GET /`：主页
- `GET /api/palette`：调色板与预设
- `POST /api/generate`：图像转拼豆图
- `POST /api/ai/generate`：后端兼容链路；上传参考图，调用 DashScope `wanx-style-repaint-v1` 后转为拼豆图
- `POST /api/export/png`
- `POST /api/export/pdf`
- `POST /api/export/json`
- `GET /api/serial/ports`
- `POST /api/serial/send`
- `POST /api/serial/highlight`
- `GET /api/ble/devices`（旧后端 BLE 扫描）
- `POST /api/ble/send`（旧后端 BLE 发送）
- `POST /api/wifi/register`
- `POST /api/wifi/send`
- `POST /api/wifi/highlight`

备注：当前主流程已改为浏览器 Web Bluetooth 直连，`/api/ble/*` 主要用于兼容旧方案。

---

## 9. 常见问题

### Q1：浏览器提示“找不到兼容设备”

排查顺序：

1. ESP32 是否已上电并停留在 BLE 等待页
2. 设备名是否为 `BeadCraft-<UUID>`
3. 浏览器蓝牙是否开启、系统权限是否允许
4. 页面是否使用 `HTTPS`

前端已做回退策略：精确设备名匹配失败时，会回退到 `BeadCraft-` 前缀匹配。

### Q2：手机能打开网页但不能实时扫码

- 手机浏览器对摄像头权限要求更严格，优先使用 HTTPS。
- 已支持“拍照/选图识别”兜底。

### Q3：扫码后为什么还要点一次连接

- 受 Web Bluetooth 规范限制，部分浏览器必须用户手势触发配对。
- 项目已将这一步最小化为单次确认按钮。

---

## 10. 开发建议

- 前端调试：Taro H5 优先桌面 Chrome/Edge，小程序请使用微信开发者工具
- BLE 联调：先确认设备名、再确认 GATT UUID
- 固件改动后：务必重新烧录并观察串口日志

---

## 11. License

MIT
