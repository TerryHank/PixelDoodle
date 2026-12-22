module.exports = {
  presets: [['taro', { framework: 'react', ts: true }], 'module:@react-native/babel-preset'],
  plugins: [require.resolve('./babel-plugin-pixeldoodle-i18n.cjs')]
}
