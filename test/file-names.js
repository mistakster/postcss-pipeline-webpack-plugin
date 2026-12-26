const { describe, it } = require('node:test');
const assert = require('assert');
const path = require('path');
const fsModule = require('fs');
const os = require('os');
const webpack = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const postcss = require('postcss');
const nullPlugin = require('./helpers/postcss-null-plugin');
const PostCssPipelineWebpackPlugin = require('../lib/postcss-pipeline-webpack-plugin');

let destPath;

function runner(config) {
  const fs = Object.assign({}, fsModule);

  // every build gets its own empty output directory
  destPath = fsModule.mkdtempSync(path.join(os.tmpdir(), 'pipeline-'));

  const compiler = webpack(Object.assign({}, config, {
    output: Object.assign({}, config.output, { path: destPath })
  }));

  return new Promise((resolve, reject) => {
    compiler.run((err, stats) => {
      if (err) {
        return reject(err);
      }

      const jsonStats = stats.toJson();

      if (jsonStats.errors.length > 0) {
        return reject(new Error(jsonStats.errors[0]));
      }

      if (jsonStats.warnings.length > 0) {
        return reject(new Error(jsonStats.warnings[0]));
      }

      fs.getAssets = function () {
        return jsonStats.assets.map(a => a.name);
      };

      resolve(fs);
    })
  });
}

const baseConfig = {
  mode: 'production',

  entry: './test/fixtures/main.css',

  output: {
    filename: '[name].js'
  },

  module: {
    rules: [{
      test: /\.css$/,
      use: [
        MiniCssExtractPlugin.loader,
        'css-loader'
      ]
    }]
  },

  plugins: []
};

function buildConfig(plugins, options) {
  return Object.assign({}, baseConfig, {
    plugins: baseConfig.plugins.concat(plugins)
  }, options);
}

describe('File name integration test', function () {
  it('should use transformName function to generate new names', { timeout: 5000 }, function () {
    const config = buildConfig([
      new MiniCssExtractPlugin({
        filename: '[name]-[chunkhash].css'
      }),
      new PostCssPipelineWebpackPlugin({
        processor: postcss([nullPlugin]),
        transformName: name => 'critical-' + name
      })
    ]);

    return runner(config)
      .then(fs => {
        const files = fs.readdirSync(destPath);

        assert.strictEqual(files.length, 3);
        assert(files.some(file => /^main-[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');
        assert(files.some(file => /^critical-main-[0-9a-f]{20}\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');

        return fs;
      })
      .then(fs => {
        const assets = fs.getAssets();

        assert.strictEqual(assets.length, 3);
        assert(assets.some(a => /^main-[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
        assert(assets.some(a => /^critical-main-[0-9a-f]{20}\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
      });
  });

  it('should use prefix for the file names', { timeout: 5000 }, function () {
    const config = buildConfig([
      new MiniCssExtractPlugin({
        filename: '[name].[chunkhash].css'
      }),
      new PostCssPipelineWebpackPlugin({
        processor: postcss([nullPlugin]),
        prefix: 'prefix',
        suffix: null
      })
    ]);

    return runner(config)
      .then(fs => {
        const files = fs.readdirSync(destPath);

        assert.strictEqual(files.length, 3);
        assert(files.some(file => /^main\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');
        assert(files.some(file => /^prefix\.main\.[0-9a-f]{20}\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');

        return fs;
      })
      .then(fs => {
        const assets = fs.getAssets();

        assert.strictEqual(assets.length, 3);
        assert(assets.some(a => /^main\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
        assert(assets.some(a => /^prefix\.main\.[0-9a-f]{20}\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
      });
  });

  it('should use both prefix and suffix for the file names', { timeout: 5000 }, function () {
    const config = buildConfig([
      new MiniCssExtractPlugin({
        filename: '[name].[chunkhash].css'
      }),
      new PostCssPipelineWebpackPlugin({
        processor: postcss([nullPlugin]),
        prefix: 'prefix',
        suffix: 'suffix'
      })
    ]);

    return runner(config)
      .then(fs => {
        const files = fs.readdirSync(destPath);

        assert.strictEqual(files.length, 3);
        assert(files.some(file => /^main\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');
        assert(files.some(file => /^prefix\.main\.[0-9a-f]{20}\.suffix\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');

        return fs;
      })
      .then(fs => {
        const assets = fs.getAssets();

        assert.strictEqual(assets.length, 3);
        assert(assets.some(a => /^main\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
        assert(assets.some(a => /^prefix\.main\.[0-9a-f]{20}\.suffix\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
      });
  });

  it('should generate expected files for the template without query params', { timeout: 5000 }, function () {
    const config = buildConfig([
      new MiniCssExtractPlugin({
        filename: '[name].[chunkhash].css'
      }),
      new PostCssPipelineWebpackPlugin({
        processor: postcss([nullPlugin])
      })
    ]);

    return runner(config)
      .then(fs => {
        const files = fs.readdirSync(destPath);

        assert.strictEqual(files.length, 3);
        assert(files.some(file => /^main\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');
        assert(files.some(file => /^main\.[0-9a-f]{20}\.processed\.[0-9a-f]{20}\.css$/.test(file)), 'Generated styles is missing');

        return fs;
      })
      .then(fs => {
        const assets = fs.getAssets();

        assert.strictEqual(assets.length, 3);
        assert(assets.some(a => /^main\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
        assert(assets.some(a => /^main\.[0-9a-f]{20}\.processed\.[0-9a-f]{20}\.css$/.test(a)), 'Generated styles is missing');
      });
  });

  it('should generate expected files for the template with query params', { timeout: 5000 }, function () {
    const config = buildConfig([
      new MiniCssExtractPlugin({
        filename: '[name].css?[chunkhash]'
      }),
      new PostCssPipelineWebpackPlugin({
        processor: postcss([nullPlugin])
      })
    ]);

    return runner(config)
      .then(fs => {
        const files = fs.readdirSync(destPath);

        assert.strictEqual(files.length, 3);
        assert(files.some(file => /^main\.css$/.test(file)), 'Generated styles is missing');
        assert(files.some(file => /^main\.processed.css$/.test(file)), 'Generated styles is missing');

        return fs;
      })
      .then(fs => {
        const assets = fs.getAssets();

        assert.strictEqual(assets.length, 3);
        assert(assets.some(a => /^main\.css\?[0-9a-f]{20}$/.test(a)), 'Generated styles is missing');
        assert(assets.some(a => /^main\.processed\.css\?[0-9a-f]{20}\.[0-9a-f]{20}$/.test(a)), 'Generated styles is missing');
      });
  });
});
