/** Keep WeChat's plain-object API errors visible instead of reporting an empty scan. */
export function getBleScanErrorMessage(error: unknown): string {
  const detail = error && typeof error === 'object'
    ? error as { errCode?: number; errMsg?: string; message?: string }
    : {}
  const message = detail.errMsg || detail.message ||
    (typeof error === 'string' ? error : '未知蓝牙错误')
  const code = detail.errCode === undefined ? '' : `（错误码 ${detail.errCode}）`
  let hint = '蓝牙搜索失败，请重试。'
  if (/privacy|隐私/i.test(message)) {
    hint = '微信隐私授权未完成或接口未声明，请核对后台“访问你的蓝牙”声明并同意隐私指引。'
  } else if (/auth.*den(y|ied)|authorize:fail/i.test(message)) {
    hint = '蓝牙授权被拒绝，请在小程序设置及手机微信权限中允许蓝牙访问。'
  } else if (/location|定位/i.test(message)) {
    hint = '请检查手机定位开关和微信的定位权限后重新搜索。'
  } else if (detail.errCode === 10001) {
    hint = '手机蓝牙不可用，请检查蓝牙开关和微信的蓝牙权限。'
  }
  return `${hint}\n${message}${code}`
}
