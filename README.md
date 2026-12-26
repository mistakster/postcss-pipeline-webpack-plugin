# postcss-pipeline-webpack-plugin

[![Tests](https://github.com/mistakster/postcss-pipeline-webpack-plugin/actions/workflows/tests.yml/badge.svg)](https://github.com/mistakster/postcss-pipeline-webpack-plugin/actions/workflows/tests.yml)

A [webpack] plugin to process generated assets with [PostCSS] pipeline.

## Preface

Webpack loaders are pretty cool but limited to process and generate only one file at a time.
If you are extracting critical CSS or media queries into separate files,
you are no longer able to process these files. This plugin was made to solve this problem.

## Install

```
npm install --save postcss-pipeline-webpack-plugin
```

## Compatibility

It requires webpack 5.x, PostCSS 8.x and Node.js 22 or later.

For webpack 4.x use [postcss-pipeline-webpack-plugin@5] package.

For webpack 3.x use [postcss-pipeline-webpack-plugin@3] package.

For older versions of PostCSS or Node.js use [postcss-pipeline-webpack-plugin@6] package.

TypeScript typings are included. They use the types from your installed `postcss` and `webpack`.

## Usage

```js
const postcss = require('postcss');
const PostCssPipelineWebpackPlugin = require('postcss-pipeline-webpack-plugin');

const pipelinePlugin = new PostCssPipelineWebpackPlugin({
  processor: postcss([
      // provide any PostCSS plugins here
  ]),
  // provide an optional function to filter out unwanted CSS
  predicate: name => /foobar.css$/.test(name),
  // provide an optional string attached to the beginning of a new file
  prefix: 'critical',
  // provide an optional string which will be using as a suffix for newly generated files
  suffix: 'processed',
  // or you can generate the name by yourself
  transformName: name => 'critical-' + name,
  // you can pass any relevant SourceMap options
  // see https://github.com/postcss/postcss/blob/master/docs/source-maps.md
  map: {}
});
```

So, you can use this initialized instance of the plugin in webpack configuration later.

```js
module.exports = {
  mode: 'production',

  entry: './src/index.css',

  output: {
    path: path.resolve('./dest/'),
    filename: '[name].js'
  },

  module: {
    rules: [
      {
        test: /\.css$/,
        use: [
          MiniCssExtractPlugin.loader,
          'css-loader'
        ]
      }
    ]
  },

  plugins: [
    new MiniCssExtractPlugin({
      filename: 'styles.css'
    }),
    pipelinePlugin
  ]
};
```

## Behaviour to know about

- Warnings from PostCSS plugins are reported as webpack warnings.
- A failing pipeline is reported as a webpack compilation error. If you run webpack through its
  Node.js API, check `stats.hasErrors()`.
- A new file is not added to the files of the entry point, so tools like `html-webpack-plugin`
  don’t include it automatically.

## Hashed file names

When the name of the original file has a webpack hash (`[contenthash]`, `[chunkhash]`
or `[fullhash]`), the new file gets a second hash made from its own content:

```text
main.99bd17c5.css                      original
main.99bd17c5.processed.535a89b6.css   processed
```

- The first hash is the same in both names, so you can tell which files belong together.
- The second one changes whenever the processed content changes, which makes long-term
  caching safe.
- You can’t derive the second name from the first one. Read the names from webpack’s stats
  or a manifest. Don’t search the output folder if it keeps files of earlier builds.
- With `transformName`, the hash is added to the name your function returns.
- When the hash is in the query, as in `[name].css?[contenthash]`, the new one is added there
  too: `main.processed.css?99bd17c5.535a89b6`.
- The `predicate` of the next pipeline receives names without the added hash.
- Names without a hash don’t change: `styles.css` gives `styles.processed.css`.

A file processed in place (no `suffix` and `prefix`) keeps the name webpack gave it, because
webpack’s runtime relies on it. Its name follows the pipeline only with `[contenthash]` and
`optimization.realContentHash` (on by default in production).

With `realContentHash: false`, a minimizer which runs after this plugin can change the content
of a new file without changing its name.

## Advanced techniques

You can provide as many PostCSS pipelines as you need, and each one can process the files made by
the previous ones. For example, let’s extract the print styles into a separate file and then minify
both files:

```js
const postcss = require('postcss');
const csso = require('postcss-csso');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const PostCssPipelineWebpackPlugin = require('postcss-pipeline-webpack-plugin');

// a tiny PostCSS plugin which keeps only `@media print` blocks
const onlyPrint = {
  postcssPlugin: 'only-print',
  Once(root) {
    root.each(node => {
      if (!(node.type === 'atrule' && node.name === 'media' && node.params === 'print')) {
        node.remove();
      }
    });
  }
};

module.exports = {
  // ...
  // webpack writes .map files only when source maps are enabled
  devtool: 'source-map',
  plugins: [
    new MiniCssExtractPlugin({
      filename: 'styles.css'
    }),
    new PostCssPipelineWebpackPlugin({
      suffix: 'print',
      processor: postcss([onlyPrint])
    }),
    new PostCssPipelineWebpackPlugin({
      suffix: 'min',
      processor: postcss([
        csso({
          restructure: false
        })
      ]),
      map: {
        inline: false
      }
    })
  ]
};
```

1) Webpack extracts all CSS into:

```text
styles.css
```

2) PostCSS puts the print styles into `styles.print.css`. So, you get two files:

```text
styles.css
styles.print.css
```

3) PostCSS optimizes both files with [csso] and creates source maps for them:

```text
styles.css
styles.print.css
styles.min.css
styles.min.css.map
styles.print.min.css
styles.print.min.css.map
```

As you can see, webpack generates artifacts in **one pass**.

See also the [example](./examples/webpack.config.js), which splits critical styles.

## Change log

### 7.0.0

- *[breaking]* a new file made from a file with a hash in its name gets an extra hash of its own content
- *[breaking]* the original file is no longer renamed when only the pipeline changes
- *[breaking]* Node.js 22 or later is required
- *[breaking]* only PostCSS 8 is supported

#### Migrating from 6.x

Install PostCSS 8 (`npm install --save-dev postcss@8`) and use Node.js 22 or later.

The naming change affects only hashed file names. If something builds the name of a processed file from the
original one (for example by replacing `.css` with `.processed.css`), read the name from
webpack’s stats or a manifest instead.

### 6.1.2

- *[fix]* file names follow changes of the PostCSS pipeline, when `[contenthash]` and `realContentHash` are used

### 6.1.0

- *[fix]* PostCSS warnings are reported to webpack
- *[fix]* a failing pipeline is reported as a compilation error instead of aborting the run
- *[fix]* file names keep forward slashes on Windows
- *[feature]* added TypeScript typings

### 6.0.0

> 2020-12-24

- *[breaking]* made the plugin fully compatible with webpack v5  

### 5.1.2

> 2019-08-02

- *[minor]* updated dependencies 

### 5.1.1

> 2019-07-07

- *[minor]* updated version of the engines

### 5.1.0

> 2019-07-03

- *[major]* added `transformName` option to generate destination filenames 

### 5.0.0

> 2019-03-09

- *[breaking]* `pipeline` option was replaced with `processor` to let the developer decide which version of the PostCSS to use
- *[minor]* improved examples and documentation

### 4.1.2

> 2019-03-09

- *[minor]* fixed semver incompatibility

### 4.1.1

> 2019-03-05

**DEPRECATED**

### 4.1.0

> 2018-07-30

- *[major]* added `prefix` option

### 4.0.0

> 2018-03-27

- *[major]* added webpack 4 support

### 3.1.0

> 2018-02-05

- *[major]* made the plugin compatible with filename’s template like `[name].css?[contenthash]`

### 3.0.1

> 2017-08-14

- *[minor]* upgraded webpack-sources module

### 3.0.0

> 2017-05-30

- *[breaking]* set minimal required node.js version to 4.7
- *[breaking]* upgraded PostCSS and other minor dependencies

### 2.0.0

> 2017-03-20

- *[breaking]* switched to webpack 2 and upgraded minor dependencies

### 1.2.0

> 2016-12-28

- *[fix]* added previously generated Source Maps

### 1.1.0

> 2016-12-27

- *[feature]* `suffix` can contain any falsy value to skip rename
- *[fix]* added module.exports to main file

### 1.0.0

> 2016-12-20

- initial release

## License

ISC

[PostCSS]: https://github.com/postcss/postcss
[webpack]: https://webpack.js.org
[csso]: https://github.com/css/csso
[postcss-pipeline-webpack-plugin@6]: https://www.npmjs.com/package/postcss-pipeline-webpack-plugin/v/6.1.2
[postcss-pipeline-webpack-plugin@5]: https://www.npmjs.com/package/postcss-pipeline-webpack-plugin/v/5.1.2
[postcss-pipeline-webpack-plugin@3]: https://www.npmjs.com/package/postcss-pipeline-webpack-plugin/v/3.1.0
