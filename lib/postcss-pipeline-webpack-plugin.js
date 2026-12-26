const path = require('path');
const {
  Compilation,
  WebpackError,
  sources: {
    RawSource,
    SourceMapSource
  }
} = require('webpack');

const PLUGIN_NAME = 'PostCssPipelineWebpackPlugin';

const MASK = /\.css(\?.+)?$/;

function getTargetFileName(name, prefix, suffix) {
  // asset names use forward slashes on every platform
  const pathObject = path.posix.parse(name);

  return path.posix.format(Object.assign(pathObject, {
    base: null,
    name: (prefix ? prefix + '.' : '') + pathObject.name + (suffix ? '.' + suffix : '')
  }));
}

// Registers the new file under the content hash found in its name. With `realContentHash` webpack
// then computes that hash from all the files sharing it, so it follows the pipeline as well.
function writeAsset(compilation, from, to, source) {
  if (compilation.getAsset(to)) {
    compilation.updateAsset(to, source);
    return;
  }

  const { contenthash, immutable } = compilation.getAsset(from).info;
  const hashes = [].concat(contenthash || []).filter(hash => to.includes(hash));

  compilation.emitAsset(to, source, hashes.length > 0 ? { contenthash: hashes, immutable } : {});
}

function createReport(file, message) {
  const report = new WebpackError(`${PLUGIN_NAME}: ${file}: ${message}`);
  report.file = file;

  return report;
}

/**
 * @param {Object} options.processor is a PostCSS processor instance
 * @param {Function} [options.predicate] is a function invoked per CSS file
 * @param {Function} [options.transformName] is a function which returns a new filename for the processed asset
 * @param {String} [options.suffix] is a string attached to the end of a new file (i.e. style.suffix.css, defaults to 'processed')
 * @param {String} [options.prefix] is a string attached to the beginning of a new file (i.e. prefix.style.css)
 * @param {Object} [options.map] is a PostCSS source maps configuration
 */
function PostCssPipelineWebpackPlugin(options) {
  if (!options.processor) {
    throw new Error('You must provide a PostCSS processor instance');
  }

  this._options = Object.assign({
    predicate: () => true,
    suffix: 'processed',
    prefix: ''
  }, options);
}

PostCssPipelineWebpackPlugin.prototype.apply = function (compiler) {
  compiler.hooks.compilation.tap(PLUGIN_NAME, (compilation) => {
    compilation.hooks.processAssets.tapPromise({
      name: PLUGIN_NAME,
      stage: Compilation.PROCESS_ASSETS_STAGE_DERIVED
    }, assets => this.executePipeline(assets, compilation));
  });
};

/**
 * @param {Object} assets is a map of the compilation assets
 * @param {Object} [compilation] receives warnings and errors. Without it the errors are thrown.
 */
PostCssPipelineWebpackPlugin.prototype.executePipeline = function (assets, compilation) {
  const _options = this._options;
  const predicate = _options.predicate;
  const transformName = _options.transformName;
  const suffix = _options.suffix;
  const prefix = _options.prefix;
  const processor = _options.processor;
  const map = _options.map;

  const tasks = Object.keys(assets)
    .filter(k => (
      MASK.test(k) && predicate(k)
    ))
    .map(name => {
      const destFilename = typeof transformName === 'function'
        ? transformName(name)
        : getTargetFileName(name, prefix, suffix);

      const prevMap = assets[name].map();

      return {
        from: name,
        to: destFilename,
        map: prevMap ? Object.assign({ prev: prevMap }, map) : map
      }
    })
    .map(options => {
      // console.log(options);

      return (
        processor
          .process(assets[options.from].source(), options)
          .then((result) => {
            const { css, map } = result;

            if (compilation) {
              result.warnings().forEach(warning => {
                compilation.warnings.push(createReport(options.from, warning.toString()));
              });
            }

            const source = map
              ? new SourceMapSource(css, options.to, map.toJSON())
              : new RawSource(css);

            if (compilation) {
              writeAsset(compilation, options.from, options.to, source);
            } else {
              assets[options.to] = source;
            }
          }, (error) => {
            if (!compilation) {
              throw error;
            }

            compilation.errors.push(createReport(options.from, error.message));
          })
      );
    });

  return Promise.all(tasks)
    .then(() => assets);
};

module.exports = PostCssPipelineWebpackPlugin;
