// app.json 是主配置；这里只在放了 Firebase 客户端配置时挂上它（没有也能正常构建，只是收不到远端推送）。
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) =>
  fs.existsSync(path.join(__dirname, 'google-services.json'))
    ? { ...config, android: { ...config.android, googleServicesFile: './google-services.json' } }
    : config;
