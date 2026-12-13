/**
 * 后端入口合并守卫（新一轮-阶段1-04）
 *
 * 合并 main 时，两侧都在改 server.js：上游下线了 materials 模块，交付侧新增了
 * 校园快讯与院系目录路由。文本合并一旦「吃掉」一侧，接口会静默消失，任何现有用例
 * 都不会红。这里只断言「注册在 / 引用为零」，接口行为归交付方自己的用例。
 */

const fs = require('fs');
const path = require('path');

const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

describe('后端入口（合并守卫）', () => {
  it('注册了 01–05 交付新增的校园快讯与院系目录路由', () => {
    expect(serverSource).toContain("require('./services/campusNews')");
    expect(serverSource).toContain("'/api/campus-news'");
    expect(serverSource).toContain("'/api/admin/campus-news'");
    expect(serverSource).toContain("'/api/academic-directory'");
  });

  it('不再引用已下线的 materials 模块', () => {
    expect(serverSource).not.toMatch(/routes\/materials/);
    expect(serverSource).not.toMatch(/materialUpload/);
    expect(serverSource).not.toMatch(/githubMaterials/);
    expect(serverSource).not.toMatch(/shared\/api\/materials/);
  });

  it('预览与通知路由注册仍在', () => {
    expect(serverSource).toContain("require('./routes/preview')");
    expect(serverSource).toContain("require('./routes/notifications')");
  });

  it('启动时挂上快讯投放循环', () => {
    expect(serverSource).toContain('campusNewsRoutes.startDeliveryLoop()');
  });
});
