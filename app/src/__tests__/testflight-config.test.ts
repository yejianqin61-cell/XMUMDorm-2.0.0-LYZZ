/** TestFlight 上传前提：加密声明、递增的构建号、流程里不写死账号信息。 */
import { readFileSync } from 'fs';
import path from 'path';

const app = require('../../app.json').expo;
const configure = require('../../app.config.js');

afterEach(() => { delete process.env.IOS_BUILD_NUMBER; });

it('声明只用豁免类加密，上传后不用每次手动回答', () => {
  expect(app.ios.config.usesNonExemptEncryption).toBe(false);
});

it('构建号由打包流程传入', () => {
  process.env.IOS_BUILD_NUMBER = '42';
  expect(configure({ config: app }).ios).toMatchObject({ buildNumber: '42', bundleIdentifier: 'com.xmumdorm.app' });
});

it('没传构建号时不改 iOS 配置', () => {
  expect(configure({ config: app }).ios).toEqual(app.ios);
});

it('账号与密钥只从 Secrets 读，并核对推送能力', () => {
  const workflow = readFileSync(path.join(__dirname, '../../../.github/workflows/app-testflight.yml'), 'utf8');
  for (const name of ['APPLE_TEAM_ID', 'ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8']) {
    expect(workflow).toContain(`secrets.${name}`);
  }
  expect(workflow).not.toContain('-----BEGIN');
  expect(workflow).toContain("Print :aps-environment");
});

it('手动签名用的 IPA 也带递增构建号', () => {
  const workflow = readFileSync(path.join(__dirname, '../../../.github/workflows/app-ios.yml'), 'utf8');
  expect(workflow).toContain('IOS_BUILD_NUMBER: ${{ github.run_number }}');
});
