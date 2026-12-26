/** 发布接口的两道门：条款门禁（#212）与敏感词过滤顺序（带图提交时过滤器要能读到正文） */
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../routes', name), 'utf8');

/** 取某条路由声明里，从声明开始到最终处理器之前的中间件链 */
function chain(source, marker) {
  const start = source.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('async (req, res', start));
}

describe('敏感词过滤排在图片解析之后', () => {
  it.each([
    ['posts.js', "router.post('/', authenticateToken", 'treeholeImagesUpload'],
    ['marketplace.js', "router.post('/items'", 'itemImagesUpload'],
    ['canteen.js', "router.post('/products/:productId/comments'", 'commentImagesUpload'],
    ['square.js', "router.post('/trending/:id/posts'", 'postImagesUpload'],
    ['clubs.js', "router.post('/:id/activities'", 'activityImagesUpload'],
    ['clubs.js', "router.post('/:id/posts'", 'activityImagesUpload'],
  ])('%s %s', (file, marker, upload) => {
    const head = chain(read(file), marker);
    expect(head.indexOf(upload)).toBeGreaterThan(-1);
    expect(head.indexOf('sensitiveWordFilter')).toBeGreaterThan(head.indexOf(upload));
  });
});

describe('五类发布都过条款门禁', () => {
  it.each([
    ['posts.js', "router.post('/', authenticateToken"],
    ['confessions.js', "router.post('/', authenticateToken"],
    ['marketplace.js', "router.post('/items'"],
    ['errands.js', "router.post('/', authenticateToken"],
    ['clubs.js', "router.post('/:id/activities'"],
    ['clubs.js', "router.post('/:id/posts'"],
  ])('%s %s', (file, marker) => {
    expect(chain(read(file), marker)).toContain('requireCurrentTerms');
  });
});
