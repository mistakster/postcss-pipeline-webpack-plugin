const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, after } = require('node:test');
const webpack = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const postcss = require('postcss');
const PostCssPipelineWebpackPlugin = require('..');

const outputs = [];

after(() => outputs.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));

function build(plugin) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-'));
  outputs.push(dir);

  const compiler = webpack({
    mode: 'production',
    entry: './test/fixtures/main.css',
    output: { path: dir },
    module: { rules: [{ test: /\.css$/, use: [MiniCssExtractPlugin.loader, 'css-loader'] }] },
    plugins: [
      new MiniCssExtractPlugin({ filename: 'styles.css' }),
      new PostCssPipelineWebpackPlugin({ processor: postcss([plugin]) })
    ]
  });

  return new Promise((resolve, reject) => {
    compiler.run((err, stats) => {
      if (err) {
        return reject(err);
      }

      resolve({ json: stats.toJson(), files: fs.readdirSync(dir) });
    });
  });
}

describe('Diagnostics', () => {
  it('should report PostCSS warnings to webpack', { timeout: 5000 }, async () => {
    const { json, files } = await build({
      postcssPlugin: 'warning-plugin',
      Once(root, { result }) {
        result.warn('look out');
      }
    });

    assert.equal(json.errors.length, 0);
    assert.equal(json.warnings.length, 1);
    assert.match(json.warnings[0].message, /styles\.css.*warning-plugin: look out/s);
    assert.ok(files.includes('styles.processed.css'));
  });

  it('should report a failed pipeline as a compilation error', { timeout: 5000 }, async () => {
    const { json, files } = await build({
      postcssPlugin: 'failing-plugin',
      Once(root) {
        throw root.error('broken styles');
      }
    });

    assert.equal(json.errors.length, 1);
    assert.match(json.errors[0].message, /styles\.css.*broken styles/s);
    assert.deepEqual(json.assets.map(asset => asset.name).filter(name => name.endsWith('.css')), ['styles.css']);
    // production builds write nothing when there are errors
    assert.deepEqual(files, []);
  });

  it('should reject when a pipeline fails outside of webpack', async () => {
    const plugin = new PostCssPipelineWebpackPlugin({
      processor: postcss([{
        postcssPlugin: 'failing-plugin',
        Once() {
          throw new Error('broken styles');
        }
      }])
    });

    await assert.rejects(
      plugin.executePipeline({ 'styles.css': new webpack.sources.RawSource('a {}') }),
      /broken styles/
    );
  });
});

describe('File names on Windows', () => {
  it('should keep forward slashes in asset names', async () => {
    // on Windows `path` is `path.win32`, and `path.posix` is a different object
    const { parse, format, posix } = path;
    path.posix = Object.assign({}, posix);
    Object.assign(path, { parse: path.win32.parse, format: path.win32.format });

    try {
      const plugin = new PostCssPipelineWebpackPlugin({ processor: postcss([{ postcssPlugin: 'noop' }]) });
      const assets = await plugin.executePipeline({ 'css/main.css': new webpack.sources.RawSource('') });

      assert.deepEqual(Object.keys(assets), ['css/main.css', 'css/main.processed.css']);
    } finally {
      Object.assign(path, { parse, format, posix });
    }
  });
});
