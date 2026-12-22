import Taro from '@tarojs/taro'
import apkStrings from './apk-strings.generated.json'

type AppLanguage = 'zh-CN' | 'en'

const USER_PROFILE_STORAGE_KEY = 'pixeldoodle:user-profile'
const NEVER_TRANSLATE = new Set(['所发布内容含违规信息'])

const CUSTOM_TRANSLATIONS: Record<string, string> = {
  '创物集拼豆显示板': 'PixelDoodle Bead Display',
  '创物集 DIY 拼豆免责声明': 'PixelDoodle DIY Bead Art Disclaimer',
  '简体中文': 'Simplified Chinese',
  '英语': 'English',
  '豆仓': 'Bean Warehouse',
  '已阅读并同意《免责声明》': 'I have read and agree to the Disclaimer',
  'DIY拼豆首页': 'DIY Bead Art Home',
  '开始自由创作': 'Start Free Creation',
  '连接拼豆设备': 'Connect Bead Device',
  '激发想象，随心创作': 'Create anything you imagine',
  '保留硬边，不平滑原像素': 'Preserve hard pixel edges without smoothing',
  '照片转拼豆': 'Photo to Bead Art',
  '等比取样，量化为拼豆色': 'Sample proportionally and map to bead colors',
  '优秀作品，随时搜索': 'Search curated artwork anytime',
  '语言设置已保存': 'Language saved',
  '检查蓝牙并连接设备': 'Check Bluetooth and connect a device',
  '检查相机/相册权限': 'Check camera/photo permission',
  '图片权限可用': 'Image permission is available',
  '浏览器支持，连接时请求授权': 'Supported; permission is requested when connecting',
  '当前浏览器不支持 Web Bluetooth': 'Web Bluetooth is not supported in this browser',
  '选择图片时由系统请求授权': 'The system requests permission when selecting an image',
  '用于作品、豆仓和设置数据': 'Stores artwork, inventory, and settings',
  '当前离线，仍可本地创作': 'Offline; local creation is still available',
  '网络已连接': 'Network connected',
  '设备状态已刷新': 'Device status refreshed',
  '设备操作失败': 'Device operation failed',
  '当前设备不支持亮度控制': 'This device does not support brightness control',
  '亮度请输入 10–100': 'Enter a brightness from 10 to 100',
  '亮度已同步到实体屏': 'Brightness synced to the physical display',
  '当前设备不支持屏幕电源控制': 'This device does not support display power control',
  '当前设备不支持硬件清屏': 'This device does not support hardware clear',
  '当前设备不支持硬件旋转': 'This device does not support hardware rotation',
  '实体屏已开启': 'Physical display turned on',
  '实体屏已关闭': 'Physical display turned off',
  '实体屏已清除': 'Physical display cleared',
  '确定清除实体拼豆屏显示内容吗？': 'Clear the connected physical bead display?',
  '设备昵称已保存到当前小程序': 'Device nickname saved in this mini program',
  '请先刷新设备状态，获取 CID/PID': 'Refresh device status to read CID/PID first',
  '当前设备暂无可用固件更新': 'No firmware update is available for this device',
  '检查设备固件': 'Check device firmware',
  '刷新实体设备状态': 'Refresh physical device status',
  '打开设备与云端中心': 'Open Device & Cloud Center',
  '固件已通过 SHA-256 固定；小程序端 JL OTA 传输需配套升级协议与固件包后启用。': 'Firmware is SHA-256 pinned. JL OTA transfer requires the matching protocol and firmware package.',
  '支持本地 CWJ1、带有效期的 HTAPP 服务端分享口令，以及小红书链接/分享文本。': 'Supports local CWJ1 tokens, expiring HTAPP server tokens, and Xiaohongshu links or share text.',
  '为最近保存的图纸生成 HTAPP 分享口令': 'Create an HTAPP token for the latest saved pattern',
  '请先保存一张本地图纸': 'Save a local pattern first',
  '请先登录账号再生成服务端分享口令': 'Sign in before creating a server share token',
  '分享口令识别成功': 'Share token recognized',
  '分享口令识别失败': 'Unable to recognize the share token',
  '图纸已导入': 'Pattern imported',
  '选择识别方式': 'Choose Recognition Method',
  'ONNX 高精度': 'ONNX High Accuracy',
  'PaddleOCR + 颜色': 'PaddleOCR + Color',
  '普通颜色量化': 'Standard Color Quantization',
  '简单网格量化': 'Simple Grid Quantization',
  '配色方案': 'Color Scheme',
  '颜色套餐（颜色数量）': 'Color Set (Color Count)',
  '钉板尺寸': 'Pegboard Size',
  '开始创作': 'Start Creating',
  '生成预览中…': 'Generating Preview…',
  '正在更新预览…': 'Updating Preview…',
  '保存到本地图库': 'Save to Local Gallery',
  '作品总览': 'Artwork Overview',
  '大于 40,000 格，已启用轻量分区预览': 'Over 40,000 cells; lightweight partition preview is enabled',
  '当前区与全图编辑实时同步': 'The current partition stays synchronized with the full artwork',
  '分区板型': 'Partition Board',
  '上一页': 'Previous',
  '下一页': 'Next',
  '发送当前区': 'Send Partition',
  '连接并发送当前区': 'Connect & Send Partition',
  '检查固件更新': 'Check Firmware Update',
  'License 已激活': 'License activated',
  'License 激活失败': 'License activation failed',
  '请先登录账号': 'Sign in first',
  '手机号': 'Phone Number',
  '验证码': 'Verification Code',
  '处理中…': 'Processing…',
  '请稍候': 'Please wait',
  '退出中…': 'Signing out…',
  '未绑定': 'Not linked',
  '同步云端': 'Cloud Sync',
  '云端已同步': 'Cloud synced',
  '离线模式': 'Offline mode',
  '本机缓存': 'Local cache',
  '连接并发送': 'Connect & Send',
  '正在发送...': 'Sending…',
  '实体屏控制': 'Physical Display Controls',
  '开屏': 'Power On',
  '关屏': 'Power Off',
  '清屏': 'Clear Display',
  '设置亮度': 'Set Brightness',
  '保存昵称': 'Save Nickname',
  '最新版本：': 'Latest Version: ',
  '暂无更新说明': 'No release notes',
  '本地创作': 'Local Creation',
  '小红书素材': 'Xiaohongshu Material',
  '外部图片下载失败': 'External image download failed',
  '外部图片导入失败': 'External image import failed',
  '正在下载外部图片': 'Downloading External Image',
  '预览已更新': 'Preview Updated',
  '生成预览中': 'Generating Preview',
  '图片上传失败': 'Image upload failed',
  '当前没有可发送的图案': 'There is no pattern to send',
  '图案已发送到设备': 'Pattern sent to the device',
  '图案发送失败': 'Failed to send the pattern',
  '作品已保存到本地图库': 'Artwork saved to the local gallery',
  '蓝牙连接失败': 'Bluetooth connection failed',
  '蓝牙连接成功，但设备 UUID 为空': 'Bluetooth connected but the device UUID is empty',
  '该设备已被停用': 'This device has been disabled',
  '导入并编辑': 'Import & Edit',
  '立即识别': 'Recognize Now',
  '识别中…': 'Recognizing…',
  '为最近保存的图纸生成 HTAPP 分享口令': 'Create HTAPP Token for Latest Pattern'
}

const PHRASE_TRANSLATIONS: Array<[string, string]> = [
  ['请先', 'Please '], ['失败', ' failed'], ['成功', ' successful'], ['已连接', 'Connected'],
  ['未连接', 'Not Connected'], ['已就绪', 'Ready'], ['未就绪', 'Not Ready'],
  ['当前', 'Current '], ['设备', 'Device'], ['实体屏', 'Physical Display'],
  ['图案', 'Pattern'], ['图纸', 'Pattern'], ['作品', 'Artwork'], ['颜色', 'Color'],
  ['库存', 'Inventory'], ['豆仓', 'Bean Warehouse'], ['分享口令', 'Share Token'],
  ['保存', 'Save'], ['删除', 'Delete'], ['取消', 'Cancel'], ['确认', 'Confirm'],
  ['返回', 'Back'], ['继续', 'Continue'], ['导入', 'Import'], ['导出', 'Export'],
  ['登录', 'Sign In'], ['注册', 'Register'], ['退出', 'Sign Out'], ['设置', 'Settings'],
  ['检查', 'Check'], ['连接', 'Connect'], ['刷新', 'Refresh'], ['清空', 'Clear'],
  ['搜索', 'Search'], ['选择', 'Select'], ['开始', 'Start'], ['完成', 'Complete'],
  ['上传', 'Upload'], ['下载', 'Download'], ['本地', 'Local'], ['云端', 'Cloud'],
  ['昵称', 'Nickname'], ['用户名', 'Username'], ['密码', 'Password'], ['邮箱', 'Email'],
  ['手机', 'Phone'], ['亮度', 'Brightness'], ['旋转', 'Rotate'], ['版本', 'Version'],
  ['可用', 'Available'], ['不可用', 'Unavailable'], ['处理中', 'Processing'],
  ['正在', 'In Progress '], ['暂无', 'None'], ['默认', 'Default'], ['全部', 'All'],
  ['上一步', 'Previous'], ['下一步', 'Next'], ['主页', 'Home'], ['我的', 'Profile'],
  ['社区', 'Community'], ['素材', 'Materials'], ['图库', 'Gallery'], ['自由创作', 'Free Create']
]

function initialLanguage(): AppLanguage {
  try {
    return Taro.getStorageSync(USER_PROFILE_STORAGE_KEY)?.language === 'en' ? 'en' : 'zh-CN'
  } catch {
    return 'zh-CN'
  }
}

let activeLanguage: AppLanguage = initialLanguage()
const translationCache = new Map<string, string>()

function updateDocumentLanguage(language: AppLanguage) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
    document.documentElement.classList.add('notranslate')
    let meta = document.querySelector<HTMLMetaElement>('meta[name="google"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'google'
      document.head.appendChild(meta)
    }
    meta.content = 'notranslate'
  }
}

updateDocumentLanguage(activeLanguage)

export function setRuntimeLanguage(language: AppLanguage) {
  activeLanguage = language
  translationCache.clear()
  updateDocumentLanguage(language)
}

function preserveWhitespace(source: string, translated: string) {
  const leading = source.match(/^\s*/)?.[0] || ''
  const trailing = source.match(/\s*$/)?.[0] || ''
  return `${leading}${translated}${trailing}`
}

export function translateText(value: string) {
  if (activeLanguage !== 'en' || !/[\u4e00-\u9fff]/.test(value) || NEVER_TRANSLATE.has(value.trim())) {
    return value
  }
  const cached = translationCache.get(value)
  if (cached) return cached
  const source = value.trim()
  const exact = CUSTOM_TRANSLATIONS[source] || (apkStrings as Record<string, string>)[source]
  if (exact) {
    const result = preserveWhitespace(value, exact)
    translationCache.set(value, result)
    return result
  }

  let translated = source
  const apkEntries = Object.entries(apkStrings as Record<string, string>)
    .filter(([chinese]) => chinese.length >= 2 && translated.includes(chinese))
    .sort((left, right) => right[0].length - left[0].length)
  for (const [chinese, english] of apkEntries) translated = translated.replaceAll(chinese, english)
  for (const [chinese, english] of PHRASE_TRANSLATIONS) translated = translated.replaceAll(chinese, english)
  const result = preserveWhitespace(value, translated)
  translationCache.set(value, result)
  return result
}
