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
  const dir = extra.output ? extra.output.path : fs.mkdtempSync(path.join(root, 'dist-'));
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

      const assets = stats.toJson({ all: false, assets: true }).assets
        .map(asset => asset.name).filter(name => name.includes('.css')).sort();

      resolve({ css, read, runtime, assets });
    });
  });
}

const HASH = '([0-9a-f]{8})';

// finds the only file named after the template, where `#` stands for a hash
function match(names, template) {
  const pattern = new RegExp(`^${template.replace(/[.?]/g, '\\$&').replace(/#/g, HASH)}$`);
  const found = names.filter(name => pattern.test(name));
  assert.equal(found.length, 1, `${template} in ${names.join(', ')}`);

  return found[0].match(pattern).slice(1);
}

// the runtime keeps a hash of every lazy CSS file to build its URL
const assertLoadable = (runtime, hash) => assert.ok(runtime.includes(hash), `runtime doesn't know ${hash}`);

// the chunk id which starts the names of the lazy CSS files
const chunk = names => names[0].match(/^[0-9]+/)[0];

// checks the original and the new file, and returns their hashes
function pair(names, suffix = 'processed') {
  const id = chunk(names);
  const [original] = match(names, `${id}.#.css`);
  const [shared, content] = match(names, `${id}.#.${suffix}.#.css`);
  assert.equal(shared, original, `files are not paired: ${names.join(', ')}`);

  return { original, content };
}

describe('Content hash of processed files', { timeout: 60000 }, () => {
  const kinds = ['contenthash', 'chunkhash', 'fullhash'];

  [true, false].forEach(realContentHash => {
    kinds.forEach(kind => {
      const options = { filename: `[name].[${kind}:8].css`, optimization: { realContentHash } };

      it(`should follow the pipeline with [${kind}], realContentHash: ${realContentHash}`, async () => {
        const run = async text => {
          const { css, runtime } = await build([{ processor: mark(text) }], options);
          const hashes = pair(css);
          assertLoadable(runtime, hashes.original);
          return hashes;
        };

        const blue = await run('blue');
        const green = await run('green');

        assert.notEqual(green.content, blue.content);
        // the untouched file keeps its name
        assert.equal(green.original, blue.original);
        assert.deepEqual(await run('blue'), blue);
      });
    });
  });

  it('should keep one added hash through a chain of pipelines', async () => {
    const run = async text => {
      const { css } = await build([
        { processor: mark('first'), suffix: 'critical' },
        { processor: mark(text), suffix: 'min', predicate: name => /critical\.css$/.test(name) }
      ]);
      assert.equal(css.length, 3, css.join(', '));
      const last = pair(css, 'critical.min');
      assert.equal(pair(css, 'critical').original, last.original);
      return last.content;
    };

    assert.notEqual(await run('blue'), await run('green'));
  });

  it('should keep the added hash up to date in a file processed again in place', async () => {
    const run = async text => {
      const { css } = await build(
        [
          { processor: mark('first') },
          { processor: mark(text), suffix: null, predicate: name => name.includes('processed') }
        ],
        { optimization: { realContentHash: false } }
      );
      assert.equal(css.length, 2, css.join(', '));
      return pair(css).content;
    };

    assert.notEqual(await run('blue'), await run('green'));
  });

  it('should keep a file processed in place loadable', async () => {
    const run = async text => {
      const { css, read, runtime } = await build([{ processor: mark(text), suffix: null }]);
      const [hash] = match(css, `${chunk(css)}.#.css`);
      assertLoadable(runtime, hash);
      assert.match(read(css[0]), new RegExp(text));
      return hash;
    };

    assert.notEqual(await run('blue'), await run('green'));
  });

  it('should not rename a file of webpack processed in place', async () => {
    const { css, runtime } = await build(
      [{ processor: mark('blue'), suffix: null }],
      { optimization: { realContentHash: false } }
    );

    assertLoadable(runtime, match(css, `${chunk(css)}.#.css`)[0]);
  });

  ['derived first', 'in place first'].forEach(order => {
    it(`should keep the files paired, ${order}`, async () => {
      const pipelines = [
        { processor: mark('derived'), suffix: 'critical', predicate: name => !name.includes('critical') },
        { processor: mark('in place'), suffix: null }
      ];
      const { css, runtime } = await build(order === 'derived first' ? pipelines : pipelines.reverse());

      assertLoadable(runtime, pair(css, 'critical').original);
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

  it('should name the source map in the comment after the new file without a devtool', async () => {
    const { css, read } = await build([{ processor: mark('blue'), map: { inline: false } }]);
    const name = css.find(file => file.includes('processed'));

    assert.match(read(name), new RegExp(`sourceMappingURL=${name.replace(/\./g, '\\.')}\\.map`));
  });

  it('should add the hash to a custom name', async () => {
    const { css } = await build([{ processor: mark('blue'), transformName: name => 'critical-' + name }]);
    const id = css.find(name => !name.startsWith('critical')).split('.')[0];

    match(css, `critical-${id}.#.#.css`);
  });

  it('should give every file its own name when a fixed one is requested', async () => {
    const { css } = await build(
      [{ processor: mark('blue'), transformName: () => 'all.css' }],
      { entry: { one: './one.css', two: './two.css' } }
    );

    assert.equal(css.filter(name => /^all\.[0-9a-f]{8}\.css$/.test(name)).length, 2, css.join(', '));
  });

  it('should leave names without a hash alone', async () => {
    const { css } = await build([{ processor: mark('blue') }], { filename: 'main.css', entry: { main: './one.css' } });

    assert.deepEqual(css, ['main.css', 'main.processed.css']);
  });

  it('should add the hash to the query when the original has it there', async () => {
    const run = text => build([{ processor: mark(text) }], {
      filename: '[name].css?[contenthash:8]',
      entry: { main: './one.css' }
    });
    const blue = await run('blue');
    const green = await run('green');

    // the files on disk keep stable names
    assert.deepEqual(blue.css, ['main.css', 'main.processed.css']);

    const [original] = match(blue.assets, 'main.css?#');
    assert.equal(match(blue.assets, 'main.processed.css?#.#')[0], original);
    assert.notDeepEqual(green.assets, blue.assets);
  });

  it('should use the hash settings of webpack', async () => {
    const run = hashSalt => build([{ processor: mark('blue') }], {
      output: { path: fs.mkdtempSync(path.join(root, 'salt-')), hashSalt, publicPath: '' },
      optimization: { realContentHash: false },
      entry: { main: './one.css' }
    });
    const added = async salt => (await run(salt)).assets.find(name => name.includes('processed')).split('.')[3];

    assert.notEqual(await added('one'), await added('two'));
  });
});

describe('Content hash with the native CSS of webpack', { timeout: 60000 }, () => {
  // the built-in minimizer drops comments, so the pipeline has to change a value
  const paint = color => postcss([{
    postcssPlugin: 'paint',
    Declaration(declaration) {
      if (declaration.value !== color) {
        declaration.value = color;
      }
    }
  }]);

  [true, false].forEach(realContentHash => {
    it(`should follow the pipeline, realContentHash: ${realContentHash}`, async () => {
      const run = async color => {
        const dir = fs.mkdtempSync(path.join(root, 'native-'));
        const { css, runtime } = await build([{ processor: paint(color) }], {
          experiments: { css: true },
          module: {},
          plugins: [new Plugin({ processor: paint(color) })],
          output: { path: dir, publicPath: '', cssChunkFilename: '[name].[contenthash:8].css' },
          optimization: { realContentHash }
        });
        const hashes = pair(css);
        assertLoadable(runtime, hashes.original);
        return hashes;
      };

      const blue = await run('blue');
      const green = await run('green');

      assert.notEqual(green.content, blue.content);
      assert.equal(green.original, blue.original);
    });
  });
});
