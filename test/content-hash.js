const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const webpack = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const postcss = require('postcss');
const Plugin = require('..');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-'));
const source = name => path.join(root, name);

before(() => {
  fs.writeFileSync(source('lazy.css'), '.lazy { color: red; }\n');
  fs.writeFileSync(source('lazy.js'), "import './lazy.css';\n");
  fs.writeFileSync(source('index.js'), "import('./lazy.js');\n");
  fs.writeFileSync(source('one.css'), '.one { color: red; }\n');
  fs.writeFileSync(source('two.css'), '.two { color: red; }\n');
});

after(() => fs.rmSync(root, { recursive: true, force: true }));

// appends a comment, so every variant of the pipeline gives different content
const mark = text => postcss([{
  postcssPlugin: 'mark',
  OnceExit(css) {
    css.append(postcss.comment({ text }));
  }
}]);

function build(pipelines, { filename = '[name].[contenthash:8].css', entry = './index.js', ...extra } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'dist-'));
  const compiler = webpack({
    mode: 'production',
    devtool: false,
    context: root,
    entry,
    output: { path: dir, publicPath: '' },
    resolveLoader: { modules: [path.resolve(__dirname, '../node_modules')] },
    module: { rules: [{ test: /\.css$/, use: [MiniCssExtractPlugin.loader, 'css-loader'] }] },
    plugins: [
      new MiniCssExtractPlugin({ filename, chunkFilename: filename }),
      ...pipelines.map(options => new Plugin(options))
    ],
    ...extra
  });

  return new Promise((resolve, reject) => {
    compiler.run((err, stats) => {
      if (err || stats.hasErrors()) {
        return reject(err || new Error(stats.toString()));
      }

      const files = fs.readdirSync(dir).sort();
      const css = files.filter(name => name.endsWith('.css'));
      const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
      const runtime = files.filter(name => name.endsWith('.js')).map(read).join('\n');

      resolve({ css, read, runtime });
    });
  });
}

// returns the only hash shared by the files, which must be named after the given templates
function sharedHash(names, ...templates) {
  const hashes = templates.map(template => {
    const pattern = new RegExp(`^${template.replace(/\./g, '\\.').replace('#', '([0-9a-f]{8})')}$`);
    const found = names.filter(name => pattern.test(name));
    assert.equal(found.length, 1, `${template} in ${names.join(', ')}`);
    return found[0].match(pattern)[1];
  });

  assert.equal(new Set(hashes).size, 1, `different hashes: ${names.join(', ')}`);

  return hashes[0];
}

// the runtime keeps a hash of every lazy CSS file to build its URL
const assertLoadable = (runtime, hash) => assert.ok(runtime.includes(hash), `runtime doesn't know ${hash}`);

const ID = '[0-9]+';
const lazy = (names, ...suffixes) => {
  const id = names[0].match(new RegExp(`^${ID}`))[0];
  return sharedHash(names, ...suffixes.map(suffix => `${id}.#${suffix}.css`));
};

describe('Content hash of processed files', { timeout: 60000 }, () => {
  it('should follow the pipeline and keep the files paired', async () => {
    const run = async text => {
      const { css, runtime } = await build([{ processor: mark(text) }]);
      const hash = lazy(css, '', '.processed');
      assertLoadable(runtime, hash);
      return hash;
    };

    const blue = await run('blue');

    assert.notEqual(await run('green'), blue);
    assert.equal(await run('blue'), blue);
  });

  it('should share one hash through a chain of pipelines', async () => {
    const run = async text => {
      const { css } = await build([
        { processor: mark('first'), suffix: 'critical' },
        { processor: mark(text), suffix: 'min', predicate: name => /critical\.css$/.test(name) }
      ]);
      return lazy(css, '', '.critical', '.critical.min');
    };

    assert.notEqual(await run('blue'), await run('green'));
  });

  it('should keep a file processed in place loadable', async () => {
    const run = async text => {
      const { css, read, runtime } = await build([{ processor: mark(text), suffix: null }]);
      const hash = lazy(css, '');
      assertLoadable(runtime, hash);
      assert.match(read(css[0]), new RegExp(text));
      return hash;
    };

    assert.notEqual(await run('blue'), await run('green'));
  });

  ['derived first', 'in place first'].forEach(order => {
    it(`should keep the files paired, ${order}`, async () => {
      const pipelines = [
        { processor: mark('derived'), suffix: 'critical', predicate: name => !name.includes('critical') },
        { processor: mark('in place'), suffix: null }
      ];
      const { css, runtime } = await build(order === 'derived first' ? pipelines : pipelines.reverse());

      assertLoadable(runtime, lazy(css, '', '.critical'));
    });
  });

  it('should point the source map comment at the file itself', async () => {
    const { css, read } = await build(
      [{ processor: mark('blue'), map: { inline: false } }],
      { devtool: 'source-map' }
    );

    css.forEach(name => {
      assert.deepEqual(read(name).match(/sourceMappingURL=[^\s*]+/g), [`sourceMappingURL=${name}.map`]);
    });
  });

  it('should not fail when a fixed name is used for several files', async () => {
    const { css } = await build(
      [{ processor: mark('blue'), transformName: () => 'all.css' }],
      { entry: { one: './one.css', two: './two.css' } }
    );

    assert.equal(css.length, 3);
    assert.ok(css.includes('all.css'));
  });

  it('should leave the original alone when the new name has no hash', async () => {
    const run = async text => {
      const { css } = await build(
        [{ processor: mark(text), transformName: () => 'all.css' }],
        { entry: { one: './one.css' } }
      );
      return css;
    };

    assert.deepEqual(await run('blue'), await run('green'));
  });

  [
    ['realContentHash is off', { optimization: { realContentHash: false } }],
    ['[chunkhash] is used', { filename: '[name].[chunkhash:8].css' }],
    ['[fullhash] is used', { filename: '[name].[fullhash:8].css' }]
  ].forEach(([title, options]) => {
    it(`should keep the names paired when ${title}`, async () => {
      const { css, runtime } = await build([{ processor: mark('blue') }], options);

      assertLoadable(runtime, lazy(css, '', '.processed'));
    });
  });
});
