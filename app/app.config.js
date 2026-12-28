// app.json 是主配置；这里只在放了 Firebase 客户端配置时挂上它（没有也能正常构建，只是收不到远端推送）。
const fs = require('fs');
const path = require('path');
// 版本号由商店打包流程传入（每次上传必须比上一次大）。
module.exports = ({ config }) => {
  const versionCode = Number(process.env.ANDROID_VERSION_CODE);
  const buildNumber = Number(process.env.IOS_BUILD_NUMBER);
  const firebase = fs.existsSync(path.join(__dirname, 'google-services.json'));
  return {
    ...config,
    ...(Number.isInteger(buildNumber) && buildNumber > 0 ? { ios: { ...config.ios, buildNumber: String(buildNumber) } } : {}),
    android: {
      ...config.android,
      ...(firebase ? { googleServicesFile: './google-services.json' } : {}),
      ...(Number.isInteger(versionCode) && versionCode > 0 ? { versionCode } : {}),
    },
  };
};
