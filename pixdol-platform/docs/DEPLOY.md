# 部署与联调

## 服务端

1. 先运行 build.ps1。开发启动采用 H2 文件库，部署采用 MySQL 8 和 Redis。业务库首次启动由模块内 schema.sql 建表，不需要导入芋道演示数据。数据库初始化文件见 [schema.sql](../backend/yudao-module-pixdol/src/main/resources/schema.sql)。
2. 复制 deploy/.env.example 为 deploy/.env，填写数据库密码、首次总部密码和 PUBLIC_URL。复制 deploy/pay.example.json 为 deploy/secrets/pay.json，填入实际服务商和直连配置。独立运行 JAR 可用 PAY_CONFIG 指定其他路径。密钥目录、对账文件与应用数据不进入源码包。
3. 在项目根目录执行以下命令。Compose 默认只向主机回环地址发布 18620，公网接入使用自有域名的 HTTPS 反向代理，同时代理 /ws/pixdol 的 WebSocket Upgrade。PUBLIC_URL 填外部地址，不含末尾斜杠。

```powershell
docker compose -f deploy/compose.yml config -q
docker compose -f deploy/compose.yml up -d --build
docker compose -f deploy/compose.yml logs --tail 100 app
```

可用 `java -jar backend/yudao-module-pixdol/target/pixdol-run.jar` 在已有数据库环境运行。非演示首次启动从 ADMIN_PASSWORD 初始化 admin，不会覆盖旧密码。关闭 PIXDOL_DEMO 后禁止模拟付款。演示库不能直接改成真实收款库。

## 支付与对账

- WX_HQ 为总部直连，WX_STORE 为服务商，门店 wx 填微信子商户号。ALI_HQ 为总部应用，ALI_STORE 为服务商应用，tokens 按门店支付宝 PID 选择 app_auth_token。代理和分账接收人使用渠道商户账户。提前在渠道开通产品，建立接收关系并核实分账授权，收款主体和结算对象遵循实际合同。
- Java 读取 PKCS#8 私钥与 X.509 SubjectPublicKeyInfo 公钥 PEM。微信配置商户证书序列号、平台公钥 ID 和 APIv3 密钥，支付宝使用 RSA2 公钥模式。通知地址由 PUBLIC_URL 自动拼接。真实环境须验证签名、解密、查单、实际到账、分账回退、全额退款、余额和费率。系统不会在未收到渠道确认时把支付标成成功。
- 固定贴码使用外部消费端收银页，CONSUMER_URL 配置不带查询串的地址。消费端自行取得付款人标识并调用 JSAPI。动态付款码可由后台直接显示。注意 [微信 JSAPI 接入](https://pay.wechatpay.cn/doc/v3/partner/4012069859)、[微信 Native 下单](https://pay.wechatpay.cn/doc/v3/partner/4012738659)、[微信分账](https://pay.wechatpay.cn/doc/v3/partner/4014547107) 和 [支付宝商家分账](https://aipay.alipay.com/article/4306) 的授权要求。
- BILL_INBOX 指向可信渠道对账文件目录。由商户账单下载流程先核验来源并转换为 UTF-8，表头固定为 `channel,order_id,trade_no,amount,fee`，渠道为 WX 或 ALI，金额和实际手续费为分。文件准备好后原子改名为 .csv。后台每分钟扫描一次，核验支付单、交易号和金额后更新手续费。全部成功后文件标记为 .done，差异保留并告警。系统未直接登录渠道平台下载账单。

## 设备与存储

- 服务内置 HTTP 和 MQTT 适配。MQTT_URL 指向已有代理，MQTT_USER 与 MQTT_PASSWORD 为服务端账号。未配置代理时可通过 HTTP 上报和领取指令。接入真实板时按现有协议映射，确认设备上电默认锁定、离线过期、指令去重、断线重连和单次授权。设备状态阈值取 OFFLINE_SECONDS，默认 90 秒。授权等待时间取 START_WINDOW_SECONDS，默认 600 秒。
- 数据库是支付和设备授权的权威记录。Redis 用于设备最新状态缓存和按店发布。配置 TD_URL 指向可用的 TDengine REST 服务根地址，TD_AUTH 填用户名和密码组合，格式为 user:password。归档失败时业务库保留原始遥测。部署单实例后台，数据库任务记录负责重试。
- ART_ROOT 对应本地持久卷。预建私有 S3_BUCKET，配置 S3_ENDPOINT、S3_KEY 和 S3_SECRET。单文件默认上限 64 MB。云端暂不可用时保留文件并告警，定时重试。本地缺件或摘要不符时回读云端，校验 SHA-256 后恢复。演示环境未配置 S3 时使用单独的本地目录模拟远端。
- 正式环境需要自行配置外部 MQTT、TDengine 和 S3 服务。Compose 只包含应用、MySQL、Redis。上线前备份数据库、本地卷、渠道配置并进行恢复演练。切换版本前暂停新交易，核对未完成订单与分账任务。回滚时保留金融流水，避免旧备份覆盖已经发生的渠道交易。
