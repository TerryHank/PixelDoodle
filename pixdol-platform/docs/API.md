# 接口与设备联调

默认地址为 http://127.0.0.1:18620 。JSON 使用 UTF-8。金额为整数分，比例为基点，日期 YYYY-MM-DD，时间为 Unix 毫秒。成功直接返回对象、数组或空响应，失败使用 HTTP 4xx / 5xx 和 msg。可运行的请求样例见 [acceptance.py](../tests/acceptance.py)。

## 管理端

前缀为 `/admin-api/pixdol`。POST /login 传 login、password，返回 token、id、name、demo。后续请求带 Authorization Bearer 令牌，POST /logout 退出。租户由会话确定。总部可用 store 参数选择门店。

| 方法及相对路径 | 输入或用途 |
|---|---|
| GET /info | 识别演示环境 |
| GET、POST /stores | 查询或创建，name、login、password、price、wx、ali |
| PATCH /stores/{id} | price 或总部管理字段 name、wx、ali、password、state。考核使用 metric、threshold_bp、period_days、periods、minutes_day |
| GET、POST /agents | name、wx、ali，更新时另传 id |
| GET、POST /profit-rules | store_id、hq_bp、shop_bp、agent_bp、agent_id、collector 为 HQ 或 STORE、effective 毫秒 |
| GET /devices | 列表含固定扫码链接 url 和设备实时状态 |
| POST /devices/bind | store_id、serials 和 deposit。返回每台设备的 id、secret 和 url |
| POST /devices/{id}/permission | authority 为 LOCKED 或 ENABLED |
| GET /stores/{id}/assessment | 返回可撤回名单、押金、周期均值及 preview |
| POST /stores/{id}/reclaim | 传当前 preview，服务端再次核验，失败需刷新 |
| GET /devices/reclaims | 历史撤回批次 |
| GET /orders、/orders/{id} | 订单列表、详情、指令及结算任务 |
| GET /finance、/reports | 账目明细与汇总，支持 from、to、store |
| GET /reports/export | format 为 xlsx 或 csv，type 为 orders 或 finance。订单与账目支持 device、channel、agent、order、stage、settlement |
| POST /finance/{id}/refund、/retry、/reconcile | 全额退款传 reason，重试传空对象，对账传 trade_no、amount、fee |
| GET /alerts、POST /alerts/{id}/resolve | 查询告警或提交 resolution |
| POST /orders/{id}/simulate-payment | 仅演示环境的总部账号可用 |

WebSocket 连接 `/ws/pixdol`，第一条文本消息发登录令牌。以 latest、warnings 和 online 变化触发当前租户的数据刷新。

## 扫码与作品

1. GET /scan/{code} 返回设备与门店信息。配置 CONSUMER_URL 后跳转至指定消费端，带 code、channel 参数。设备贴码只用于定位，不证明支付。
2. POST /app-api/pixdol/orders，传 code、channel（WX 或 ALI）、scene（FIXED 或 DYNAMIC）、key（消费端生成并安全保存的随机幂等凭据，建议 32 字节随机值的十六进制）和 payer（固定码场景的微信 OpenID 或支付宝 buyer_open_id）。使用相同设备和 key 重试返回原订单。二维码内容在 pay_data.qr，固定码返回 JSAPI 调起参数。前端不传金额和分润。
3. GET /app-api/pixdol/orders/{id} 携带 X-Order-Key 请求头读取状态。真实渠道通知为 POST /payments/wx/notify 和 POST /payments/ali/notify。状态依次为 PENDING、READY、RUNNING、FINISHED，退款分支为 REFUNDING、REFUNDED。
4. 作品接口同样用 X-Order-Key 和 order 限定范围。POST /app-api/pixdol/artworks/{work} 传 multipart 表单 order、title、progress、baseVersion、file。新建 baseVersion=0，随后用最新版本号更新。GET /app-api/pixdol/artworks?order=... 列出该订单版本。GET /app-api/pixdol/artworks/{id}?order=... 取回文件。本地损坏时使用云端校验后恢复。作品可使用图纸 JSON 或外部编辑器保存的原始文件，保留完整字节。

## 板端接入

HTTP 使用 POST /device-api/pixdol/{serial}/events，X-Device-Key 为绑定时生成的设备密钥。心跳传 `{"event":"HEARTBEAT","state":"LOCK"}`。上报故障使用 FAULT 和 fault 字段，恢复用 RECOVER。响应包含 desired、active、command、revision 和 serverTime。

- 上电默认 LOCK。收到有效 UNLOCK 后回传 ACK 和 command 指令编号。授权与 order_id、设备、revision 和 expires 绑定。拒绝低版本、过期或重放命令。无授权不允许点亮工作模式。
- 实际开始时发 START 和 order，收到 RUNNING 确认后执行。使用结束时发 END 和 order，恢复 LOCK。断线重连先心跳同步。到期时板端需要自行撤销未使用的授权，禁止依赖网络恰好在线。
- MQTT 由后台网关连接外部代理。上行 /sys/pixdol/{serial}/thing/event/post，JSON 另含 secret 和 requestId。响应主题在原主题末尾加 _reply。指令订阅 /sys/pixdol/{serial}/thing/service/invoke。params 内为 id、order_id、action_name、revision、expires 等。生产环境使用 TLS 和单设备主题权限。

```powershell
$env:DEVICE_KEY = '本台设备的密钥'
python simulator/board.py PD-demo-11
python simulator/board.py PD-demo-11 --action START
python simulator/board.py PD-demo-11 --action END
```

默认 watch 每三秒发送心跳并回复指令。START、END 可在第二个终端执行。软件模拟器仅用于协议验证。
